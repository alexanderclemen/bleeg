"""Imagining to move a hand lowers mu and beta power over the hand areas, more so opposite to the hand.

    python3 demos/hands.py FOLDER [build/bleeg]

Data and citation as in eyes.py. Runs 4, 8 and 12: T0 rest, T1 left fist, T2 right fist, all imagined.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tool
import mne, numpy as np
from scipy import stats

mne.set_log_level("ERROR")
AT, BANDS = ["C3", "C4"], dict(mu=(8, 13), beta=(13, 30))
rows = []
for s in range(1, 21):
    total, count = {}, {}
    for r in (4, 8, 12):
        here = {}
        raw = mne.io.read_raw_edf(f"{sys.argv[1]}/eegmmidb/S{s:03}R{r:02}.edf", preload=True)
        raw.rename_channels(lambda n: n.rstrip("."))
        raw.set_eeg_reference("average")
        fs = raw.info["sfreq"]
        n, x = int(2 * fs), raw.get_data(AT) * 1e6
        for a, d, what in zip(raw.annotations.onset, raw.annotations.duration, raw.annotations.description):
            y = x[:, int(round(a * fs)):int(round((a + d) * fs))]
            if y.shape[1] < n: continue
            p, f = mne.time_frequency.psd_array_welch(y, fs, n_fft=n, n_per_seg=n, n_overlap=n // 2, window="hamming")
            k = (y.shape[1] - n) // (n // 2) + 1
            here[what] = (here.get(what, (0, 0))[0] + p * k, here.get(what, (0, 0))[1] + k)
            total[what], count[what] = total.get(what, 0) + p * k, count.get(what, 0) + k
        if len(sys.argv) > 2:
            got, _ = tool.table(sys.argv[2], "bands", f"{sys.argv[1]}/eegmmidb/S{s:03}R{r:02}.edf", "--each-note", "--channels", ",".join(AT), "--segment", 2, "--reference", "average")
            for g in got:
                p, k = here[g[0]]
                c = AT.index(g[3].rstrip("."))
                tool.agree("segments", int(g[4]), k, 0, True)
                for column, (a, b) in ((7, BANDS["mu"]), (8, BANDS["beta"])): tool.agree("mu and beta", float(g[column]), (p / k)[c, (f >= a) & (f < b)].sum() * f[1], 1e-6, True)
    rows.append([[(total[w] / count[w])[:, (f >= a) & (f < b)].sum(1) * f[1] for a, b in BANDS.values()] for w in ("T0", "T1", "T2")])
x = np.log10(rows)  # people × (rest, left, right) × bands × (C3, C4)
def test(what, d):
    t, p = stats.ttest_1samp(d, 0)
    print(f"{what:<58}{100 * (10 ** d.mean() - 1):+6.1f} %, lower in {(d < 0).sum():2} of {len(d)}, t = {t:6.3f}, p = {p:.2g}")
for b, name in enumerate(BANDS):
    test(f"{name}: imagining against rest, C3 and C4", (x[:, 1:, b].mean(1) - x[:, 0, b]).mean(1))
    test(f"{name}: the side opposite to the hand against the same side", ((x[:, 1, b, 1] - x[:, 1, b, 0]) - (x[:, 2, b, 1] - x[:, 2, b, 0])) / 2)
print("S001 (µV²), rest, left, right:", *(f"{n} {c} " + " ".join(f"{10 ** x[0, w, b, k]:.4f}" for w in range(3)) + ";" for b, n in enumerate(BANDS) for k, c in enumerate(AT)))
if len(sys.argv) > 2: tool.finish()
