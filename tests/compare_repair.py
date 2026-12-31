"""Compare `bleeg repair` with MNE-Python, and see whether it finds faults that are planted in real recordings.

    python3 -I tests/compare_repair.py build/bleeg RECORDING.edf ...

Each has to be an EDF recording with 20 or more electrodes named after the 10-20 or 10-10 system.
Needs numpy and mne.
"""
import csv
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import mne
import numpy as np

mne.set_log_level("ERROR")
PLACES = Path(__file__).parent.parent / "core/src/places.blood"
FAULTS = {"flat": True, "loud": True, "noisy": True, "alone": True, "alone for 70 %": True, "alone for 25 %": False}


def places():
    found = re.findall(r'\("(\w+)", (-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)', PLACES.read_text())
    return {n.lower(): np.array([float(x), float(y), float(z)]) for n, x, y, z in found}


class Edf:
    """The samples of an EDF file as its own whole numbers, records x samples."""

    def __init__(self, path):
        self.bytes = bytearray(Path(path).read_bytes())
        head = lambda at, n: self.bytes[at:at + n].decode("latin-1").strip()
        self.start, records, self.ns = int(head(184, 8)), int(head(236, 8)), int(head(252, 4))
        column = lambda before, n: [head(256 + before * self.ns + n * i, n) for i in range(self.ns)]
        self.names = column(0, 16)
        low, high, first, last = (np.array(column(b, 8), float) for b in (104, 112, 120, 128))
        self.gain, self.first, self.last = (high - low) / (last - first), first, last
        self.offset = low - first * self.gain
        self.count = np.array(column(216, 8), int)
        self.rate = self.count / float(head(244, 8))
        self.at = np.concatenate([[0], np.cumsum(self.count)])
        self.raw = np.frombuffer(self.bytes, "<i2", offset=self.start, count=records * self.at[-1]).reshape(records, -1)

    def get(self, c):
        return self.raw[:, self.at[c]:self.at[c + 1]].ravel() * self.gain[c] + self.offset[c]

    def put(self, c, x):
        steps = np.clip(np.round((x - self.offset[c]) / self.gain[c]), self.first[c], self.last[c])
        self.raw[:, self.at[c]:self.at[c + 1]] = steps.reshape(len(self.raw), -1)


def run(bleeg, *a):
    done = subprocess.run([bleeg, "repair", *map(str, a)], capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
    return done.stderr


def pink(rng, n):
    f = np.fft.rfft(rng.standard_normal(n))
    f[1:] /= np.sqrt(np.arange(1, len(f)))
    f[0] = 0
    x = np.fft.irfft(f, n)
    return x / x.std()


def check(bleeg, path, seed, folder):
    known = places()
    old = Edf(path)
    head = [c for c in range(old.ns) if old.names[c].lower() in known]
    rng = np.random.default_rng(seed)
    a, b, table = (folder / f"{seed}{s}" for s in ("-a.edf", "-b.edf", ".csv"))

    # The same three electrodes made up by both.
    bad = [int(c) for c in rng.choice(head, 3, replace=False)]
    run(bleeg, path, a, "--bad", ",".join(old.names[c] for c in bad))
    new = Edf(a)
    info = mne.create_info([old.names[c] for c in head], old.rate[head[0]], "eeg")
    raw = mne.io.RawArray(np.array([old.get(c) for c in head]) * 1e-6, info)
    raw.set_montage(mne.channels.make_dig_montage({old.names[c]: known[old.names[c].lower()] for c in head}, coord_frame="head"))
    raw.info["bads"] = [old.names[c] for c in bad]
    raw.interpolate_bads(origin=(0, 0, 0))
    # What a file can't hold stays at the edge of its range.
    ends = lambda c: (old.first[c] * old.gain[c] + old.offset[c], old.last[c] * old.gain[c] + old.offset[c])
    off = max(np.abs(np.clip(raw.get_data(picks=[old.names[c]])[0] * 1e6, *ends(c)) - new.get(c)).max() / old.gain[c] for c in bad)
    r = np.mean([np.corrcoef(old.get(c), new.get(c))[0, 1] for c in bad])
    same = old.raw.copy()
    for c in bad:
        same[:, old.at[c]:old.at[c + 1]] = new.raw[:, old.at[c]:old.at[c + 1]]
    whole = np.array_equal(same, new.raw) and old.bytes[:old.start] == new.bytes[:new.start]

    # Faults, each in an electrode that looks good without them.
    verdicts = lambda: {q["channel"]: q["verdict"] for q in csv.DictReader(open(table, encoding="utf-8"))}
    run(bleeg, path, table)
    before = verdicts()
    good = [c for c in head if before[old.names[c]] == "good"]
    planted = Edf(path)
    who = rng.choice(good, len(FAULTS), replace=False)
    for c, fault in zip(who, FAULTS):
        x = old.get(c)
        middle = x.mean()
        noise = middle + 15 * pink(rng, len(x))
        if fault == "flat":
            y = np.full(len(x), middle)
        elif fault == "loud":
            y = middle + 8 * (x - middle)
        elif fault == "noisy":
            y = x + 40 * rng.standard_normal(len(x))
        else:
            share = 1.0 if fault == "alone" else float(fault.split()[2]) / 100
            y = np.where(np.arange(len(x)) < share * len(x), noise, x)
        planted.put(c, y)
    b.write_bytes(planted.bytes)
    run(bleeg, b, table)
    after = verdicts()
    said = {fault: after[old.names[c]] for c, fault in zip(who, FAULTS)}
    spared = [n for n in before if n not in {old.names[c] for c in who}]
    return off, r, whole, said, [n for n in spared if before[n] != "good"], [n for n in spared if after[n] != before[n]], len(before)


def main():
    bleeg, *paths = sys.argv[1:]
    with tempfile.TemporaryDirectory() as t, ThreadPoolExecutor(4) as pool:
        rows = list(pool.map(lambda p: check(bleeg, p[1], p[0], Path(t)), enumerate(paths)))
    ok = True
    for path, (off, r, whole, said, before, changed, n) in zip(paths, rows):
        print(f"{Path(path).name}: furthest from MNE {off:.3f} steps of the file, r with the real electrode {r:.3f}, all else untouched: {whole}")
        print(f"   planted: {said}; bad before: {before} of {n}; others that changed: {changed}")
        ok &= off <= 0.51 and whole
    for fault, wanted in FAULTS.items():
        print(f"{fault}: {'found' if wanted else 'left alone'} in {sum((q[3][fault] != 'good') == wanted for q in rows)} of {len(rows)}")
    print("ok" if ok else "FAILED")
    sys.exit(not ok)


main()
