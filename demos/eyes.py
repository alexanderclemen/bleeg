"""Closing the eyes raises alpha power over the back of the head: 20 people, paired test.

    python3 demos/eyes.py FOLDER [build/bleeg]          FOLDER as filled by demos/fetch.sh

Data: EEG Motor Movement/Imagery Dataset 1.0.0 (PhysioNet, https://doi.org/10.13026/C28G6P), Open Data Commons
Attribution License 1.0. Cite Schalk et al. 2004, BCI2000, IEEE Trans Biomed Eng 51(6):1034-1043, and PhysioNet.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tool
import mne, numpy as np
from scipy import stats

mne.set_log_level("ERROR")
AT = ["O1", "Oz", "O2"]

def alpha(path):
    raw = mne.io.read_raw_edf(path, preload=True)
    raw.rename_channels(lambda n: n.rstrip("."))
    n = int(4 * raw.info["sfreq"])
    s = raw.compute_psd(method="welch", n_fft=n, n_per_seg=n, n_overlap=n // 2, window="hamming", picks=AT)
    p, f = s.get_data() * 1e12, s.freqs
    band = lambda a, b: p[:, (f >= a) & (f < b)].sum(1) * f[1]
    return band(8, 13), 100 * band(8, 13) / band(1, 45)

rows = []
print("person   eyes open: O1 Oz O2 (µV²)    closed: O1 Oz O2 (µV²)    share at Oz open, closed (%)")
for s in range(1, 21):
    (a, x), (b, y) = (alpha(f"{sys.argv[1]}/eegmmidb/S{s:03}R{r:02}.edf") for r in (1, 2))
    rows.append((a, b))
    if len(sys.argv) > 2:
        for r, p, q in ((1, a, x), (2, b, y)):
            got, _ = tool.table(sys.argv[2], "bands", f"{sys.argv[1]}/eegmmidb/S{s:03}R{r:02}.edf", "--channels", ",".join(AT))
            tool.agree("alpha", [float(g[7]) for g in got], p, 1e-6, True)
            tool.agree("share of alpha", [float(g[12]) for g in got], q, 1e-6, True)
    print(f"S{s:03}  ", *(f"{v:8.2f}" for v in a), "  ", *(f"{v:8.2f}" for v in b), f"   {x[1]:5.1f} {y[1]:5.1f}")
d = np.log10([b / a for a, b in rows])
for k, name in enumerate(AT):
    t, p = stats.ttest_1samp(d[:, k], 0)
    print(f"{name}: closed / open = {10 ** d[:, k].mean():.2f} (geometric mean), more in {(d[:, k] > 0).sum()} of {len(d)}, t({len(d) - 1}) = {t:.4f}, p = {p:.3g} (paired, log power)")
if len(sys.argv) > 2: tool.finish()
