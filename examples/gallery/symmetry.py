"""Symmetry shows at the back of the head: the sustained posterior negativity. 24 people, BDF with BioSemi triggers.

    python symmetry.py FOLDER

Data: OpenNeuro ds004347, CC0, https://doi.org/10.18112/openneuro.ds004347.v1.0.0; Makin et al. 2012, https://doi.org/10.1016/j.neuropsychologia.2012.10.003
Trigger 1 is a pattern with symmetry, 3 a random one. Window (300 to 1000 ms) and electrodes (PO7, PO8) were set beforehand.
"""
import glob, sys
import numpy as np
import bleeg
from common import *

HOW = dict(reference="average", low=0.1, high=25, before=0.2, after=1.0, reject=150)

def person(path):
    rec = bleeg.open(path)
    marks = triggers(rec)
    head = [c for c in rec.signals if c.kind == "scalp"]
    # Rejection looks at every channel that is asked for: here all 64 electrodes, whose noise would cost most epochs. So first the two.
    two = [rec.average(k, ["PO7", "PO8"], notes=marks, **HOW) for k in "13"]
    wide = [rec.average(k, head, notes=marks, **{**HOW, "reject": 0}) for k in "13"]
    return two[0].times, [a.mean.mean(0) for a in two], [a.count for a in two], [c.name for c in head], wide[0].mean - wide[1].mean, [(n.at, n.text) for n in marks]

def by_mne(path):
    import mne
    raw = mne.io.read_raw_bdf(path, preload=True, verbose="error")
    events = mne.find_events(raw, "Status", mask=0xFFFF, mask_type="and", shortest_event=1, consecutive=True, verbose="error")
    raw.drop_channels([c for c in raw.ch_names if c.startswith("EXG") or c == "Status"]).set_eeg_reference("average", verbose="error").pick(["PO7", "PO8"])
    for low, high in ((HOW["low"], None), (None, HOW["high"])): raw.filter(low, high, method="iir", iir_params=dict(order=2, ftype="butter", output="sos"), verbose="error")
    ep = [mne.Epochs(raw, events, k, -HOW["before"], HOW["after"], preload=True, reject=dict(eeg=HOW["reject"] * 1e-6), verbose="error") for k in (1, 3)]
    return [e.average().get_data().mean(0) * 1e6 for e in ep]

if __name__ == "__main__":
    paths = sorted(glob.glob(f"{sys.argv[1]}/ds004347/*/eeg/*.bdf"))
    got = everyone(person, paths)
    t, x, n, names = got[0][0], np.array([g[1] for g in got]), np.array([g[2] for g in got]), got[0][3]
    print(f"{len(got)} people; epochs kept per person: symmetric {n[:, 0].min()} to {n[:, 0].max()}, random {n[:, 1].min()} to {n[:, 1].max()}")
    w = (t > .2999) & (t < 1.0001)
    against_zero("symmetric minus random at PO7 and PO8, 300 to 1000 ms", (x[:, 0] - x[:, 1])[:, w].mean(1), "µV")
    wide = np.array([g[4] for g in got])
    # Every fourth sample is plenty after a 25 Hz filter.
    test = bleeg.cluster_test(wide[:, :, ::4], neighbours=bleeg.neighbours(names), permutations=1000)
    for c in test.clusters[:3]: print(f"cluster from {t[::4][c.start] * 1000:.0f} to {t[::4][c.stop - 1] * 1000:.0f} ms, {'above' if c.mass > 0 else 'below'} 0, p = {c.p:.2g}, {len(c.lines)} electrodes")
    agree([(a, b) for i in (0, 12) for a, b in zip(x[i].ravel()[::25], np.ravel(by_mne(paths[i]))[::25])], 0.01)
    fig, ax = figure()
    band(ax, t * 1000, x[:, 0], ORANGE, "Symmetric pattern")
    band(ax, t * 1000, x[:, 1], BLUE, "Random pattern")
    ax.axvline(0, color=LINE)
    ax.set(xlabel="Time after the pattern, ms", ylabel="PO7 and PO8, µV", title="Mean of 24 people and its 95 % confidence interval")
    ax.legend(loc="upper right")
    save(fig, "symmetry")
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "figures", "symmetry.svg"), "w", encoding="utf-8") as f:
        # The median, because a single noisy electrode of one person would shape a mean.
        f.write(bleeg.topography(np.median(wide[:, :, w].mean(2), 0), names, title="Symmetric minus random, median of 24 people", unit="µV"))
