"""Compare `bleeg connect` with MNE-Connectivity, and count how often it finds connections where there are none.

    python3 -I tests/compare_links.py build/bleeg RECORDING

The recording needs one sample rate, no pauses and a second that is an even number of samples without prime factors above 5. Needs numpy, mne and mne-connectivity.
"""
import csv
import subprocess
import sys
import tempfile
from pathlib import Path

import mne
import numpy as np
from mne_connectivity import spectral_connectivity_epochs

mne.set_log_level("ERROR")
tool, recording = sys.argv[1:]
folder = Path(tempfile.mkdtemp())


def run(cmd, file, *a):
    out = folder / "out.csv"
    subprocess.run([tool, cmd, file, out, *map(str, a)], check=True, capture_output=True)
    with open(out, encoding="utf-8", newline="") as f: return list(csv.reader(f))


rows = run("csv", recording, "--seconds", 120, "--reference", "average")
x = np.array([[float(v) for v in r] for r in rows[1:]])
rate, x = round(1 / np.diff(x[:20, 0]).mean(), 6), x[:, 1:].T
channels = [i for i in range(len(x)) if "V)" in rows[0][i + 1]][:12]
size = int(2 * rate)
pieces = x[channels, :x.shape[1] // size * size].reshape(len(channels), -1, size).transpose(1, 0, 2)
bands = [("theta", 4, 8), ("alpha", 8, 13), ("beta", 13, 30)]
how = ["--seconds", 120, "--reference", "average", "--channels", ",".join(str(i + 1) for i in channels), "--bands", ",".join(f"{n}={a}:{b}" for n, a, b in bands), "--permutations", 100]
for ours, theirs in (("wpli", "wpli2_debiased"), ("imcoh", "imcoh"), ("coh", "coh")):
    got = run("connect", recording, *how, "--measure", ours)
    names = [r[3] for r in got[1:]]
    values = np.array([float(r[5]) for r in got[1:]])
    con = spectral_connectivity_epochs(pieces, method=theirs, mode="fourier", sfreq=rate, fmin=3, fmax=31, faverage=False)
    hz, all_pairs = np.array(con.freqs), con.get_data("dense")
    want = []
    for _, a, b in bands:
        inside = (hz >= a - 1e-6) & (hz < b - 1e-6)
        for i in range(len(channels)):
            for j in range(i + 1, len(channels)):
                v = all_pairs[j, i, inside]
                want.append(np.abs(v).mean() if ours == "imcoh" else v.mean())
    off = np.abs(values - want).max()
    print(f"{ours}: {len(want)} values, off by {off:.1e} at most")
    assert off < 1e-5


def write(path, x, rate):
    """A small EDF of these lines in µV."""
    lines, n = x.shape
    names = "Fp1 Fp2 F3 F4 C3 C4 P3 P4 O1 O2 F7 F8 T7 T8 P7 P8".split()[:lines]
    field = lambda v, k: str(v).ljust(k)
    head = field(0, 8) + field("X", 80) + field("X", 80) + "01.01.2000.00.00" + field(256 * (lines + 1), 8) + field("", 44) + field(n // rate, 8) + field(1, 8) + field(lines, 4)
    head += "".join(field(a, 16) for a in names) + " " * 80 * lines + field("uV", 8) * lines
    for v in (-1000, 1000, -32768, 32767, ""): head += field(v, 80 if v == "" else 8) * lines
    head += field(rate, 8) * lines + " " * 32 * lines
    data = np.round(x * 32.7675).astype("<i2").reshape(lines, -1, rate).transpose(1, 0, 2)
    path.write_bytes(head.encode() + data.tobytes())


random = np.random.default_rng(1)
wrong = {"wpli": 0, "imcoh": 0}
RUNS = 100
for k in range(RUNS):
    # Sources with rhythms of their own that every electrode sees at once: everything goes together, but nothing with a delay.
    own = random.normal(size=(16, 128 * 120))
    t = np.arange(own.shape[1]) / 128
    for i in range(16): own[i] += 1.5 * np.sin(2 * np.pi * (9 + i / 8) * t + np.cumsum(random.normal(size=len(t))) * .2)
    write(folder / "none.edf", 20 * (random.normal(size=(16, 16)) + 1) @ own / 8, 128)
    for m in wrong: wrong[m] += min(float(r[6]) for r in run("connect", folder / "none.edf", "--measure", m, "--permutations", 200, "--seed", k + 1)[1:]) < 0.05
print(f"connections found in {wrong} of {RUNS} recordings without any; 5 are to be expected")
assert max(wrong.values()) <= 12
# And one with a delay: C4 follows F3 by 20 ms.
own = random.normal(size=(16, 128 * 300 + 3))
own[5, 3:] += .7 * own[2, :-3]
write(folder / "one.edf", 20 * own[:, 3:], 128)
found = {(r[3], r[4]) for r in run("connect", folder / "one.edf")[1:] if float(r[6]) < 0.05}
print("made: F3 with C4; found:", found)
assert found == {("F3", "C4")}
