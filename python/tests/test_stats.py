import numpy as np
import pytest

import bleeg


@pytest.fixture
def groups():
    random = np.random.default_rng(3)
    a, b = random.normal(size=(12, 4, 50)), random.normal(size=(15, 4, 50))
    a[:, 1:3, 20:30] += 2
    return a, b


def test_t_tests(groups):
    a, b = groups
    r = bleeg.t_test(a, b)
    ma, mb, va, vb = a.mean(0), b.mean(0), a.var(0, ddof=1) / 12, b.var(0, ddof=1) / 15
    assert r.t.shape == r.p.shape == r.df.shape == (4, 50)
    assert np.allclose(r.t, (ma - mb) / np.sqrt(va + vb), rtol=1e-10)
    one = bleeg.t_test(a)
    assert np.allclose(one.t, ma / np.sqrt(va), rtol=1e-10) and np.allclose(one.df, 11)
    assert np.allclose(bleeg.t_test(a, b[:12], paired=True).t, bleeg.t_test(a - b[:12]).t, rtol=1e-10)
    assert bleeg.t_test(a[:, 0, 0]).t.shape == ()
    with pytest.raises(ValueError):
        bleeg.t_test(a, b, paired=True)


def test_against_scipy(groups):
    stats = pytest.importorskip("scipy.stats")
    a, b = groups
    for ours, theirs in ((bleeg.t_test(a, b), stats.ttest_ind(a, b, equal_var=False)), (bleeg.t_test(a), stats.ttest_1samp(a, 0))):
        assert np.allclose(ours.t, theirs.statistic, rtol=1e-10) and np.allclose(ours.p, theirs.pvalue, rtol=1e-8)
        assert np.allclose(bleeg.fdr(ours.p), stats.false_discovery_control(ours.p, axis=None).reshape(4, 50), rtol=1e-8)


def test_clusters(groups):
    a, b = groups
    r = bleeg.cluster_test(a, b, neighbours=[(0, 1), (1, 2), (2, 3)], permutations=200)
    first = r.clusters[0]
    assert {1, 2} <= set(first.lines) and first.start <= 21 and first.stop >= 29 and first.p < 0.02
    assert first.mask.shape == r.t.shape == (4, 50) and np.isclose(r.t[first.mask].sum(), first.mass)
    assert np.allclose(r.t, bleeg.t_test(a, b).t, rtol=1e-10) and r.permutations == 200 and not r.exact
    assert bleeg.cluster_test(a, b, neighbours=[(0, 1), (1, 2), (2, 3)], permutations=200).clusters[0].p == first.p
    assert bleeg.cluster_test(a[:6, 1]).exact
    with pytest.raises(ValueError):
        bleeg.cluster_test(a, b, neighbours=[(0, 4)])


def test_wrong_questions():
    for call, code in ((lambda: bleeg.t_test(np.zeros((1, 3))), "too-few"), (lambda: bleeg.cluster_test(np.zeros((5, 3, 4)), permutations=0), "bad-shape"), (lambda: bleeg.fdr([2, 0.1]), "bad-shape")):
        with pytest.raises(bleeg.EegError) as e:
            call()
        assert e.value.code == code


def test_effect_sizes(groups):
    a, b = groups
    e = bleeg.effect_size(a, b)
    assert e.d.shape == (4, 50) and np.allclose(e.difference, a.mean(0) - b.mean(0))
    assert (e.d_low < e.d).all() and (e.d < e.d_high).all() and (e.low < e.difference).all() and (np.abs(e.g) < np.abs(e.d)).all()
    r = bleeg.t_test(a, b)
    # An interval without 0 and p below 0.05 are the same statement.
    assert ((e.low > 0) | (e.high < 0)).tolist() == (r.p < 0.05).tolist()
    assert (bleeg.effect_size(a, b, level=0.5).d_low > e.d_low).all()
    stats = pytest.importorskip("scipy.stats")
    part = (1 / 12 + 1 / 15) ** 0.5
    assert np.allclose(stats.nct.cdf(e.d / part, 25, e.d_low / part), 0.975) and np.allclose(stats.nct.cdf(e.d / part, 25, e.d_high / part), 0.025)


def test_anova(groups):
    a, b = groups
    stats = pytest.importorskip("scipy.stats")
    c = b[:9] + 0.5
    r = bleeg.anova([a, b, c])
    want = stats.f_oneway(a, b, c)
    assert list(r) == ["group"] and r["group"].df == (2, 33) and np.allclose(r["group"].f, want.statistic) and np.allclose(r["group"].p, want.pvalue)
    x = np.stack([a, b[:12]], 1)
    word = bleeg.anova([x], within={"word": 2})["word"]
    assert np.allclose(word.f, bleeg.t_test(a, b[:12], paired=True).t ** 2) and (word.epsilon == 1).all()
    assert list(bleeg.anova([x[:5], x[5:]], within={"word": 2})) == ["group", "word", "group:word"]
    for groups_, how in (([a], {}), ([a, b[:, :2]], {}), ([a, b], {"within": {"word": 2}}), (a, {}), ([x], {"within": {"group": 2}})):
        with pytest.raises(ValueError):
            bleeg.anova(groups_, **how)


def test_anova_clusters(groups):
    a, b = groups
    pairs = [(0, 1), (1, 2), (2, 3)]
    r = bleeg.anova_cluster_test([a, b, b[:8]], neighbours=pairs, permutations=300)
    assert r.f.shape == (4, 50) and r.clusters[0].p < 0.02 and r.clusters[0].mask[1:3, 22:28].all()
    assert np.isclose(r.clusters[0].mass, r.f[r.clusters[0].mask].sum())
    x = np.stack([a, b[:12]], 1)
    with pytest.raises(ValueError, match="group:word"):
        bleeg.anova_cluster_test([x, x], within={"word": 2})
    assert bleeg.anova_cluster_test([a[:, 0], b[:, 0]], permutations=50).f.shape == (50,)


def test_without_a_threshold(groups):
    a, b = groups
    pairs = [(0, 1), (1, 2), (2, 3)]
    r = bleeg.tfce(a, b, neighbours=pairs, permutations=300)
    assert r.t.shape == r.score.shape == r.p.shape == (4, 50) and r.permutations == 300 and not r.exact
    assert (r.p[1:3, 22:28] < 0.05).all() and r.p[0, :15].min() > 0.05 and (np.sign(r.score) == np.sign(np.where(np.abs(r.t) > 0.2, r.t, r.score))).all()
    assert bleeg.tfce(a[:, 0], permutations=50).p.shape == (50,)
    with pytest.raises(ValueError, match="line numbers"):
        bleeg.tfce(a, b, neighbours=[(0, 4)])
