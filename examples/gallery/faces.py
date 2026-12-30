"""Faces give a larger N170 than scrambled faces. 18 people, BDF, events from a table.

    python faces.py FOLDER

Data: OpenNeuro ds003645, CC0, https://doi.org/10.18112/openneuro.ds003645.v2.1.0; Wakeman and Henson 2015, https://doi.org/10.1038/sdata.2015.1
The first of six runs. EEG065 lies at the lower right of the back of the head, where the N170 is known to be large in these data.
Window (150 to 190 ms) set beforehand. EEG061 to 064 are eyes and heart, so the reference names the other 70.
"""
import glob, sys
import numpy as np
import bleeg
from common import *

HEAD = [f"EEG{i:03}" for i in range(1, 75) if not 61 <= i <= 64]

def notes(path):
    out = []
    for r in rows(path.replace("_eeg.bdf", "_events.tsv")):
        if r["event_type"].startswith("show_face"): out.append(bleeg.Note(float(r["onset"]), 0, "scrambled" if r["face_type"].startswith("scrambled") else "face"))
    return out

def person(path):
    rec = bleeg.open(path)
    a = [rec.average(k, "EEG065", notes=notes(path), reference=HEAD, low=0.1, high=30, before=0.2, after=0.6, reject=150) for k in ("face", "scrambled")]
    return a[0].times, [x.mean[0] for x in a], [x.count for x in a]

def by_mne(path):
    import mne
    raw = mne.io.read_raw_bdf(path, preload=True, verbose="error").set_eeg_reference(HEAD, verbose="error").pick(["EEG065"])
    for low, high in ((0.1, None), (None, 30)): raw.filter(low, high, picks="all", method="iir", iir_params=dict(order=2, ftype="butter", output="sos"), verbose="error")
    n = notes(path)
    events = np.array([[round(x.at * raw.info["sfreq"]), 0, 1 if x.text == "face" else 2] for x in n])
    ep = [mne.Epochs(raw, events, k, -0.2, 0.6, picks="all", preload=True, reject=dict(eeg=150e-6), verbose="error") for k in (1, 2)]
    return [e.average(picks="all").get_data()[0] * 1e6 for e in ep]

if __name__ == "__main__":
    paths = sorted(glob.glob(f"{sys.argv[1]}/ds003645/*/eeg/*.bdf"))
    got = everyone(person, paths)
    t, x, n = got[0][0], np.array([g[1] for g in got]), np.array([g[2] for g in got])
    print(f"{len(got)} people; epochs kept per person: faces {n[:, 0].min()} to {n[:, 0].max()}, scrambled {n[:, 1].min()} to {n[:, 1].max()}")
    w = (t > .1499) & (t < .1901)
    against_zero("N170: faces minus scrambled at EEG065, 150 to 190 ms", (x[:, 0] - x[:, 1])[:, w].mean(1), "µV")
    agree([(a, b) for i in (0, 9) for a, b in zip(x[i].ravel()[::25], np.ravel(by_mne(paths[i]))[::25])], 0.01)
    fig, ax = figure()
    band(ax, t * 1000, x[:, 0], ORANGE, "Faces")
    band(ax, t * 1000, x[:, 1], BLUE, "Scrambled faces")
    ax.axvline(0, color=LINE)
    ax.set(xlabel="Time after the picture, ms", ylabel="EEG065, µV", title="Mean of 18 people and its 95 % confidence interval")
    ax.legend(loc="upper right")
    save(fig, "faces")
