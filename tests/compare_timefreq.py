"""Compare `bleeg timefreq` with MNE-Python's Morlet wavelets, on a stretch of a recording and around its events.

    python3 -I tests/compare_timefreq.py build/bleeg RECORDING.edf CHANNEL,CHANNEL EVENT

For example S001R03.edf of the EEG Motor Movement/Imagery Dataset with C3,Cz T1. The channels need one sample rate. Needs numpy and mne.
"""
import csv
import subprocess
import sys
import tempfile
from pathlib import Path

import mne
import numpy as np

mne.set_log_level("ERROR")
tool, recording, channels, event = sys.argv[1:]
folder = Path(tempfile.mkdtemp())
CYCLES = 5


def table(cmd, *a):
    out = folder / "out.csv"
    subprocess.run([tool, cmd, recording, out, "--channels", channels, *map(str, a)], check=True, capture_output=True)
    with open(out, encoding="utf-8", newline="") as f:
        return np.array([[float(x or "nan") for x in row if x != event] for row in list(csv.reader(f))[1:]])


def maps(t):
    """Times, frequencies, and lines x frequencies x times."""
    hz = np.unique(t[:, 1])
    return t[::len(hz), 0], hz, t[:, 2:].reshape(-1, len(hz), t.shape[1] - 2).transpose(2, 1, 0)


samples = table("csv")
x, rate = samples[:, 1:].T, 1 / np.diff(samples[:, 0]).mean()
rate = round(rate, 6)


def power(hz):
    # A sample more in the wavelets than MNE's five standard deviations makes no difference; the mean is taken away as bleeg does.
    return mne.time_frequency.tfr_array_morlet((x - x.mean(1, keepdims=True))[None], rate, hz, n_cycles=CYCLES, zero_mean=True, output="power")[0] / rate


def report(what, ours, theirs):
    known = np.isfinite(ours)
    off = np.abs(ours - theirs)[known]
    print(f"{what}: {known.sum()} values, {(~known).sum()} too close to an end; off by {np.median(off):.1e} dB (median), {off.max():.1e} dB at most")
    # In the gaps between two waves the power falls to almost nothing, and there a decibel is a tiny difference.
    assert np.median(off) < 0.001 and np.quantile(off, 0.999) < 0.05, what


long = min(60, x.shape[1] / rate)
at, hz, ours = maps(table("timefreq", "--seconds", long, "--every", 1 / rate))
theirs = power(hz)
report("a stretch", ours, 10 * np.log10(theirs[:, :, :ours.shape[2]]))

notes = subprocess.run([tool, "notes", recording], capture_output=True, text=True, check=True).stdout.splitlines()
events = np.array([round(float(n.split("\t")[0]) * rate) for n in notes if n.split("\t")[2] == event])
at, hz, ours = maps(table("timefreq", "--events", event, "--before", 1, "--after", 2, "--every", 1 / rate))
first, edge = round(at[0] * rate), int(np.ceil(4 * CYCLES / (2 * np.pi * hz[0]) * rate))
events = [e for e in events if e + first - edge >= 0 and e + first + len(at) + edge <= x.shape[1]]
mean = np.mean([theirs[:, :, e + first:e + first + len(at)] for e in events], 0)
report(f"{len(events)} epochs", ours, 10 * np.log10(mean / mean[:, :, at <= 0].mean(-1, keepdims=True)))
