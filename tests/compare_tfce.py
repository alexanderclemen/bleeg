"""Clusters without a threshold, and maps of time and frequency over people: do bleeg and MNE give the same scores, clusters and p?

    python tests/compare_tfce.py build/bleeg

Uses made-up people, few enough that both programs go through all orders. Exits with 1 when anything differs or luck passes too often.
"""
import csv, multiprocessing, os, subprocess, sys, tempfile
import mne, numpy as np
from mne.stats import combine_adjacency, permutation_cluster_1samp_test, permutation_cluster_test
from scipy import sparse
from scipy.stats import ttest_ind
import bleeg

tool = os.path.abspath(sys.argv[1])
os.chdir(tempfile.mkdtemp())
mne.set_log_level("ERROR")
wrong, rng = 0, np.random.default_rng(4)
STEP = {"start": 0, "step": 0.2}

def check(what, off, most=0):
    global wrong
    wrong += not off <= most
    print(f"{'ok ' if off <= most else 'BAD'} {what}: {off:.2g}", flush=True)
def far(a, b): return float(np.nanmax(np.abs(a - b)) / np.nanmax(np.abs(b)))
def joined(pairs, n):
    m = np.zeros((n, n))
    for a, b in pairs: m[a, b] = m[b, a] = 1
    return sparse.coo_array(m)

names = ["Fz", "FCz", "Cz", "CPz", "Pz", "C1", "C2", "Oz"]
near = bleeg.neighbours(names)
x = np.cumsum(rng.normal(size=(9, len(names), 60)), axis=2) / 3
x[:, 1:4, 20:40] += 1.2
t, _, p, _ = permutation_cluster_1samp_test(x.transpose(0, 2, 1), STEP, 512, adjacency=joined(near, len(names)), out_type="mask", tail=0)
f = bleeg.tfce(x, neighbours=near)
check("9 people against 0, all orders", not f.exact or f.permutations != 256)
# MNE hands back t in its first place and keeps the scores to itself, so they are found once more.
from mne.stats.cluster_level import _find_clusters, _setup_adjacency
flat = f.t.T.ravel()
_, score = _find_clusters(flat, STEP, tail=0, adjacency=_setup_adjacency(joined(near, len(names)), flat.size, 60), max_step=1)
check("  scores", far(np.abs(f.score.T.ravel()), score), 1e-9)
check("  p", float(np.abs(f.p.T.ravel() - p.ravel()).max()), 1e-12)

y = np.cumsum(rng.normal(size=(6, len(names), 60)), axis=2) / 3
welch = lambda a, b: ttest_ind(a, b, equal_var=False)[0]
f = bleeg.tfce(x[:6], y, neighbours=near, permutations=5000)
_, _, p, _ = permutation_cluster_test([x[:6].transpose(0, 2, 1), y.transpose(0, 2, 1)], STEP, 5000, tail=0, stat_fun=welch, adjacency=joined(near, len(names)), out_type="mask", seed=1)
check("two groups of 6, p, within chance", float(np.abs(f.p.T.ravel() - p.ravel()).max()), 0.03)

# Maps over people, on the command line, from tables as timefreq writes them.
hz, times = 2.0 * 2 ** (np.arange(12) / 4), np.arange(-10, 30) / 20
maps = np.cumsum(np.cumsum(rng.normal(size=(8, 4, 12, 40)), axis=3), axis=2) / 20
maps[:, 1:3, 4:8, 15:30] += 1
for i, m in enumerate(maps):
    with open(f"p{i}.csv", "w") as out:
        out.write("event,seconds,Hz," + ",".join(f"{n} (dB)" for n in names[1:5]) + "\n")
        for k, s in enumerate(times):
            for q, h in enumerate(hz): out.write(f"go,{s},{h}," + ",".join(repr(float(v)) for v in m[:, q, k]) + "\n")
def group(*a):
    subprocess.run([tool, "group", "out.csv", *(f"p{i}.csv" for i in range(8)), *a], check=True, capture_output=True)
    with open("out.csv", encoding="utf-8", newline="") as f: return list(csv.DictReader(f))
adjacency = combine_adjacency(40, 12, joined(bleeg.neighbours(names[1:5]), 4))
data = maps.transpose(0, 3, 2, 1)
edge = float(__import__("scipy.stats").stats.t.isf(0.025, 7))
t, clusters, p, _ = permutation_cluster_1samp_test(data, edge, 512, adjacency=adjacency, out_type="mask", tail=0)
got = group("--clusters", "--events", "go")
order = sorted(range(len(clusters)), key=lambda k: -abs(t[clusters[k]].sum()))
check("maps of 8 people, number of clusters", abs(len(got) - len(clusters)))
check("  their masses", max(abs(float(g["mass"]) - t[clusters[k]].sum()) for g, k in zip(got, order)), 1e-6)
check("  their p", max(abs(float(g["p"]) - p[k]) for g, k in zip(got, order)), 1e-12)
where = np.nonzero(clusters[order[0]])
g = got[0]
check("  where the heaviest is", [float(g["from"]), float(g["to"]), float(g["Hz from"]), float(g["Hz to"]), g["channels"]] != [times[where[0].min()], times[where[0].max()], hz[where[1].min()], hz[where[1].max()], ",".join(names[1 + c] for c in np.unique(where[2]))])
_, _, p, _ = permutation_cluster_1samp_test(data, STEP, 512, adjacency=adjacency, out_type="mask", tail=0)
got = group("--clusters", "--tfce")
check("  without a threshold, the smallest p", abs(min(float(g["p"]) for g in got) - p.min()) if got else float(p.min() <= 0.05), 1e-12)
g = group("--window", "0:0.5", "--frequencies", "4:8")
inside = data[:, (times >= 0) & (times <= 0.5)][:, :, (hz > 3.99) & (hz < 8.01)].mean((1, 2))
check("  the mean of a part", max(abs(float(r["difference"]) - m) for r, m in zip(g, inside.mean(0))), 1e-9)

def noise(k):
    r = np.random.default_rng(k)
    return bleeg.tfce(np.cumsum(r.normal(size=(12, 8, 60)), axis=2), neighbours=near, permutations=200, seed=k).p.min() <= 0.05
with multiprocessing.get_context("fork").Pool() as pool: fooled = sum(pool.map(noise, range(600)))
check(f"false alarms, {fooled} of 600, share", fooled / 600, 0.07)
sys.exit(1 if wrong else 0)
