"""Compares `measures`, `foretell` and `score` of the command line with the Python package, whose predictor test is written in NumPy.

    pip install -e python
    python3 tests/compare_forecast.py build/bleeg
"""
import csv
import os
import subprocess
import sys
import tempfile

import numpy as np

import bleeg

tool = os.path.abspath(sys.argv[1])
os.chdir(tempfile.mkdtemp())
bad = 0


def run(*a):
    got = subprocess.run([tool, *map(str, a)], capture_output=True, text=True)
    if got.returncode:
        sys.exit(f"{a}: {got.stderr}")
    return got.stdout


def table(name):
    with open(name, encoding="utf-8", newline="") as f:
        head, *rows = csv.reader(f)
    return head, rows


def numbers(rows, skip):
    return np.array([[float(v or "nan") for v in r[skip:]] for r in rows])


def near(what, a, b, within):
    global bad
    a, b = np.asarray(a, float), np.asarray(b, float)
    fine = a.shape == b.shape and np.array_equal(np.isnan(a), np.isnan(b))
    off = np.nanmax(np.abs(a - b) / np.maximum(np.abs(b), 1), initial=0) if fine else np.inf
    bad += not off <= within
    print(f"{'ok ' if off <= within else 'BAD'} {what}: at most {off:.2g} apart")


def told(text):
    return {r.split("\t")[0]: r.split("\t")[1] for r in text.splitlines()}


run("sample", "s.edf")
rec, who = bleeg.open("s.edf"), ["O1", "O2", "Fp1"]
m = rec.measures(who, length=20, every=15, pairs=True, tangents=True)
how = ("--channels", ",".join(who), "--length", 20, "--every", 15)
run("measures", "s.edf", "m.csv", *how)
head, rows = table("m.csv")
near("measures of each and of all lines", numbers(rows, 3), np.c_[m.shared, m.each.reshape(len(m.times), -1)], 1e-6)
near("when", [r[0] for r in rows], m.times, 0)
assert head[3:] == m.shared_names + [f"{l} {n}" for l in m.labels for n in m.names]
run("measures", "s.edf", "p.csv", *how, "--pairs")
near("pairs", numbers(table("p.csv")[1], 4).reshape(len(m.times), 3, -1), m.pairs.transpose(0, 2, 1), 1e-6)
run("measures", "s.edf", "t.csv", *how, "--tangents")
near("tangents", numbers(table("t.csv")[1], 3).reshape(len(m.times), m.tangents.shape[2], 3, -1), m.tangents.transpose(0, 2, 1, 3), 1e-6)

HOUR = 3600
for seed, signal, wide, windows, days in ((0, 0.5, 4, 1, 7), (1, 0.0, 40, 1, 7), (2, 0.4, 5, 3, 7), (3, 0.2, 700, 1, 4), (4, 0.0, 6, 1, 14)):
    rng = np.random.default_rng(seed)
    t = np.arange(days * 24 * 6) * 600.0
    x = rng.standard_normal((len(t), windows, wide)).astype(np.float32)
    fits = [(at, at + 60) for at in np.arange(1, days) * 23.0 * HOUR + rng.uniform(0, 5 * HOUR, days - 1)]
    fits.append((fits[1][0] + 1800, fits[1][0] + 1900))
    for at, _ in fits:
        x[(t < at) & (t > at - HOUR)] += np.float32(signal)
    x[::50] = np.nan
    x[5, 0, 1] = np.nan
    with open("x.csv", "w") as f:
        f.write("from,to,window," + ",".join(f"m{k}" for k in range(wide)) + "\n")
        for i in range(len(t)):
            for w in range(windows):
                f.write(f"{t[i]},{t[i] + 60},{w + 1}," + ",".join("" if np.isnan(v) else repr(float(v)) for v in x[i, w]) + "\n")
    with open("fits.csv", "w") as f:
        f.write("from,to\n" + "".join(f"{float(a)!r},{float(b)!r}\n" for a, b in fits))
    f = bleeg.foretell_seizures(x, t, fits, clock=0, draws=100, seed=seed)
    got = told(run("foretell", "x.csv", "o.csv", "--seizures", "fits.csv", "--draws", 100))
    out = numbers(table("o.csv")[1], 2)
    name = f"{days} days, {windows} × {wide} measures"
    near(f"{name}, risk", out[:, 0], f.risk, 1e-7)
    near(f"{name}, before", out[:, 1], f.before, 0)
    near(f"{name}, score and warned", [got["score"], got["warned of"]], [f.auc, f.warned], 5.1e-4)
    near(f"{name}, rivals", [got["rivals"], got[""]], [f.rivals["recent"], f.rivals["clock"]], 5.1e-4)
    # Other random numbers, so only alike.
    near(f"{name}, luck", float(got["luck"]), f.chance.mean(), 5 * f.chance.std() * np.sqrt(2 / 100))

rng = np.random.default_rng(2)
day = np.arange(400)
risk = np.cos(2 * np.pi * day / 21 + np.cumsum(rng.standard_normal(400)) * 0.25).round(1)
happened = (rng.random(400) < 0.1 * (1 + risk)).astype(float)
risk[::9], happened[5::31] = np.nan, np.nan
with open("days.csv", "w") as f:
    f.write("day,risk,happened\n" + "".join(f"{d},{'' if np.isnan(r) else r},{'' if np.isnan(h) else h}\n" for d, r, h in zip(day, risk, happened)))
s, got = bleeg.score_forecast(risk, happened), told(run("score", "days.csv"))
near("a forecast of days", [got[k] for k in ("events", "score", "caught", "luck")], [s.events, s.auc, s.caught, s.chance], 5.1e-4)
sys.exit(bad > 0)
