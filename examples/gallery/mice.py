"""Not only people: how a mouse sleeps. 10 mice from five laboratories, EDF of up to three days, sleep stages from a table.

    python mice.py FOLDER

Data: OpenNeuro ds006366 (Mouse Sleep Staging Validation), CC0, https://doi.org/10.18112/openneuro.ds006366.v1.0.1; https://doi.org/10.1093/sleepadvances/zpaf025
The first two mice of each laboratory, the first 12 hours of each. In mice, deep sleep has slow waves (1 to 4 Hz) and REM sleep a theta rhythm (here 6 to 10 Hz).
"""
import glob, sys
import numpy as np
import bleeg
from common import *

STAGES, HOURS = {"1": "Awake", "2": "NREM sleep", "3": "REM sleep"}, 12

def notes(path):
    """One note for each unbroken stretch of a stage."""
    out = []
    for r in rows(path.replace("_eeg.edf", "_events.tsv")):
        at, lasts, stage = float(r["onset"]), float(r["duration"]), STAGES.get(r["stage"], "other")
        if at >= HOURS * 3600: break
        if out and out[-1].text == stage and abs(out[-1].at + out[-1].lasts - at) < 1e-6: out[-1] = bleeg.Note(out[-1].at, out[-1].lasts + lasts, stage)
        else: out.append(bleeg.Note(at, lasts, stage))
    return out

def mouse(path):
    rec, n = bleeg.open(path), notes(path)
    have = [s for s in STAGES.values() if any(x.text == s for x in n)]
    return {s: rec.spectrum("EEG1", 0, min(rec.seconds, HOURS * 3600), during=s, notes=n) for s in have}

def share(s, low, high):
    p = s.power[0]
    return p[(s.hz >= low) & (s.hz < high)].sum() / p[(s.hz >= 1) & (s.hz < 30)].sum()

def by_mne(path, stage):
    """Whole segments of 4 seconds that overlap by half inside every stretch."""
    import mne
    raw = mne.io.read_raw_edf(path, verbose="error")
    fs = raw.info["sfreq"]
    x, w, total, count = raw.get_data(["EEG1"])[0] * 1e6, int(4 * fs), 0, 0
    for n in notes(path):
        if n.text != stage: continue
        a, b = round(n.at * fs), round(min(n.at + n.lasts, HOURS * 3600) * fs)
        k = (min(b, len(x)) - a - w) // (w // 2) + 1
        if k < 1: continue
        p, f = mne.time_frequency.psd_array_welch(x[None, a:a + w + (k - 1) * (w // 2)], fs, n_fft=w, n_overlap=w // 2, window="hamming", verbose="error")
        total, count = total + p[0] * k, count + k
    return f, total / count, count

if __name__ == "__main__":
    paths = sorted(glob.glob(f"{sys.argv[1]}/ds006366/*/eeg/*.edf"))
    got = everyone(mouse, paths)
    whole = [g for g in got if len(g) == 3]
    print(f"{len(got)} mice, {len(whole)} with all three stages; segments: " + ", ".join(f"{s} {sum(g[s].segments for g in whole)}" for s in STAGES.values()))
    for name, low, high, more, less in (("slow waves, 1 to 4 Hz", 1, 4, "NREM sleep", "Awake"), ("theta, 6 to 10 Hz", 6, 10, "REM sleep", "NREM sleep")):
        v = {s: np.array([share(g[s], low, high) * 100 for g in whole]) for s in STAGES.values()}
        print(f"{name}, share of the power from 1 to 30 Hz: " + ", ".join(f"{s} {x.mean():.0f} %" for s, x in v.items()))
        against_zero(f"{more} minus {less}", v[more] - v[less], "percentage points")
    f, p, count = by_mne(paths[4], "REM sleep")
    print(f"segments of REM sleep in one mouse: bleeg {got[4]['REM sleep'].segments}, MNE {count}")
    agree(list(zip(got[4]["REM sleep"].power[0], p)), 1e-6)
    fig, ax = figure()
    for s, color in zip(STAGES.values(), (AQUA, BLUE, ORANGE)):
        y = [g[s].power[0] / g[s].power[0][(g[s].hz >= 1) & (g[s].hz < 30)].sum() / g[s].hz[1] * 100 for g in whole]
        hz = whole[0][s].hz
        w = (hz >= 1) & (hz <= 20)
        band(ax, hz[w], np.array(y)[:, w], color, s)
    ax.set(xlabel="Hz", ylabel="Share of the power, % per Hz", title=f"Mean of {len(whole)} mice and its 95 % confidence interval")
    ax.legend()
    save(fig, "mice")
