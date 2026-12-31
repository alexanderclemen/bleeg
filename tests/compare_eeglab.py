"""Compare how bleeg and MNE-Python read EEGLAB recordings: channels, samples, events and breaks.

    python3 tests/compare_eeglab.py build/bleeg RECORDING.set ...

Needs numpy, mne and pymatreader (with h5py for files of MATLAB 7.3).
"""
import csv
import re
import subprocess
import sys
import tempfile
import warnings

import mne
import numpy as np

warnings.simplefilter("ignore")
mne.set_log_level("ERROR")
tool, bad = sys.argv[1], 0
table = tempfile.mkdtemp() + "/out.csv"


def run(*a):
    r = subprocess.run([tool, *map(str, a)], capture_output=True, text=True)
    return r.stdout, r.stderr


for path in sys.argv[2:]:
    said = []
    info, wrong = run("info", path)
    try:
        try:
            raw = mne.io.read_raw_eeglab(path)
            data, rate, names = raw.get_data, raw.info["sfreq"], raw.ch_names
            n, get = raw.n_times, lambda a, b: raw.get_data(start=a, stop=b)
            notes = [(a["onset"], a["duration"], a["description"]) for a in raw.annotations]
        except TypeError:
            epochs = mne.io.read_epochs_eeglab(path)
            x = np.concatenate(list(epochs.get_data()), 1)
            rate, names, n, get, notes = epochs.info["sfreq"], epochs.ch_names, x.shape[1], lambda a, b: x[:, a:b], None
    except Exception as e:
        print(f"MNE can't read {path}: {type(e).__name__} {str(e)[:90]}\n   bleeg: {info.splitlines()[0] if info else wrong.strip()}")
        continue
    lines = [l.split("\t") for l in info.splitlines() if l[:1].isdigit() and l.count("\t") == 5]
    if not lines:
        print(f"BAD {path}: {wrong.strip()}")
        bad += 1
        continue
    names = [f"Ch{int(c[4:]) + 1}" if re.fullmatch(r"EEG \d{3}", c) else c.strip() for c in names]
    if [l[1] for l in lines] != names:
        said.append(f"names {[l[1] for l in lines][:5]} {names[:5]}")
    most, wide = 0, min(int(rate), n)
    every = ",".join(str(i + 1) for i in range(len(names)))
    for a in {0, n // 2 // wide * wide, n - wide}:
        run("csv", path, table, "--from", (a + 0.01) / rate, "--seconds", (wide - 1) / rate, "--channels", every)
        with open(table, encoding="utf-8", newline="") as f:
            ours = np.array([[float(v) for v in r] for r in list(csv.reader(f))[1:]])
        first = round(ours[0, 0] * rate)
        theirs = get(first, first + len(ours)).T * 1e6
        # MNE takes any channel for volts.
        most = max(most, np.nanmax(np.abs(ours[:, 1:] - theirs) / (1e-9 + np.nanmax(np.abs(theirs)))))
    if most > 1e-6:
        said.append(f"samples off by {most}")
    if notes is not None:
        ours = sorted((float(a), float(b), c) for a, b, c in (l.split("\t") for l in run("notes", path)[0].splitlines()))
        # MNE leaves out events before the start or after the end.
        ours = [o for o in ours if o[0] < n / rate and not (o[0] == 0 and o[2].lower() == "boundary")]
        notes = [t for t in notes if not (t[0] == 0 and t[2].lower() == "boundary")]
        # MNE makes 2.0 of the number 2 in files of MATLAB 7.3.
        plain = lambda c: re.sub(r"[\x00-\x1f]", " ", re.sub(r"^(-?\d+)\.0$", r"\1", c)).strip()
        theirs = sorted((a, b, plain(c)) for a, b, c in notes)
        # Breaks: MNE gives them the length of what is missing, and an event of one sample a length.
        far = [(a, b) for a, b in zip(ours, theirs) if abs(a[0] - b[0]) > 1e-3 or a[2].lower() != "boundary" and abs(a[1] - b[1]) > 1.01 / rate]
        if len(ours) != len(theirs) or far or sorted(o[2] for o in ours) != sorted(t[2] for t in theirs):
            said.append(f"events {len(ours)} {len(theirs)} {far[:2]} {ours[:3]} {theirs[:3]}")
    bad += bool(said)
    kinds = sorted({l[2] for l in lines})
    print(f"{'BAD' if said else 'ok '} {path.split('/')[-1]}: {info.splitlines()[0]}, {len(names)} channels ({', '.join(kinds)}), {len(notes) if notes is not None else 'epochs, no'} events; {'; '.join(said)}")
sys.exit(bad > 0)
