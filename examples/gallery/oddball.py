"""A rare letter that matters gives a P3 wave. 30 people, BrainVision.

    python oddball.py FOLDER

Data: OpenNeuro ds006018, CC0, https://doi.org/10.18112/openneuro.ds006018.v1.2.2; Isbell et al. 2025, https://doi.org/10.1038/s41597-025-05209-z
Five letters appear equally often, and one of them is the target of the block. Marker S 23 means target B, letter C.
Window (300 to 600 ms), electrode (Pz) and filters were set beforehand, after ERP CORE (Kappenman et al. 2021).
"""
import glob, sys
import numpy as np
import bleeg
from common import *

HOW = dict(reference=["LM", "RM"], low=0.1, high=30, before=0.2, after=0.8, reject=150)
KINDS = {"target": [f"Stimulus/S {k}{k}" for k in range(1, 6)], "other": [f"Stimulus/S {a}{b}" for a in range(1, 6) for b in range(1, 6) if a != b]}

def person(path):
    rec = bleeg.open(path)
    a = [rec.average(KINDS[k], "Pz", **HOW) for k in KINDS]
    return a[0].times, [x.mean[0] for x in a], [x.count for x in a]

def by_mne(path):
    import mne
    raw = mne.io.read_raw_brainvision(path, preload=True, verbose="error").set_eeg_reference(["LM", "RM"], verbose="error").pick(["Pz"])
    for low, high in ((HOW["low"], None), (None, HOW["high"])): raw.filter(low, high, method="iir", iir_params=dict(order=2, ftype="butter", output="sos"), verbose="error")
    out = []
    for texts in KINDS.values():
        events, ids = mne.events_from_annotations(raw, {t: 1 for t in texts}, verbose="error")
        ep = mne.Epochs(raw, events, 1, -HOW["before"], HOW["after"], preload=True, reject=dict(eeg=HOW["reject"] * 1e-6), verbose="error")
        out.append(ep.average().get_data()[0] * 1e6)
    return out

if __name__ == "__main__":
    paths = sorted(glob.glob(f"{sys.argv[1]}/ds006018/*/eeg/*visualoddball_eeg.vhdr"))
    got = everyone(person, paths)
    t, x = got[0][0], np.array([g[1] for g in got])
    n = np.array([g[2] for g in got])
    print(f"epochs kept per person: target {n[:, 0].min()} to {n[:, 0].max()}, other {n[:, 1].min()} to {n[:, 1].max()}")
    w = (t > .2999) & (t < .6001)
    against_zero("P3: target minus other at Pz, 300 to 600 ms", (x[:, 0] - x[:, 1])[:, w].mean(1), "µV")
    agree([(a, b) for i in (0, 10, 20) for a, b in zip(x[i].ravel()[::25], np.ravel(by_mne(paths[i]))[::25])], 0.01)
    fig, ax = figure()
    band(ax, t * 1000, x[:, 0], ORANGE, "Target letter (1 in 5)")
    band(ax, t * 1000, x[:, 1], BLUE, "Other letters")
    ax.axvline(0, color=LINE)
    ax.set(xlabel="Time after the letter, ms", ylabel="Pz, µV", title="Mean of 30 people and its 95 % confidence interval")
    ax.legend(loc="lower right")
    save(fig, "oddball")
