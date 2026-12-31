"""Set `bleeg decode` against scikit-learn and pyRiemann, and see how often it finds something where nothing is.

    pip install mne scikit-learn pyriemann edfio
    python3 tests/compare_decode.py build/bleeg FOLDER

FOLDER holds or gets runs of the EEG Motor Movement/Imagery Dataset (PhysioNet, ODC-BY): twelve people who imagine closing the left or the right fist.
"""
import csv
import os
import subprocess
import sys
import urllib.request
from concurrent.futures import ProcessPoolExecutor

import mne
import numpy as np
from pyriemann.tangentspace import TangentSpace
from sklearn.covariance import ledoit_wolf
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

mne.set_log_level("ERROR")
tool, folder = os.path.abspath(sys.argv[1]), sys.argv[2]
os.makedirs(folder, exist_ok=True)
at = lambda name: os.path.join(folder, name)


def bleeg(*a):
    p = subprocess.run([tool, *map(str, a)], capture_output=True, text=True)
    assert p.returncode == 0, p.stderr
    return p.stderr


def rows(name):
    with open(at(name), encoding="utf-8") as f: return list(csv.DictReader(f))


def joined(s):
    """The three runs of one person as one recording."""
    to = at(f"all{s}.edf")
    if os.path.exists(to): return to
    runs = []
    for r in (4, 8, 12):
        name = f"S{s:03d}R{r:02d}.edf"
        if not os.path.exists(at(name)): urllib.request.urlretrieve(f"https://physionet-open.s3.amazonaws.com/eegmmidb/1.0.0/S{s:03d}/{name}", at(name))
        runs.append(mne.io.read_raw_edf(at(name), preload=True))
    raw = mne.concatenate_raws(runs)
    a = raw.annotations
    raw.set_annotations(a[[not d.startswith(("BAD", "EDGE")) for d in a.description]])
    raw.export(to, overwrite=True)
    return to


def folds(y):
    f = np.zeros(len(y), int)
    for c in (0, 1): f[y == c] = np.arange((y == c).sum()) * 5 // (y == c).sum()
    return f


def told(x, y):
    """The same method out of scikit-learn's parts."""
    f, right = folds(y), []
    for k in range(5):
        s = StandardScaler().fit(x[f != k])
        a, b, l = s.transform(x[f != k]), s.transform(x[f == k]), y[f != k]
        w = np.linalg.solve(ledoit_wolf(a, assume_centered=True)[0], a[l == 1].mean(0) - a[l == 0].mean(0))
        right.append(roc_auc_score(y[f == k], b @ w))
    return np.mean(right)


def usual(x, y, model):
    f = folds(y)
    return np.mean([roc_auc_score(y[f == k], model.fit(x[f != k], y[f != k]).decision_function(x[f == k])) for k in range(5)])


def epochs(name, *a):
    bleeg("epochs", *a[:1], at(name), *a[1:])
    r = rows(name)
    d = np.array([[float(v) for v in list(q.values())[3:]] for q in r])
    n = int(r[-1]["epoch"])
    d = d.reshape(n, -1, d.shape[1])
    return np.array([float(q["seconds"]) for q in r[: d.shape[1]]]), d.transpose(0, 2, 1), np.array([r[i * d.shape[1]]["event"] == a[a.index("--events") + 1].split(",")[1] for i in range(n)]).astype(int)


def person(s):
    rec, how = joined(s), ("--reference", "average", "--after", 3.5)
    # Voltages at every moment: rest against a fist.
    bleeg("decode", rec, at(f"v{s}.csv"), "--events", "T0,T1", "--reference", "average", "--permutations", 100)
    t, d, y = epochs(f"ev{s}.csv", rec, "--events", "T0,T1", "--reference", "average")
    mine, off = rows(f"v{s}.csv"), []
    for q in mine:
        i = np.argsort(np.abs(t - float(q["seconds"])), kind="stable")[:3]
        off.append(abs(float(q["right"]) - told(d[:, :, i].mean(2), y)))
    # Rhythms over three seconds: left against right.
    out = bleeg("decode", rec, at(f"p{s}.csv"), "--events", "T1,T2", "--power", "8:30", "--window", "0.5:3.5", *how)
    t, d, y = epochs(f"ep{s}.csv", rec, "--events", "T1,T2", "--low", 8, "--high", 30, "--baseline", "none", *how)
    d = d[:, :, t >= 0.5 - 1e-9]
    c = d @ d.transpose(0, 2, 1) / d.shape[2]
    u = 1 / np.sqrt(np.einsum("ncc->nc", c).mean(0))
    c *= u[:, None] * u
    c = 0.95 * c + 0.05 * np.einsum("ncc->n", c)[:, None, None] / c.shape[1] * np.eye(c.shape[1])
    lda = lambda: LinearDiscriminantAnalysis(solver="lsqr", shrinkage="auto")
    r = float(out.split("picked in ")[1].split(" %")[0]) / 100
    for f in (f"ev{s}.csv", f"ep{s}.csv"): os.remove(at(f))
    return max(off), r, told(TangentSpace({"mean": "euclid", "map": "riemann"}).fit(c).transform(c), y), usual(c, y, make_pipeline(TangentSpace("riemann"), StandardScaler(), lda())), usual(np.log(np.einsum("ncc->nc", c)), y, make_pipeline(StandardScaler(), lda()))


def nothing(k):
    """Events at random moments of a recording of rest."""
    rng = np.random.default_rng(k)
    notes = mne.io.RawArray(np.zeros((1, 6000)), mne.create_info(["x"], 100, "eeg"))
    n = 40
    notes.set_annotations(mne.Annotations(1.0 + 1.4 * np.arange(n), 0.0, rng.permutation(["A", "B"] * (n // 2))))
    notes.export(at(f"notes{k}.edf"), overwrite=True)
    rest = at("S001R02.edf")
    out = [bleeg("decode", rest, at(f"n{k}.csv"), "--events", "A,B", "--notes", at(f"notes{k}.edf"), "--reference", "average", "--permutations", 200, *a) for a in ([], ["--power", "8:30", "--window", "0:0.8"])]
    for f in (f"notes{k}.edf", f"n{k}.csv"): os.remove(at(f))
    return ["don't tell" not in o for o in out]


if not os.path.exists(at("S001R02.edf")): urllib.request.urlretrieve("https://physionet-open.s3.amazonaws.com/eegmmidb/1.0.0/S001/S001R02.edf", at("S001R02.edf"))
for s in range(1, 13): joined(s)
with ProcessPoolExecutor(4) as pool: all_ = np.array(list(pool.map(person, range(1, 13))))
print("voltages at each moment, furthest from scikit-learn:", all_[:, 0].max())
print("left or right fist from 8 to 30 Hz, by person: bleeg, its method out of other parts, tangent space of pyRiemann with LDA, power of each channel with LDA")
print(np.round(all_[:, 1:], 3))
print("mean", np.round(all_[:, 1:].mean(0), 3))
with ProcessPoolExecutor(4) as pool: found = np.array(list(pool.map(nothing, range(200))))
print("of 200 times that nothing was there, found something: voltages", found[:, 0].sum(), "rhythm", found[:, 1].sum())
