"""Check the statistics of js/dist against SciPy and MNE.

    pip install mne scipy
    python3 tests/compare_stats.py            needs Node; add "slow" to also count false alarms and take the time
"""
import base64, json, os, subprocess, sys, time
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")  # one thread on both sides when the time is taken
import mne, numpy as np
from scipy import sparse, stats
from mne.stats.cluster_level import _find_clusters

HERE = os.path.dirname(os.path.abspath(__file__))
slow, bad = "slow" in sys.argv[1:], 0
mne.set_log_level("ERROR")
rng = np.random.default_rng(7)

# Everything runs in one Node process. Numbers travel as bytes, so that none is rounded.
SCRIPT = """
import { createInterface } from 'node:readline';
const lib = await import(process.argv[1]);
const unpack = v => v?.f64 !== undefined ? new Float64Array(Uint8Array.from(Buffer.from(v.f64, 'base64')).buffer) : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)])) : v;
const pack = v => ArrayBuffer.isView(v) ? { [v.constructor.name]: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') } : Array.isArray(v) ? v.map(pack) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)])) : v;
for await (const line of createInterface({ input: process.stdin })) {
  const [name, ...args] = JSON.parse(line), given = args.map(unpack), start = process.cpuUsage().user;
  const value = pack(await lib[name](...given));
  console.log(JSON.stringify({ value, us: process.cpuUsage().user - start }));
}
"""
node = subprocess.Popen(["node", "--input-type=module", "-e", SCRIPT, "file://" + os.path.join(HERE, "../js/dist/index.js")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
took = 0

def unpack(v):
    if isinstance(v, list): return [unpack(x) for x in v]
    if not isinstance(v, dict): return v
    for name, kind in ("Float64Array", "f8"), ("Uint32Array", "u4"):
        if name in v: return np.frombuffer(base64.b64decode(v[name]), kind)
    return {k: unpack(x) for k, x in v.items()}

def call(name, *args):
    global took
    node.stdin.write(json.dumps([name, *args]) + "\n"); node.stdin.flush()
    got = json.loads(node.stdout.readline())
    took = got["us"] / 1e6
    return unpack(got["value"])

def floats(x): return {"f64": base64.b64encode(np.ascontiguousarray(x, "f8").tobytes()).decode()}
def table(x): return None if x is None else {"data": floats(x), "count": len(x), "size": int(x[0].size)}
def t_test(a, b=None, **how): return call("tTest", table(a), table(b), how)
def clusters(a, b=None, **how): return call("clusterTest", table(a), table(b), how)

def check(what, fine, more=""):
    global bad
    bad += not fine
    print(f"{'ok ' if fine else 'BAD'} {what}{': ' if more else ''}{more}", flush=True)

def off(got, want): return float(np.max(np.abs(got - want) / np.maximum(np.abs(want), 1e-300)))

# t-tests. Shifts between 0 and 30 standard deviations make p-values from 1 down to the smallest there are.
worst = dict.fromkeys(["t", "p", "df"], 0.0); least = 1.0; kinds = 0
for df in (1, 2, 3, 4, 5, 7, 10, 15, 20, 31, 32, 33, 50, 99, 200, 500, 1000):
    shift = np.concatenate([[0], np.logspace(-3, 1.5, 60)])
    for scale in (1e-6, 1.0, 1e4):
        a = (rng.standard_normal((df + 1, 61)) + shift) * scale
        b = rng.standard_normal((df + 1, 61)) * scale
        c = rng.standard_normal((df // 3 + 2, 61)) * scale * 3
        for got, want in ((t_test(a), stats.ttest_1samp(a, 0)), (t_test(a, b, paired=True), stats.ttest_rel(a, b)), (t_test(a, c), stats.ttest_ind(a, c, equal_var=False))):
            kinds += 1
            # Digits get lost in t itself where means cancel, so t counts against 1 and p follows from the same t.
            worst["t"] = max(worst["t"], float(np.max(np.abs(got["t"] - want.statistic) / np.maximum(1, np.abs(want.statistic)))))
            worst["df"] = max(worst["df"], off(got["df"], np.broadcast_to(want.df, 61)))
            p = 2 * stats.t.sf(np.abs(got["t"]), got["df"])
            fine = p > 1e-290
            worst["p"] = max(worst["p"], off(got["p"][fine], p[fine]))
            least = min(least, p[fine].min())
check("t-tests against SciPy", worst["t"] < 1e-11 and worst["df"] < 1e-11 and worst["p"] < 1e-10, f"{kinds * 61} tests, p down to {least:.0e}; largest relative difference of t {worst['t']:.0e}, df {worst['df']:.0e}, p {worst['p']:.0e}")

still = np.column_stack([np.full(8, 0.1), np.zeros(8), rng.standard_normal(8), np.full(8, 1e9) + 0.1])
got = t_test(still)
check("constant values have no t", np.isnan(got["t"]).tolist() == [True, True, False, True] and np.isnan(got["p"][0]))

for p in (rng.random(1000), rng.random(1000) ** 8, np.round(rng.random(50), 1), np.array([0.03])):
    d = off(call("fdr", floats(p)), stats.false_discovery_control(p))
    check("Benjamini-Hochberg against SciPy", d < 1e-13, f"{len(p)} values, largest relative difference {d:.0e}")

# Clusters. MNE wants measurements × samples × lines, and calls the neighbours adjacency.
def mne_order(x): return None if x is None else x.transpose(0, 2, 1)
def ring(lines): return [[i, (i + 1) % lines] for i in range(lines)] + [[i, (i + 5) % lines] for i in range(0, lines, 2)]
def matrix(pairs, lines):
    m = np.eye(lines, dtype=int)
    for p, q in pairs: m[p, q] = m[q, p] = 1
    return sparse.csr_array(m)
def smooth(count, lines, samples):
    x = rng.standard_normal((count, lines, samples + 8))
    x = np.apply_along_axis(np.convolve, 2, x, np.ones(9) / 3, "valid")
    return x + 0.5 * np.roll(x, 1, 1)
def same(got, members, masses):
    """Whether both found the same clusters, and the largest relative difference of their masses."""
    want = {tuple(sorted(int(i) for i in m)): v for m, v in zip(members, masses)}
    mine = {tuple(int(i) for i in c["members"]): c["mass"] for c in got["clusters"]}
    if want.keys() != mine.keys(): return False, np.inf
    return True, max((abs(mine[k] - want[k]) / abs(want[k]) for k in want), default=0.0)
def from_mne(cl, samples): return [np.asarray(s) * samples + np.asarray(t) for t, s in cl]

for count, lines, samples, permutations in ((9, 20, 60, 1000), (11, 33, 41, 1024), (24, 64, 80, 2000), (70, 12, 101, 2000)):
    x = smooth(count, lines, samples); x[:, 2:7, 20:35] += 0.8 / np.sqrt(count / 10); x[:, 8:10, 5:18] -= 0.7
    y = smooth(count, lines, samples)
    pairs = ring(lines)
    for how, a, b in (("against 0", x, None), ("pairs", x, y)):
        got = clusters(a, b, lines=lines, neighbours=pairs, permutations=permutations, paired=b is not None)
        t, cl, p, _ = mne.stats.spatio_temporal_cluster_1samp_test(mne_order(a if b is None else a - b), adjacency=matrix(pairs, lines), n_permutations=permutations, out_type="indices", seed=1)
        members = from_mne(cl, samples)
        d = off(got["t"], t.T.ravel())
        equal, dm = same(got, members, [t.T.ravel()[m].sum() for m in members])
        mine = {c["members"].tobytes(): c["p"] for c in got["clusters"]}
        mp = np.array([mine.get(np.sort(m).astype("u4").tobytes(), np.nan) for m in members])
        exact = 2 ** (count - 1) <= permutations
        # Two random estimates of one p differ by chance: five standard errors for the worst of all clusters.
        room = 0 if exact else 5 * np.sqrt(2 * np.maximum(p * (1 - p), 1 / permutations) / permutations)
        fine = equal and d < 1e-9 and dm < 1e-10 and got["exact"] == exact and np.all(np.abs(mp - p) <= room)
        check(f"clusters {how} against MNE", fine, f"{count} × {lines} × {samples}, {len(cl)} clusters, {got['permutations']:.0f} orders{' (all)' if exact else ''}; t {d:.0e}, mass {dm:.0e}, p {np.abs(mp - p).max():.1g}")

# Over time alone, with a threshold of the caller's.
x = smooth(8, 1, 300); x[:, 0, 100:140] += 1
got = clusters(x, threshold=2.0)
t, cl, p, _ = mne.stats.permutation_cluster_1samp_test(x[:, 0], threshold=2.0, n_permutations=1000, out_type="indices", seed=1)
equal, dm = same(got, [c[0] for c in cl], [t[c[0]].sum() for c in cl])
mine = {c["from"]: c["p"] for c in got["clusters"]}
check("clusters over time against MNE", equal and dm < 1e-10 and got["exact"] and all(mine[c[0][0]] == q for c, q in zip(cl, p)), f"{len(cl)} clusters, the same p for all")

# Two groups. MNE keeps only the largest positive mass of each shuffled map in this test, also when both directions
# count, so its p isn't comparable. Here MNE finds the clusters, NumPy shuffles, and SciPy computes t.
from itertools import combinations
from math import comb
for na, nb, lines, samples, permutations in ((4, 6, 10, 50, 1000), (5, 5, 10, 50, 1000), (5, 5, 10, 50, 126), (20, 31, 10, 50, 2000)):
    a, b = smooth(na, lines, samples), smooth(nb, lines, samples); a[:, 2:6, 10:25] += 1.4
    pairs, both, n = ring(lines), np.concatenate([a, b]), na + nb
    got = clusters(a, b, lines=lines, neighbours=pairs, permutations=permutations)
    edge = stats.t.ppf(0.975, n - 2)
    def look(first):
        rest = np.setdiff1d(np.arange(n), first)
        t = stats.ttest_ind(both[first], both[rest], equal_var=False).statistic.T
        found, sums = _find_clusters(t.ravel(), edge, 0, matrix(pairs, lines))
        return t, found, np.asarray(sums)
    t, found, sums = look(np.arange(na))
    equal, dm = same(got, [m % lines * samples + m // lines for m in found], sums)
    all_orders = comb(n, na) // (2 if na == nb else 1)
    exact = all_orders <= permutations
    orders = combinations(range(n), na) if exact else (rng.permutation(n)[:na] for _ in range(permutations))
    null = np.array([np.abs(np.append(look(np.array(o))[2], 0)).max() for o in orders])
    p = {k: np.mean(null >= abs(v) * (1 - 1e-9)) for k, v in zip([round(float(s), 6) for s in sums], sums)}
    diffs = [(abs(p.get(round(c["mass"], 6), np.inf) - c["p"]), c["p"]) for c in got["clusters"]]
    diff = max(d for d, _ in diffs)
    fair = all(d <= (1e-12 if exact else 5 * np.sqrt(2 * max(q * (1 - q), 1 / permutations) / permutations)) for d, q in diffs)
    fine = equal and abs(got["threshold"] - edge) < 1e-10 and off(got["t"], t.T.ravel()) < 1e-9 and got["exact"] == exact and dm < 1e-10 and fair and got["permutations"] == (all_orders if exact else permutations)
    check("clusters of two groups against SciPy and MNE's search", fine, f"{na} and {nb}, {len(sums)} clusters, {got['permutations']:.0f} orders{' (all)' if exact else ''}; mass {dm:.0e}, p {diff:.1g}")

if slow:
    rounds = 1000
    for name, na, nb in ("one table", 15, 0), ("two groups", 12, 20):
        hits = 0
        for k in range(rounds):
            a, b = smooth(na, 10, 40), smooth(nb, 10, 40) if nb else None
            got = clusters(a, b, lines=10, neighbours=ring(10), permutations=500, seed=k)
            hits += any(c["p"] <= 0.05 for c in got["clusters"])
        # Within three standard errors of 5 %.
        check(f"false alarms on noise, {name}", abs(hits / rounds - 0.05) < 3 * np.sqrt(0.05 * 0.95 / rounds), f"{100 * hits / rounds:.1f} % of {rounds} maps")
    for count, lines, samples in (30, 64, 161), (100, 64, 161), (20, 256, 500):
        x = smooth(count, lines, samples); x[:, 2:7, 20:35] += 0.5
        clusters(x, lines=lines, neighbours=ring(lines), permutations=50)
        clusters(x, lines=lines, neighbours=ring(lines), permutations=1000)
        mine, start = took, time.process_time()
        mne.stats.spatio_temporal_cluster_1samp_test(mne_order(x), adjacency=matrix(ring(lines), lines), n_permutations=1000, seed=1, n_jobs=1)
        print(f"    {count} × {lines} × {samples}, 1000 orders: {mine:.2f} s of one processor, MNE {time.process_time() - start:.2f} s")

node.stdin.close()
sys.exit(int(bad > 0))
