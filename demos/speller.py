"""Flashes of the letter that someone is looking for give a P300: 12 people, their runs 1 to 5. EDF+ files with a text for each flash.

    python3 demos/speller.py FOLDER [build/bleeg]

Data: ERP-based Brain-Computer Interface recordings 1.0.0 (PhysioNet erpbci, https://doi.org/10.13026/C2101S), Open Data
Commons Attribution License 1.0. Cite Citi, Poli and Cinel 2010, J Neural Eng 7:056006, and PhysioNet.
"""
import glob, re
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tool
import mne, numpy as np
from scipy import stats

mne.set_log_level("ERROR")
KEEP = ["Fz", "Cz", "Pz", "Oz", "EARL", "EARR"]
runs = {}
print("person run  letter  flashes with it, without   P300 at Pz, 300 to 500 ms: with - without (µV)")
for path in sorted(glob.glob(f"{sys.argv[1]}/erpbci/s??rc0[1-5].edf")):
    raw = mne.io.read_raw_edf(path, include=KEEP, preload=True)
    raw.set_eeg_reference(["EARL", "EARR"])
    # The same filters as bleeg --low 0.5 --high 20: Butterworth, order 2, forwards and backwards, each edge by itself.
    for low, high in ((0.5, None), (None, 20)): raw.filter(low, high, picks="all", method="iir", iir_params=dict(order=2, ftype="butter", output="sos"))
    letter = next(re.match(r"#Tgt(.)_", d)[1] for d in raw.annotations.description if d.startswith("#Tgt"))
    ids = {d: 1 + (letter in d) for d in set(raw.annotations.description) if d[0] != "#"}
    events, _ = mne.events_from_annotations(raw, ids)
    ep = mne.Epochs(raw, events, dict(other=1, target=2), -0.1, 0.7, baseline=(-0.1, 0), picks=["Pz"], reject=dict(eeg=100e-6), preload=True)
    if len(sys.argv) > 2:
        for what in ("target", "other"):
            texts = ",".join(t for t in ids if (letter in t) == (what == "target"))
            (n, mean), = tool.average(sys.argv[2], path, "--events", texts, "--together", "--channels", "Pz", "--reference", "EARL+EARR", "--low", 0.5, "--high", 20, "--before", 0.1, "--after", 0.7, "--reject", 100).values()
            tool.agree("epochs kept", n, len(ep[what]), 0, True)
            tool.agree("averages", mean, ep[what].average().get_data()[0] * 1e6, 1e-3)
    d = (ep["target"].average().get_data()[0] - ep["other"].average().get_data()[0]) * 1e6
    w = (ep.times >= 0.2999) & (ep.times <= 0.5001)
    who, run = path[-11:-8], path[-6:-4]
    runs.setdefault(who, []).append(d)
    print(f"{who:<7}{run:<5}{letter:<8}{len(ep['target']):8}{len(ep['other']):12}{d[w].mean():16.3f}")
people = np.array([np.mean(x, 0) for x in runs.values()])
for who, d in zip(runs, people): print(f"{who}: {d[w].mean():7.3f} µV, peak {d[w].max():.3f}")
d = people.mean(0)
k = np.argmax(np.where((ep.times > 0.2) & (ep.times < 0.6), d, -np.inf))
x = people[:, w].mean(1)
t, p = stats.ttest_1samp(x, 0)
print(f"all: with - without peaks at {ep.times[k]:.3f} s with {d[k]:.3f} µV at Pz; 300 to 500 ms: {x.mean():.3f} µV, positive in {(x > 0).sum()} of {len(x)}, t({len(x) - 1}) = {t:.3f}, p = {p:.2g}")
if len(sys.argv) > 2: tool.finish()
