"""Seeing, measured inside the skull. 9 people with epilepsy, BrainVision, electrodes on and in the brain.

    python looking.py FOLDER

Data: OpenNeuro ds004194 (Visual ECoG dataset), CC0, https://doi.org/10.18112/openneuro.ds004194.v3.0.0
Groen et al. (2022), The Journal of Neuroscience 42(40):7562-7580, https://doi.org/10.1523/JNEUROSCI.1812-21.2022
Patterns are shown for half a second, 36 in each run. The electrodes were placed for medical reasons, so few of them see anything: the first
run picks, for each person, the five contacts whose high gamma power (70 to 150 Hz) rises most reliably from 0.1 to 0.5 s after a picture
appears, and the second run measures them. Reference is the average of all contacts but those that the dataset marks as bad.
"""
import glob, sys
import numpy as np
import bleeg
from common import *

HIGH_GAMMA, BEFORE, AFTER, PICKED = (70, 150), .3, .9, 5

def events(path): return [bleeg.Note(float(r["onset"]), float(r["duration"]), "picture") for r in rows(path.replace("_ieeg.vhdr", "_events.tsv"))]

def lines(path, rec):
    """The contacts to use and those to leave out, by the dataset's own list, which has the order of the recording."""
    listed = rows(path.replace("_ieeg.vhdr", "_channels.tsv"))
    assert len(listed) == len(rec.channels)
    good = [r["type"] in ("ECOG", "SEEG") and r["status"] == "good" for r in listed]
    inside = [c.index for c in rec.channels if c.kind == "contact"]
    return [i for i in inside if good[i]], [i for i in inside if not good[i]]

def response(path):
    rec = bleeg.open(path)
    good, bad = lines(path, rec)
    cut = rec.epochs("picture", good, before=BEFORE, after=AFTER, notes=events(path), reference="average", bad=bad, power=HIGH_GAMMA)
    return [rec.channels[i].name for i in good], cut.times, cut.data

def person(paths):
    names, t, first = response(paths[0])
    again, _, second = response(paths[1])
    w = (t >= .1) & (t <= .5)
    rise = first[:, :, w].mean(2)
    score = dict(zip(names, rise.mean(0) / (rise.std(0, ddof=1) / len(rise) ** .5)))
    best = sorted(set(names) & set(again), key=score.get)[-PICKED:]
    seen = second[:, [again.index(n) for n in best]].mean((0, 1))
    rest = second[:, [again.index(n) for n in again if n not in best]].mean((0, 1))
    return t, seen, rest, best, len(again)

def by_mne(path):
    """The first ten contacts: the same power, step by step, with MNE and SciPy."""
    import mne
    from scipy import signal
    raw = mne.io.read_raw_brainvision(path, preload=True, verbose="error")
    good, _ = lines(path, bleeg.open(path))
    x, fs, power = raw.get_data(good) * 1e6, raw.info["sfreq"], 0
    x = (x - x.mean(0))[:10]
    t, sos = np.arange(x.shape[1]) / fs, signal.butter(4, 5, fs=fs, output="sos")
    for middle in range(75, 150, 10):
        z = (x - x.mean(1, keepdims=True)) * np.exp(2j * np.pi * middle * t)
        power = power + 10 * np.log10(2 * np.abs(signal.sosfiltfilt(sos, z.real) + 1j * signal.sosfiltfilt(sos, z.imag)) ** 2) / 8
    at = [[round(n.at * fs), 0, 1] for n in events(path)]
    made = mne.EpochsArray(np.stack([power[:, i - round(BEFORE * fs):i + round(AFTER * fs) + 1] for i, _, _ in at]), mne.create_info(10, fs, "seeg"), np.array(at), -round(BEFORE * fs) / fs, verbose="error")
    return made.apply_baseline((None, 0), verbose="error").average().data

if __name__ == "__main__":
    runs = sorted(glob.glob(f"{sys.argv[1]}/ds004194/*/*/ieeg/*_run-0[12]_ieeg.vhdr"))
    got = everyone(person, list(zip(runs[::2], runs[1::2])))
    t = np.linspace(-BEFORE, AFTER - .01, 240)
    seen, rest = (np.array([np.interp(t, g[0], g[k]) for g in got]) for k in (1, 2))
    w = (t >= .1) & (t <= .5)
    print(f"{len(got)} people, {sum(g[4] for g in got)} contacts")
    for g, a in zip(got, seen): print(f"  {', '.join(g[3])}: {a[w].mean():.1f} dB")
    against_zero("the five picked contacts, in the other run", seen[:, w].mean(1), "dB")
    against_zero("all other contacts", rest[:, w].mean(1), "dB")
    against_zero("the difference", (seen - rest)[:, w].mean(1), "dB")
    agree(list(zip(response(runs[0])[2].mean(0)[:10].ravel(), by_mne(runs[0]).ravel())), 1e-3)
    fig, ax = figure()
    band(ax, t, rest, GREY, "all other contacts")
    band(ax, t, seen, RED, "five contacts picked in another run")
    moment(ax)
    ax.axvspan(0, .5, ymax=.03, color=BONE, linewidth=0)
    ax.set(xlabel="Seconds from the picture, which stays for half a second", ylabel="High gamma power, dB", xlim=(t[0], t[-1]))
    ax.legend(loc="upper right")
    save(fig, "looking")
