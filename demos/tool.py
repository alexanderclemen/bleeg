"""Run bleeg's command line and compare its numbers, for the demos next to this file."""
import csv, os, re, subprocess, sys, tempfile
import numpy as np
from scipy import signal

worst = {}

def table(tool, command, path, *options):
    """Rows as lists of texts, without the header, and what the tool said."""
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "out.csv")
        r = subprocess.run([tool, command, path, out, *map(str, options)], capture_output=True, text=True)
        if r.returncode: sys.exit(f"bleeg {command} {path} {' '.join(map(str, options))}\n{r.stderr}")
        with open(out, encoding="utf-8", newline="") as f: return list(csv.reader(f))[1:], r.stderr

def average(tool, path, *options):
    """Per annotation text: epochs kept and the mean of the first channel."""
    rows, said = table(tool, "average", path, *options)
    kept = {m[0]: int(m[1]) for m in re.findall(r"^(.*): (\d+) epochs? kept", said, re.M)}
    one = len(kept) == 1
    return {k: (n, np.array([float(r[1 if one else 2]) for r in rows if one or r[0] == k])) for k, n in kept.items()}

def filtered(x, fs, low, high):
    """The filters of MNE's method "iir", with bleeg's way of going on past the ends: one second, turned about the end point.
    MNE goes on for another length, so near the ends of a recording it gives other values."""
    for edge, kind in ((low, "high"), (high, "low")): x = signal.sosfiltfilt(signal.butter(2, edge, kind, fs=fs, output="sos"), x, padlen=int(np.ceil(fs)))
    return x

def agree(what, got, want, tolerance, relative=False):
    d = np.abs(np.asarray(got) - want) / (np.abs(want) if relative else 1)
    old = worst.get(what, (0, tolerance, relative))
    worst[what] = (max(old[0], float(d.max())), tolerance, relative)

def finish():
    for what, (d, tolerance, relative) in worst.items(): print(f"{'ok ' if d <= tolerance else 'BAD'} bleeg, {what}: largest difference {d:.1e}{' of the value' if relative else ' µV'}")
    sys.exit(int(any(not d <= t for d, t, _ in worst.values())))
