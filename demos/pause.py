"""A recording with a pause, made from a real one, so that every right answer is known.

    python3 demos/pause.py FOLDER [build/bleeg]     writes FOLDER/edfd/S001R01-paused.edf (EDF+D)

Data and citation as in eyes.py. Of the 61 seconds of S001R01 the seconds 20 to 29 are left out: samples and times on both
sides stay what they were. Public recordings marked EDF+D are nearly always without a pause; see ds006234 in fetch.sh,
CC0, https://doi.org/10.18112/openneuro.ds006234.v1.0.1.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tool
import numpy as np

src, out = f"{sys.argv[1]}/eegmmidb/S001R01.edf", f"{sys.argv[1]}/edfd/S001R01-paused.edf"
d = open(src, "rb").read()
start, n, ns = int(d[184:192]), int(d[236:244]), int(d[252:256])
size = 2 * sum(int(d[256 + 216 * ns + 8 * i:264 + 216 * ns + 8 * i]) for i in range(ns))
keep = [i for i in range(n) if not 20 <= i < 30]
head = d[:192] + b"EDF+D".ljust(44) + str(len(keep)).encode().ljust(8) + d[244:start]
open(out, "wb").write(head + b"".join(d[start + i * size:start + (i + 1) * size] for i in keep))
print(f"{out}: {len(keep)} s of signal between 0 and {n} s, nothing from 20 to 30 s")

import mne
mne.set_log_level("ERROR")
whole, raw = mne.io.read_raw_edf(src, preload=True), mne.io.read_raw_edf(out, preload=True)
fs = int(raw.info["sfreq"])
a, b = whole.get_data() * 1e6, raw.get_data() * 1e6
print(f"MNE: {b.shape[1] / fs:.0f} s long, annotations {sorted(set(raw.annotations.description))}")
print("MNE's samples at 30 s are the original ones at 30 s:", bool(b.shape[1] >= 31 * fs and np.allclose(a[:, 30 * fs:31 * fs], b[:, 30 * fs:31 * fs])))
print("MNE's samples at 20 s are the original ones at 30 s:", bool(np.allclose(a[:, 30 * fs:31 * fs], b[:, 20 * fs:21 * fs])))
o = [c.rstrip(".") for c in whole.ch_names].index("Oz")
n = 4 * fs
def welch(parts):
    s = k = 0
    for x in parts:
        p, f = mne.time_frequency.psd_array_welch(x, fs, n_fft=n, n_per_seg=n, n_overlap=n // 2, window="hamming")
        m = (len(x) - n) // (n // 2) + 1
        s, k = s + p * m, k + m
    p = s / k
    return p[(f >= 8) & (f < 13)].sum() * f[1], k
x = a[o]
right = welch([x[:20 * fs], x[30 * fs:]])
print("alpha at Oz, no segment across the pause: %.6f µV² from %d segments" % right)
print("alpha at Oz, wrongly joined over the pause: %.6f µV² from %d segments" % welch([np.r_[x[:20 * fs], x[30 * fs:]]]))
if len(sys.argv) > 2:
    row = tool.table(sys.argv[2], "bands", out, "--channels", "Oz")[0][0]
    tool.agree("segments", int(row[4]), right[1], 0, True)
    tool.agree("alpha beside a pause", float(row[7]), right[0], 1e-6, True)
    tool.finish()
