"""Band power by sleep stage: delta grows from light to deep sleep, spindles (sigma) stand out in stage 2.
The recording runs for 22 hours, so "Sleep stage W" is mostly daytime with movement; don't read its delta as sleepiness.

    python3 demos/sleep.py FOLDER [build/bleeg]

Data: Sleep-EDF Database Expanded 1.0.0 (PhysioNet, https://doi.org/10.13026/C2X676), Open Data Commons Attribution
License 1.0. Cite Kemp et al. 2000, IEEE Trans Biomed Eng 47(9):1185-1194, and PhysioNet.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tool
import mne, numpy as np

mne.set_log_level("ERROR")
NIGHT, SCORES = (f"{sys.argv[1]}/sleep-edfx/{f}.edf" for f in ("SC4001E0-PSG", "SC4001EC-Hypnogram"))
raw = mne.io.read_raw_edf(NIGHT, include=["EEG Fpz-Cz", "EEG Pz-Oz"], preload=True)
notes = mne.read_annotations(SCORES)
fs, n = raw.info["sfreq"], int(4 * raw.info["sfreq"])
BANDS = dict(delta=(1, 4), theta=(4, 8), alpha=(8, 13), sigma=(12, 15), beta=(13, 30))
use = ("--notes", SCORES, "--channels", ",".join(raw.ch_names))
got = tool.table(sys.argv[2], "bands", NIGHT, "--each-note", *use)[0] if len(sys.argv) > 2 else []
print("stage            channel     segments", *(f"{b:>9}" for b in BANDS), "  µV², then sigma/(1-45 Hz) in %")
for stage in sorted(set(notes.description)):
    total, count = 0, 0
    for a, d in zip(notes.onset[notes.description == stage], notes.duration[notes.description == stage]):
        x = raw.get_data(start=int(round(a * fs)), stop=min(int(round((a + d) * fs)), raw.n_times)) * 1e6
        if x.shape[1] < n: continue
        p, f = mne.time_frequency.psd_array_welch(x, fs, n_fft=n, n_per_seg=n, n_overlap=n // 2, window="hamming")
        k = (x.shape[1] - n) // (n // 2) + 1
        total, count = total + p * k, count + k
    if not count: continue
    p = total / count
    band = lambda a, b: p[:, (f >= a) & (f < b)].sum(1) * f[1]
    if got:
        lines, _ = tool.table(sys.argv[2], "spectrum", NIGHT, "--during", stage, *use)
        hz, power = np.array(lines, float)[:, 0], np.array(lines, float)[:, 1:].T
        tool.agree("sigma from the spectrum", power[:, (hz >= 12) & (hz < 15)].sum(1) * hz[1], band(12, 15), 1e-6, True)
        for c in range(2):
            row = next(g for g in got if g[0] == stage and g[3] == raw.ch_names[c])
            tool.agree("segments", int(row[4]), count, 0, True)
            for k, b in enumerate(("delta", "theta", "alpha", "beta")): tool.agree("bands", float(row[5 + k]), band(*BANDS[b])[c], 1e-6, True)
    for c, name in enumerate(raw.ch_names):
        print(f"{stage:<16} {name:<11} {count:8}", *(f"{band(*b)[c]:9.2f}" for b in BANDS.values()), f"  {100 * band(12, 15)[c] / band(1, 45)[c]:6.2f}")
if len(sys.argv) > 2: tool.finish()
