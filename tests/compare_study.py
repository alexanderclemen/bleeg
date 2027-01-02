"""Check `bleeg study` against the same steps in MNE, SciPy and NumPy, on people of a public study of word pairs.

    python3 tests/compare_study.py build/bleeg FOLDER

Downloads six people of https://doi.org/10.18112/openneuro.ds007052.v1.1.2 (CC0, 200 MB) into FOLDER unless they are there. Needs mne and scipy.
"""
import csv, os, subprocess, sys, tempfile, urllib.request
import mne, numpy as np
from scipy import signal, stats
mne.set_log_level("error")

tool, folder, bad = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]), 0
people = ["sub-1001", "sub-1002", "sub-1004", "sub-1005", "sub-1006", "sub-1010"]
paths = []
for who in people:
    for end in ("eeg.set", "events.tsv"):
        name = f"{who}/eeg/{who}_task-WordPR_{end}"
        path = os.path.join(folder, name)
        if not os.path.exists(path):
            os.makedirs(os.path.dirname(path), exist_ok=True)
            urllib.request.urlretrieve(f"https://s3.amazonaws.com/openneuro.org/ds007052/{name}", path + ".part")
            os.rename(path + ".part", path)
    paths.append(os.path.join(folder, f"{who}/eeg/{who}_task-WordPR_eeg.set"))

def check(what, off, most):
    global bad
    fine = off <= most
    bad += not fine
    print(f"{'ok ' if fine else 'BAD'} {what}: off by {off:.2g}, allowed {most:g}")

LOW, HIGH, BEFORE, AFTER, CENTRE = 0.1, 30, 0.2, 0.8, ["Cz", "CPz", "Pz"]
# An electrode that came loose jumps by more than this many µV. bleeg filters a trial with 30 s around it and not with the
# whole recording, so a trace of such a jump stays: PO7 of sub-1002 jumps by 400 mV, and with 60 s the difference is gone.
LOOSE = 1e5
RECIPE = f"""low {LOW}
high {HIGH}
reference TP9+TP10
eog VEOG L-FP2, HEOG R-HEOG L
condition unrelated = 221, 222 then 201 not 202
condition related = 211, 212 then 201 not 202
answer 0.2:1.5
before {BEFORE}
after {AFTER}
reject LIMIT
region centre = {', '.join(CENTRE)}
window N400 = 0.3:0.5 negative
"""

def filtered(x, rate):
    """Each filter forwards and backwards by itself, as bleeg does it."""
    pad = min(x.shape[1] - 1, int(np.ceil(rate)))
    for hz, kind in ((LOW, "highpass"), (HIGH, "lowpass")):
        x = signal.sosfiltfilt(signal.butter(2, hz, kind, fs=rate, output="sos"), x, axis=1, padtype="odd", padlen=pad)
    return x

def one(path, eyes, limit):
    raw = mne.io.read_raw_eeglab(path, preload=True)
    rate, names = raw.info["sfreq"], raw.ch_names
    x = raw.get_data() * 1e6
    rows = [(float(r["onset"]), r["value"]) for r in csv.DictReader(open(path.replace("eeg.set", "events.tsv")), delimiter="\t")]
    heads = [n for n in names if "EOG" not in n]
    at = lambda n: x[names.index(n)]
    lines = np.array([at(n) for n in heads] + [at("VEOG L") - at("FP2"), at("HEOG R") - at("HEOG L")])
    def right(codes):
        out = []
        for i, (t, code) in enumerate(rows):
            if code not in codes: continue
            later = [c for u, c in rows[i + 1:] if 0.2 - 1e-6 <= u - t <= 1.5 + 1e-6 and c in ("201", "202")]
            if later and later[0] == "201": out.append(round(t * rate))
        return out
    events = [right(("221", "222")), right(("211", "212"))]
    a, b = round(BEFORE * rate), round(AFTER * rate)
    def epochs(y, list_):
        e = np.array([y[:, s - a:s + b + 1] for s in list_])
        return e - e[:, :, :a + 1].mean(2, keepdims=True)
    y = filtered(lines, rate)
    if eyes:
        info = mne.create_info(len(lines), rate, ["eeg"] * len(heads) + ["eog"] * 2)
        ep = np.concatenate([(e := epochs(y, l)) - e.mean(0) for l in events])
        with info._unlock(): info["custom_ref_applied"] = mne._fiff.constants.FIFF.FIFFV_MNE_CUSTOM_REF_ON
        model = mne.preprocessing.EOGRegression(picks="eeg", picks_artifact="eog", proj=False).fit(mne.EpochsArray(ep * 1e-6, info, baseline=None))
        y = y.copy()
        y[:len(heads)] -= model.coef_ @ y[len(heads):]
    y = y[:len(heads)]
    y = y - y[[heads.index("TP9"), heads.index("TP10")]].mean(0)
    out, kept = [], []
    for l in events:
        e = epochs(y, l)
        e = e[(np.ptp(e, axis=2) <= limit).all(1)]
        kept.append(len(e))
        out.append(e.mean(0))
    return np.array(out), kept, heads, np.arange(-a, b + 1) / rate, np.ptp(x[[names.index(n) for n in heads]], axis=1) > LOOSE

os.chdir(tempfile.mkdtemp())
for eyes in (False, True):
    what = "with regression on the eyes" if eyes else "without anything about the eyes"
    limit = 100 if eyes else 250
    recipe = RECIPE.replace("LIMIT", str(limit))
    with open("recipe.txt", "w") as f: f.write(recipe.replace("eog ", "eyes regression\neog ") if eyes else "\n".join(l for l in recipe.split("\n") if not l.startswith("eog")))
    subprocess.run([tool, "study", "recipe.txt", "out", *paths], check=True, capture_output=True)
    theirs = [one(p, eyes, limit) for p in paths]
    off, jumped, windows, peaks = 0, 0, [], []
    for who, (mean, kept, heads, times, loose) in zip(people, theirs):
        rows = list(csv.reader(open(f"out/people/{who}.csv")))
        for k, event in enumerate(("unrelated", "related")):
            got = np.array([[float(v) for v in r[2:2 + len(heads)]] for r in rows[1:] if r[0] == event]).T
            apart = np.abs(got - mean[k]).max(1)
            off, jumped = max(off, apart[~loose].max()), max(jumped, apart[loose].max(initial=0))
        line = mean[:, [heads.index(n) for n in CENTRE]].mean(1)
        inside = (times >= 0.3 - 1e-6) & (times <= 0.5 + 1e-6)
        windows.append(line[:, inside].mean(1))
        for y in line:
            i = [i for i in signal.argrelmin(y)[0] if inside[i]]
            peaks.append(min(y[i]) if i else np.nan)
    table = list(csv.DictReader(open("out/people.csv")))
    same = all([int(r["unrelated: kept"]), int(r["related: kept"])] == t[1] for r, t in zip(table, theirs))
    print(f"{'ok ' if same else 'BAD'} the same trials {what}: {[t[1] for t in theirs]}"); bad += not same
    check(f"averages of {len(people)} people {what}, µV", off, 1e-4)
    check("the same where an electrode came loose, µV", jumped, 1e-3)
    rows = list(csv.DictReader(open("out/measures.csv")))
    check("means of the window, µV", np.abs(np.array([float(r["mean"]) for r in rows]).reshape(-1, 2) - windows).max(), 1e-4)
    got = np.array([float(r["peak"] or "nan") for r in rows])
    check("peaks, µV", 0 if np.array_equal(np.isnan(got), np.isnan(peaks)) and np.nanmax(np.abs(got - peaks)) < 1e-4 else 1, 0)
    row = next(csv.DictReader(open("out/results.csv")))
    w = np.array(windows)
    t = stats.ttest_rel(w[:, 0], w[:, 1])
    check("t over people", abs(float(row["t"]) / t.statistic - 1), 1e-4)
    check("p over people", abs(float(row["p"]) / t.pvalue - 1), 1e-3)
# Which of three conditions differ: one of the two is cut in two by its codes. The means of the windows were checked above.
with open("recipe.txt", "w") as f: f.write("\n".join(l for l in RECIPE.replace("LIMIT", "250").replace("condition unrelated = 221, 222", "condition first = 221 then 201 not 202\ncondition second = 222").split("\n") if not l.startswith("eog")) + "window late = 0.5:0.7\n")
subprocess.run([tool, "study", "recipe.txt", "out", *paths], check=True, capture_output=True)
mean = {}
for r in csv.DictReader(open("out/measures.csv")): mean.setdefault((r["window"], r["condition"]), []).append(float(r["mean"]))
rows, off = list(csv.DictReader(open("out/pairs.csv"))), 0
for window in ("N400", "late"):
    mine = [r for r in rows if r["window"] == window]
    t = [stats.ttest_rel(mean[window, r["first"]], mean[window, r["second"]]) for r in mine]
    p = np.array([x.pvalue for x in t])
    # Holm, written another way: the largest of the steps up to this one.
    holm = [min(1, max((p >= q).sum() * q for q in p if q <= one)) for one in p]
    for r, x, h in zip(mine, t, holm):
        ci = x.confidence_interval(0.95)
        for got, want in ((r["t"], x.statistic), (r["p"], x.pvalue), (r["low"], ci.low), (r["high"], ci.high), (r["p_holm"], h)): off = max(off, abs(float(got) / want - 1))
check(f"{len(rows)} pairs of three conditions: t, interval, p and p after Holm", off, 1e-9)
sys.exit(bad > 0)
