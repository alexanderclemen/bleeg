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
