"""Reading from the EEG which light someone looks at. 11 people, BrainVision, a lamp that flickers at 10, 12 or 15 Hz.

    python flicker.py FOLDER

Data: OpenNeuro ds008081 (REAL-ErgoSSVEP), CC0, https://doi.org/10.18112/openneuro.ds008081.v1.0.2. The first 15 minutes of each recording.
A flicker drives the back of the head at its own frequency and twice that. The guess is the light whose two frequencies stand out most
from their neighbours, at O1, Oz and O2, in the last 4 of the 5 seconds. Nothing is learned or tuned: the rule is the same for everyone.
"""
import glob, sys
import numpy as np
import bleeg
from common import *

SITES, LIGHTS = ["O1", "Oz", "O2"], (10, 12, 15)

def ratio(hz, power, f):
    """Power at f and 2 f, each over the mean of the four values around it (0.5 and 0.75 Hz away), as log10."""
    k = [int(np.argmin(np.abs(hz - f * h))) for h in (1, 2)]
    return sum(np.log10(power[i] / power[[i - 3, i - 2, i + 2, i + 3]].mean()) for i in k)

def trials(path): return [(float(r["onset"]), int(r["frequency"])) for r in rows(path.replace("_eeg.vhdr", "_events.tsv")) if r["trial_type"].startswith("stim")]

def spectra(path):
    rec = bleeg.open(path)
    out = []
    for at, light in trials(path):
        if at + 5 > rec.seconds: break
        s = rec.spectrum(SITES, at + 1, at + 5, reference="average")
        out.append((light, s.hz, s.power.mean(0)))
    return out

def by_mne(path):
    import mne
    raw = mne.io.read_raw_brainvision(path, preload=True, verbose="error").drop_channels(["A1", "A2"]).set_eeg_reference("average", verbose="error")
    out, fs = [], raw.info["sfreq"]
    for at, light in trials(path):
        if at + 5 > raw.n_times / fs: break
        a = round((at + 1) * fs)
        p, f = mne.time_frequency.psd_array_welch(raw.get_data(SITES, a, a + int(4 * fs)) * 1e6, fs, n_fft=int(4 * fs), window="hamming", verbose="error")
        out.append((light, f, p.mean(0)))
    return out

if __name__ == "__main__":
    paths = sorted(glob.glob(f"{sys.argv[1]}/ds008081/*/eeg/*.vhdr"))
    got = everyone(spectra, paths)
    # The recording of sub-06 ends before the first light.
    got = [g for g in got if g]
    right = np.array([np.mean([max(LIGHTS, key=lambda f: ratio(hz, p, f)) == light for light, hz, p in g]) for g in got])
    n = sum(map(len, got))
    print(f"{len(got)} people, {n} trials of 4 seconds; right guesses: {100 * right.mean():.0f} % (chance is 33 %), from {100 * right.min():.0f} to {100 * right.max():.0f} % per person")
    against_zero("above chance", 100 * (right - 1 / 3), "percentage points")
    m = by_mne(paths[0])
    agree([(ratio(a[1], a[2], f), ratio(b[1], b[2], f)) for a, b in zip(got[0], m) for f in LIGHTS], 1e-6)
    fig, axes = figure(columns=3, sharey=True, high=3)
    for ax, light, color in zip(axes, LIGHTS, (BLUE, ORANGE, AQUA)):
        mean = np.mean([np.mean([np.log10(p) for l, hz, p in g if l == light], 0) for g in got], 0)
        w = (hz := got[0][0][1]) <= 35
        ax.plot(hz[w], mean[w] * 10, color=color, linewidth=1.5)
        ax.set(title=f"Light at {light} Hz", xlabel="Hz", xticks=[0, light, 2 * light])
    axes[0].set_ylabel("Power, dB (µV²/Hz)")
    save(fig, "flicker")
