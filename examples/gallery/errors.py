"""The brain notices a mistake at once: the error-related negativity. 27 people, BrainVision.

    python errors.py FOLDER

Data: OpenNeuro ds006018 as in oddball.py, flanker task: press left or right for the arrow in the middle.
Marker S212 is the right hand, compatible arrows, target to the right: a correct press. Three of the first 30 people are left out:
fewer than 65 % of their presses count as correct (sub-001 seems to have used the buttons the other way round).
Window (0 to 100 ms after the press) and baseline (400 to 200 ms before it) are those of ERP CORE. There is no FCz here, so FC1 and FC2 are used.
"""
import glob, sys
import numpy as np
import bleeg
from common import *

KINDS = {"wrong": [f"Stimulus/S{k}" for k in (112, 122, 211, 221)], "right": [f"Stimulus/S{k}" for k in (111, 121, 212, 222)]}

def person(path):
    rec = bleeg.open(path)
    there = [n.text for n in rec.notes()]
    n = [sum(x in KINDS[k] for x in there) for k in KINDS]
    if n[1] < .65 * sum(n): return None
    a = [rec.average([x for x in KINDS[k] if x in there], ["FC1", "FC2"], reference=["LM", "RM"], low=0.1, high=30, before=0.6, after=0.4, baseline=(-0.4, -0.2), reject=150) for k in KINDS]
    return a[0].times, [x.mean.mean(0) for x in a], [x.count for x in a]

def by_mne(path):
    import mne
    raw = mne.io.read_raw_brainvision(path, preload=True, verbose="error").set_eeg_reference(["LM", "RM"], verbose="error").pick(["FC1", "FC2"])
    for low, high in ((0.1, None), (None, 30)): raw.filter(low, high, method="iir", iir_params=dict(order=2, ftype="butter", output="sos"), verbose="error")
    out = []
    for texts in KINDS.values():
        events, ids = mne.events_from_annotations(raw, {t: 1 for t in texts if t in raw.annotations.description}, verbose="error")
        ep = mne.Epochs(raw, events, 1, -0.6, 0.4, baseline=(-0.4, -0.2), preload=True, reject=dict(eeg=150e-6), verbose="error")
        out.append(ep.average().get_data().mean(0) * 1e6)
    return out

if __name__ == "__main__":
    paths = sorted(glob.glob(f"{sys.argv[1]}/ds006018/*/eeg/*flanker_eeg.vhdr"))
    all_ = everyone(person, paths)
    paths, got = [p for p, g in zip(paths, all_) if g], [g for g in all_ if g]
    t, x, n = got[0][0], np.array([g[1] for g in got]), np.array([g[2] for g in got])
    print(f"{len(got)} people; epochs kept per person: wrong {n[:, 0].min()} to {n[:, 0].max()}, right {n[:, 1].min()} to {n[:, 1].max()}")
    w = (t > -.0001) & (t < .1001)
    against_zero("ERN: wrong minus right at FC1 and FC2, 0 to 100 ms", (x[:, 0] - x[:, 1])[:, w].mean(1), "µV")
    agree([(a, b) for i in (0, 10, 20) for a, b in zip(x[i].ravel()[::25], np.ravel(by_mne(paths[i]))[::25])], 0.01)
    fig, ax = figure()
    band(ax, t * 1000, x[:, 0], ORANGE, "Wrong press")
    band(ax, t * 1000, x[:, 1], BLUE, "Right press")
    ax.axvline(0, color=LINE)
    ax.set(xlabel="Time after the press, ms", ylabel="FC1 and FC2, µV", title=f"Mean of {len(got)} people and its 95 % confidence interval", xlim=(-400, 400))
    ax.legend(loc="upper left")
    save(fig, "errors")
