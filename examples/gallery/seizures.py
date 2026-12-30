"""What a seizure looks like from far away: 22 children and young adults, one seizure each, EDF.

    python seizures.py FOLDER

Data: PhysioNet CHB-MIT Scalp EEG Database 1.0.0, ODC-BY 1.0, https://doi.org/10.13026/C2K01R; Shoeb 2009 (MIT, PhD thesis); Goldberger et al. 2000.
Power from 1 to 30 Hz in windows of 4 seconds, the mean of all bipolar lines as log10, against the time from 3 to 1 minutes before the seizure.
This is a description of recordings whose seizures were marked by experts. It is no detector, and bleeg isn't for diagnosis.
"""
import glob, re, sys
import numpy as np
import bleeg
from common import *

BEFORE, AFTER = 180, 60

def onset(path):
    folder, name = path.rsplit("/", 1)
    with open(f"{folder}/{folder.split('/')[-1]}-summary.txt") as f: part = f.read().split(f"File Name: {name}")[1].split("File Name:")[0]
    at = [int(x) for x in re.findall(r"Seizure.*?Time: *(\d+)", part)]
    return next((a, b) for a, b in zip(at[::2], at[1::2]) if a >= 180 and b - a >= 20)

def course(path):
    rec = bleeg.open(path)
    start, end = onset(path)
    # Some files hold empty lines called "-" and a pulse channel; T8-P8 is there twice.
    lines = [c for c in rec.signals if c.kind == "bipolar"]
    s = rec.samples(lines, start - BEFORE, min(start + AFTER, rec.seconds))
    n, out = int(4 * s.rate), []
    for a in range(0, s.data.shape[1] - n + 1, n):
        p = bleeg.spectrum(s.data[:, a:a + n], s.rate)
        w = (p.hz >= 1) & (p.hz < 30)
        out.append(np.log10(p.power[:, w].sum(1) * p.hz[1] + 1e-3).mean())
    out = np.array(out + [np.nan] * ((BEFORE + AFTER) // 4 - len(out)))
    return out - out[:30].mean(), end - start

def by_mne(path):
    import mne
    raw = mne.io.read_raw_edf(path, verbose="error")
    want = [c.label for c in bleeg.open(path).signals if c.kind == "bipolar"]
    seen = {}
    names = []
    for w in want:   # MNE numbers the channels that are there twice
        names.append(f"{w}-{seen.get(w, 0)}" if want.count(w) > 1 else w)
        seen[w] = seen.get(w, 0) + 1
    fs, a = raw.info["sfreq"], int((onset(path)[0] - BEFORE) * raw.info["sfreq"])
    x = raw.get_data(names, a, a + int((BEFORE + AFTER) * fs)) * 1e6
    x = x.reshape(len(x), -1, int(4 * fs))
    p, f = mne.time_frequency.psd_array_welch(x, fs, n_fft=int(4 * fs), window="hamming", verbose="error")
    out = np.log10(p[..., (f >= 1) & (f < 30)].sum(-1) * f[1] + 1e-3).mean(0)
    return out - out[:30].mean()

if __name__ == "__main__":
    paths = sorted(glob.glob(f"{sys.argv[1]}/chbmit/*/*.edf"))
    got = everyone(course, paths)
    x, long = np.array([g[0] for g in got]) * 10, [g[1] for g in got]
    t = np.arange(x.shape[1]) * 4 + 2 - BEFORE
    print(f"{len(got)} people, seizures of {min(long)} to {max(long)} seconds")
    rise = x[:, (t > 0) & (t < 20)].mean(1)
    against_zero("power in the first 20 seconds of the seizure, against 3 to 1 minutes before", rise, "dB")
    against_zero("the same for the last 20 seconds before it", x[:, (t > -20) & (t < 0)].mean(1), "dB")
    agree([(a, b) for i in (0, 11) for a, b in zip(got[i][0], by_mne(paths[i]))], 1e-6)
    fig, ax = figure()
    for y in x: ax.plot(t, y, color=GREY, linewidth=.8, alpha=.55)
    ax.plot(t, np.nanmean(x, 0), color=ORANGE, linewidth=2.5)
    ax.axvline(0, color=INK, linewidth=1)
    ax.set(xlabel="Time after the marked start of the seizure, s", ylabel="Power 1 to 30 Hz, dB", title="Grey: each of 22 people. Orange: their mean", xlim=(-180, 60))
    save(fig, "seizures")
