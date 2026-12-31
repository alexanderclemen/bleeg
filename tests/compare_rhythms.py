"""Set `bleeg rhythms` against specparam (as fooof 1.1) on the same spectra.

    pip install fooof
    python3 tests/compare_rhythms.py build/bleeg RECORDING ...
"""
import csv
import os
import subprocess
import sys
import tempfile
import warnings

import numpy as np

warnings.simplefilter("ignore")
from fooof import FOOOF

tool, folder = sys.argv[1], tempfile.mkdtemp()


def table(cmd, file, *a):
    to = os.path.join(folder, "t.csv")
    subprocess.run([tool, cmd, file, to, *map(str, a)], check=True, capture_output=True)
    with open(to, encoding="utf-8", newline="") as f: return list(csv.DictReader(f))


BANDS = ("delta", 1, 4), ("theta", 4, 8), ("alpha", 8, 13), ("beta", 13, 30), ("gamma", 30, 45)
slope, at, rise, width, fit, same, different, channels = [], [], [], [], [], 0, 0, 0
for file in sys.argv[2:]:
    how = "--reference", "average"
    s, mine = table("spectrum", file, *how), table("rhythms", file, *how)
    hz = np.array([float(r["Hz"]) for r in s])
    for q in mine:
        if not q["slope"]: continue
        channels += 1
        f = FOOOF(peak_width_limits=(1, 8), max_n_peaks=6, min_peak_height=0.1, verbose=False)
        f.fit(hz, np.array([float(r[q["channel"]]) for r in s]), (2, 40))
        slope.append(float(q["slope"]) - f.aperiodic_params_[1])
        fit.append(float(q["explained (%)"]) / 100 - (1 - np.sum((f.power_spectrum - f.fooofed_spectrum_) ** 2) / np.sum((f.power_spectrum - f.power_spectrum.mean()) ** 2)))
        for name, a, b in BANDS:
            p = [g for g in f.gaussian_params_ if a <= g[0] < b]
            if bool(p) != bool(q[f"{name} (Hz)"]): different += 1
            elif p:
                # Which is the highest depends on what overlaps, so take the nearest.
                g = min(p, key=lambda g: abs(g[0] - float(q[f"{name} (Hz)"])))
                h = sum(k[1] * np.exp(-((g[0] - k[0]) ** 2) / 2 / k[2] ** 2) for k in f.gaussian_params_)
                same += 1
                at.append(float(q[f"{name} (Hz)"]) - g[0]), rise.append(float(q[f"{name} (dB)"]) - 10 * h), width.append(float(q[f"{name} width (Hz)"]) - 2 * g[2])
print("explains more than specparam by 0.001 or more:", sum(v > 0.001 for v in fit), "channels; less:", sum(v < -0.001 for v in fit))
print(channels, "channels;", same, "rhythms in both,", different, "in one only")
for name, x in (("slope", slope), ("explained", fit), ("middle (Hz)", at), ("rise (dB)", rise), ("width (Hz)", width)): print(f"{name}: median difference {np.median(np.abs(x)):.2g}, 99 % below {np.percentile(np.abs(x), 99):.2g}, largest {np.max(np.abs(x)):.2g}")
