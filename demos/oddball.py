"""A rare softer tone among louder ones gives a mismatch negativity, though nobody attends. BrainVision files, 12 people.

    python3 demos/oddball.py FOLDER [build/bleeg]

Data: OpenNeuro ds006018 v1.2.2 (https://doi.org/10.18112/openneuro.ds006018.v1.2.2), CC0. Cite Isbell et al. 2025,
Scientific Data 12(1), https://doi.org/10.1038/s41597-025-05209-z; the task is that of ERP CORE (Kappenman et al. 2021).
The authors measured that sounds come about 20 ms after their marker, so all times below are marker times minus 0.02 s.
"""
import glob
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tool
import mne, numpy as np
from scipy import stats

mne.set_log_level("ERROR")
DELAY = 0.02
out = []
print("person     standards  deviants   deviant - standard at Fz, 125 to 225 ms (µV)")
for path in sorted(glob.glob(f"{sys.argv[1]}/ds006018/*.vhdr")):
    raw = mne.io.read_raw_brainvision(path, preload=True)
    raw.set_eeg_reference(["LM", "RM"])
    fz, fs = raw.get_data(["Fz"])[0] * 1e6, raw.info["sfreq"]
    # The same filters as bleeg --low 0.1 --high 30: Butterworth, order 2, forwards and backwards, each edge by itself.
    for low, high in ((0.1, None), (None, 30)): raw.filter(low, high, picks="all", method="iir", iir_params=dict(order=2, ftype="butter", output="sos"))
    events, _ = mne.events_from_annotations(raw, {"Stimulus/S 80": 80, "Stimulus/S 70": 70})
    ep = mne.Epochs(raw, events, dict(standard=80, deviant=70), -0.2, 0.5, baseline=(-0.2, 0), picks=["Fz"], preload=True)
    # Reject on Fz alone, so that the same trials go with the same command in any program.
    ep.drop_bad(dict(eeg=100e-6))
    s, d = (ep[k].average().get_data()[0] * 1e6 for k in ("standard", "deviant"))
    if len(sys.argv) > 2:
        got = tool.average(sys.argv[2], path, "--events", "Stimulus/S 80,Stimulus/S 70", "--channels", "Fz", "--reference", "LM+RM", "--low", 0.1, "--high", 30, "--after", 0.5, "--reject", 100)
        for k, m, what in ((80, s, "standard"), (70, d, "deviant")):
            n, x = got[f"Stimulus/S {k}"]
            tool.agree("epochs kept", n, len(ep[what]), 0, True)
            tool.agree("averages, against MNE", x, m, 0.05)
            v = tool.filtered(fz, fs, 0.1, 30)
            at = ep[what].events[:, 0] - raw.first_samp
            v = np.mean([v[i - 100:i + 251] - v[i - 100:i + 1].mean() for i in at], 0)
            tool.agree("averages, ends of the recording treated alike", x, v, 1e-5)
    t = ep.times - DELAY
    w = (t > 0.1249) & (t < 0.2251)
    out.append((d - s)[w].mean())
    print(f"{path.split('/')[-1][:7]:<10} {len(ep['standard']):8} {len(ep['deviant']):9} {out[-1]:14.3f}")
x = np.array(out)
t, p = stats.ttest_1samp(x, 0)
print(f"mismatch negativity: {x.mean():.3f} µV, negative in {(x < 0).sum()} of {len(x)}, t({len(x) - 1}) = {t:.3f}, p = {p:.2g}")
if len(sys.argv) > 2: tool.finish()
