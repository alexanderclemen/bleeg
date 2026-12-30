"""Check effect sizes, the analysis of variance and its cluster test, and the table of trials against SciPy, MNE and R.

    pip install mne scipy, and in R: afex, effectsize, lme4
    PYTHONPATH=python/src python3 tests/compare_anova.py [FILE.edf]      add "slow" to also count false alarms
"""
import csv, io, os, subprocess, sys, tempfile
import bleeg, mne, numpy as np
from mne.stats.cluster_level import _find_clusters
from scipy import sparse, stats

files, slow, bad = [a for a in sys.argv[1:] if a != "slow"], "slow" in sys.argv[1:], 0
mne.set_log_level("ERROR")
rng = np.random.default_rng(3)

def check(what, fine, more=""):
    global bad
    bad += not fine
    print(f"{'ok ' if fine else 'BAD'} {what}{': ' if more else ''}{more}", flush=True)

def off(got, want): return float(np.max(np.abs(np.asarray(got) - want) / np.maximum(1e-3, np.abs(want))))

def r(script, **tables):
    """Run R on tables given as columns, and read the table that it prints."""
    with tempfile.TemporaryDirectory() as tmp:
        for name, columns in tables.items():
            with open(f"{tmp}/{name}.csv", "w", newline="") as f:
                w = csv.writer(f); w.writerow(columns); w.writerows(zip(*columns.values()))
        head = "options(digits=17, warn=1); suppressMessages({library(afex); library(effectsize)})\n" + "".join(f"{n} <- read.csv('{tmp}/{n}.csv')\n" for n in tables)
        got = subprocess.run(["Rscript", "-e", head + script], capture_output=True, text=True)
        if got.returncode: sys.exit(got.stderr)
        return list(csv.DictReader(io.StringIO(got.stdout)))

# d and its interval: SciPy's noncentral t has to give the two tails back.
worst = {}
def most(what, v): worst[what] = max(worst.get(what, 0), float(v))
for n, m in ((2, 2), (3, 5), (5, 4), (8, 30), (15, 15), (40, 60), (300, 250)):
    shift = np.concatenate([[0], np.logspace(-2, .8, 25), -np.logspace(-1, .5, 6)])
    a, b = rng.standard_normal((n, 32)) + shift, rng.standard_normal((m, 32)) * 1.5
    for x, y, paired in ((a, None, False), (a, b, False), (a, b[:n] if m >= n else None, m >= n)):
        e = bleeg.effect_size(x, y, paired=paired)
        z = x - y if paired else x
        if y is None or paired:
            df, part, sd, want = n - 1, 1 / np.sqrt(n), z.std(0, ddof=1), stats.ttest_1samp(z, 0)
        else:
            df, part = n + m - 2, np.sqrt(1 / n + 1 / m)
            sd, want = np.sqrt(((n - 1) * x.var(0, ddof=1) + (m - 1) * y.var(0, ddof=1)) / df), stats.ttest_ind(x, y, equal_var=False)
        mean = z.mean(0) if y is None or paired else x.mean(0) - y.mean(0)
        ci = want.confidence_interval(.95)
        most("difference", off(e.difference, mean)); most("its interval", max(off(e.low, ci.low), off(e.high, ci.high)))
        most("d", off(e.d, mean / sd))
        t = e.d / part
        fine = np.abs(t) < 30  # SciPy's own noncentral t gives up further out
        for edge, tail in (e.d_low, .975), (e.d_high, .025): most("chance beyond the ends of d", np.max(np.abs(stats.nct.cdf(t[fine], df, edge[fine] / part) - tail)))
check("effect sizes against SciPy", all(v < 1e-8 for v in worst.values()), ", ".join(f"{k} {v:.0e}" for k, v in worst.items()))

a, b = rng.standard_normal(12) + 1, rng.standard_normal(17)
got = r("""
one <- cohens_d(a$x, ci=.95); g1 <- hedges_g(a$x); two <- cohens_d(a$x, b$x, pooled_sd=TRUE, ci=.95); g2 <- hedges_g(a$x, b$x)
write.csv(data.frame(d=c(one$Cohens_d, two$Cohens_d), low=c(one$CI_low, two$CI_low), high=c(one$CI_high, two$CI_high), g=c(g1$Hedges_g, g2$Hedges_g)))""", a={"x": a}, b={"x": b})
diff = 0
for row, e in zip(got, (bleeg.effect_size(a), bleeg.effect_size(a, b))):
    diff = max(diff, *(abs(float(row[k]) - float(v)) for k, v in (("d", e.d), ("low", e.d_low), ("high", e.d_high), ("g", e.g))))
check("effect sizes against R's effectsize", diff < 1e-3, f"largest difference {diff:.0e} (R searches its interval roughly)")

# One factor between, against SciPy.
diff = 0
for sizes in ((3, 3, 3), (4, 9, 5), (2, 30, 11, 6), (50, 60, 70)):
    g = [(rng.standard_normal((n, 40)) + np.linspace(0, 2, 40) * i) * 1e3 + 1e5 for i, n in enumerate(sizes)]
    e, want = bleeg.anova(g)["group"], stats.f_oneway(*g)
    diff = max(diff, off(e.f, want.statistic), float(np.max(np.abs(e.p / want.pvalue - 1))))
check("one factor between groups against SciPy", diff < 1e-8, f"F and p, largest relative difference {diff:.0e}")

# One or two factors within persons, against MNE.
diff = 0
for a, b, n in ((2, 2, 9), (3, 2, 12), (3, 4, 20), (5, 1, 8)):
    x = rng.standard_normal((n, a * b, 50)) + rng.standard_normal((n, 1, 50)) * 3 + np.linspace(0, 1, a * b)[:, None]
    e = bleeg.anova([x], within={"A": a, "B": b} if b > 1 else {"A": a})
    for name in e:
        # Its p after Greenhouse and Geisser isn't compared: MNE leaves the effect itself in the covariances. R doesn't.
        f, p = mne.stats.f_mway_rm(x, [a, b] if b > 1 else [a], name)
        diff = max(diff, off(e[name].f, np.squeeze(f)), float(np.max(np.abs(e[name].p - np.squeeze(p)))))
check("factors within persons against MNE", diff < 1e-7, f"F and p, largest difference {diff:.0e}")

# Groups of different size with factors inside, or one group, against R (type III).
diff = {}
for sizes, a, b in (((7, 12), 2, 1), ((5, 9, 6), 3, 1), ((8, 11), 2, 3), ((13,), 4, 1), ((14,), 3, 4)):
    x = [rng.standard_normal((n, a * b)) + rng.standard_normal((n, 1)) + i * np.linspace(0, 1, a * b) + .3 * np.arange(a * b) for i, n in enumerate(sizes)]
    e = bleeg.anova([g[..., None] for g in x], within={"A": a, "B": b} if b > 1 else {"A": a})
    long = [(f"s{i}_{u}", f"g{i}", f"a{c // b}", f"b{c % b}", v) for i, g in enumerate(x) for u, row in enumerate(g) for c, v in enumerate(row)]
    rows = r(f"""m <- suppressMessages(aov_ez('id', 'y', d, between={"'group'" if len(sizes) > 1 else 'NULL'}, within={"c('A','B')" if b > 1 else "'A'"}, type=3))
u <- anova(m, es='pes', correction='none'); g <- anova(m, es='pes', correction='GG')
write.csv(data.frame(effect=rownames(u), F=u$F, p=u$`Pr(>F)`, pes=u$pes, gg=g$`Pr(>F)`, df=u$`num Df`, dfe=u$`den Df`))""", d=dict(zip(("id", "group", "A", "B", "y"), zip(*long))))
    if {q["effect"] for q in rows} != set(e): check("R has the same effects", False, f"{sorted(e)} {rows}")
    for q in rows:
        mine = e[q["effect"]]
        for k, v in ("F", mine.f), ("p", mine.p), ("pes", mine.eta), ("gg", mine.p_corrected), ("df", mine.df[0]), ("dfe", mine.df[1]): diff[k] = max(diff.get(k, 0), off(np.squeeze(v), float(q[k])))
check("factors within persons, with and without groups, against R's afex", max(diff.values()) < 1e-7, ", ".join(f"{k} {v:.0e}" for k, v in diff.items()))

still = np.dstack([np.full((6, 3), .1), rng.standard_normal((6, 3))])
check("constant values have no F", np.isnan(bleeg.anova([still], within={"A": 3})["A"].f).tolist() == [True, False] and np.isnan(bleeg.anova([still[:, 0], still[:, 1]])["group"].f).tolist() == [True, False])

# Clusters: MNE finds them, and NumPy shuffles in its own way. Two random estimates of one p differ by chance.
def smooth(*shape):
    x = rng.standard_normal((*shape[:-1], shape[-1] + 8))
    x = np.apply_along_axis(np.convolve, -1, x, np.ones(9) / 3, "valid")
    return x + .5 * np.roll(x, 1, -2)
LINES, SAMPLES, ORDERS = 6, 40, 1500
pairs = [(i, i + 1) for i in range(LINES - 1)]
adjacency = np.eye(LINES, dtype=int)
for p, q in pairs: adjacency[p, q] = adjacency[q, p] = 1
adjacency = sparse.csr_array(adjacency)
def look(f, edge):
    found, sums = _find_clusters(f.T.ravel(), edge, 1, adjacency)
    return [np.sort(m % LINES * SAMPLES + m // LINES) for m in found], np.asarray(sums)

def shuffled(kind, data):
    if kind == "group":
        x, sizes = np.concatenate(data), np.cumsum([len(g) for g in data])[:-1]
        return np.split(x[rng.permutation(len(x))], sizes)
    if kind == "A":
        # The means over B change places within each person.
        return [np.stack([p[rng.permutation(len(p))] for p in g]) for g in data]
    return [g * rng.choice([-1, 1], len(g))[:, None, None, None] for g in data]

def compare(what, groups, within, effect, kind, prepared, name):
    got = bleeg.anova_cluster_test(groups, within=within, effect=effect, neighbours=pairs, permutations=ORDERS)
    f = bleeg.anova(groups, within=within)[effect]
    found, sums = look(f.f, got.threshold)
    mine = {np.flatnonzero(c.mask).tobytes(): c for c in got.clusters}
    same = len(found) == len(mine) and all(m.astype(np.int64).tobytes() in mine for m in found)
    edge = abs(got.threshold - stats.f.ppf(.95, *f.df))
    null = []
    for _ in range(ORDERS):
        s = look(name(shuffled(kind, prepared)), got.threshold)[1]
        null.append(s.max() if len(s) else 0)
    p = [np.mean(np.array(null) >= c.mass) for c in got.clusters]
    fair = [abs(c.p - q) <= 5 * np.sqrt(2 * max(q * (1 - q), 1 / ORDERS) / ORDERS) for c, q in zip(got.clusters, p)]
    check(f"clusters, {what}", same and edge < 1e-9 and all(fair) and len(fair) > 1, f"{len(found)} the same as MNE's, lowest p {got.clusters[0].p:.3g} and {p[0]:.3g} with NumPy's orders")

def oneway(g): return stats.f_oneway(*g).statistic
g = [smooth(n, LINES, SAMPLES) for n in (9, 14, 11)]; g[1][:, 1:4, 10:20] += .8
compare("three groups", g, None, "group", "group", g, oneway)
x = smooth(12, 6, LINES, SAMPLES) + smooth(12, 1, LINES, SAMPLES); x[:, 2:4, 1:4, 10:20] += .6; x[:, 1, 3:, 25:35] += 1.2
over = [x.reshape(12, 3, 2, LINES, SAMPLES).mean(2)]
def within(levels, e): return lambda g: np.squeeze(mne.stats.f_mway_rm(g[0].reshape(12, g[0].shape[1], -1), levels, e)[0]).reshape(LINES, SAMPLES)
compare("a factor within persons", [x], {"A": 3, "B": 2}, "A", "A", over, within([3], "A"))
y = x.reshape(12, 3, 2, LINES, SAMPLES); y = y - y.mean(1, keepdims=True) - y.mean(2, keepdims=True) + y.mean((1, 2), keepdims=True)
compare("two factors within persons", [x], {"A": 3, "B": 2}, "A:B", "sign", [y.reshape(12, 6, LINES, SAMPLES)], within([3, 2], "A:B"))
m = [smooth(n, 2, LINES, SAMPLES) for n in (10, 15)]; m[0][:, 1, 1:4, 10:22] += 1.2
# With two conditions the interaction is the difference between the groups in each person's difference.
compare("group × condition", m, {"A": 2}, "group:A", "group", [g[:, 1] - g[:, 0] for g in m], oneway)

for path in files:
    rec = bleeg.open(path); events = sorted({n.text for n in rec.notes()})[-2:]
    t = rec.trials(events, [(.1, .3), (.4, .7)], low=1, high=30, reject=200)
    raw = rec.to_mne()
    e = rec.epochs(events, low=1, high=30, reject=200)
    want = np.stack([e.data[..., (e.times >= a) & (e.times <= b)].mean(2) for a, b in ((.1, .3), (.4, .7))], 2).reshape(e.count, -1)
    keep = np.array([d == "" for d in t.dropped])
    check(f"{os.path.basename(path)}: a row per trial", np.allclose(t.data[keep], want, atol=1e-10) and keep.sum() == e.count and np.isnan(t.data[~keep]).all() and len(keep) == e.count + len(e.dropped), f"{e.count} of {len(keep)} kept")
    with tempfile.TemporaryDirectory() as tmp:
        t = rec.trials(events, (.1, .3), low=1, high=30); t.to_csv(f"{tmp}/one.csv", "one"); y = t.data[:, 0]
        code = f"""options(digits=15); suppressMessages(library(lme4)); one <- read.csv('{tmp}/one.csv'); two <- one; two$recording <- 'two'; two[[6]] <- two[[6]] * 1.1 + 3
d <- rbind(one, two); m <- suppressWarnings(suppressMessages(lmer(d[[6]] ~ event + (1 | recording), d))); s <- lm(one[[6]] ~ one$event); cat(nrow(d), fixef(m)[2], coef(s)[2], sep=',')"""
        out = subprocess.run(["Rscript", "-e", code], capture_output=True, text=True)
        if out.returncode: sys.exit(out.stderr)
        rows, mixed, plain = map(float, out.stdout.split(","))
        text = np.array([e.text for e in t.events]); want = np.nanmean(y[text == events[1]]) - np.nanmean(y[text == events[0]])
        check("R reads the table, and lme4 fits it", rows == 2 * len(y) and abs(plain - want) < 1e-9 and abs(mixed - 1.05 * want) < 1e-6 * max(1, abs(want)), f"difference between {events[0]} and {events[1]} {want:.3f} µV, {plain:.3f} in R")

if slow:
    rounds = 1000
    def noise(n, k): return smooth(n, k, 5, 30) + 2 * smooth(n, 1, 5, 30)
    designs = {"three groups": (lambda: [smooth(n, 5, 30) for n in (8, 12, 10)], None, None), "three conditions": (lambda: [noise(12, 3)], {"A": 3}, "A"),
               "interaction of 3 × 2": (lambda: [noise(12, 6)], {"A": 3, "B": 2}, "A:B"), "group × condition": (lambda: [noise(8, 3), noise(14, 3)], {"A": 3}, "group:A")}
    for name, (make, w, e) in designs.items():
        hits = sum(any(c.p <= .05 for c in bleeg.anova_cluster_test(make(), within=w, effect=e, neighbours=[(i, i + 1) for i in range(4)], permutations=200, seed=k).clusters) for k in range(rounds))
        check(f"false alarms on noise, {name}", abs(hits / rounds - .05) < 3 * np.sqrt(.05 * .95 / rounds), f"{100 * hits / rounds:.1f} % of {rounds} maps")
sys.exit(int(bad > 0))
