"""Check interrupted recordings (EDF+D, BDF+D) against MNE, edfio and SciPy.

    pip install mne edfio scipy
    python3 tests/compare_pauses.py build/bleeg [FILE...]

Makes interrupted recordings with edfio, cuts out records, and looks at samples, annotations, filters and spectra. Every
annotation is put where the signal has a spike, so that its right place in the samples is known without any other tool.
A FILE is a real EDF+D recording: its samples have to be those of MNE, and its pauses those that its records tell.

What the others do with a pause (MNE 1.13, edfio 0.4): both put the samples back to back, as bleeg does, but leave the
annotations in true time. So in MNE an annotation after a pause sits too late in the signal by the length of the pause,
and those that then fall behind the end are dropped with a warning. MNE also filters across pauses unless one marks them
("EDGE boundary"). The script shows how far MNE is off, and compares filters and spectra run by run.
"""
import os, subprocess, sys, tempfile, warnings
import edfio, mne, numpy as np
from scipy import signal

tool, files = sys.argv[1], sys.argv[2:]
mne.set_log_level("ERROR")
bad = 0

def check(what, ok, more=""):
    global bad
    bad += not ok
    print(f"{'ok ' if ok else 'BAD'} {what}{': ' + more if more else ''}")

def run(*args):
    p = subprocess.run([tool, *map(str, args)], capture_output=True, text=True)
    if p.returncode: raise SystemExit(p.stderr)
    return p.stdout

def table(path, *options):
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "out.csv")
        run("csv", path, out, *options)
        return np.atleast_2d(np.loadtxt(out, delimiter=",", skiprows=1, encoding="utf-8"))[:, 1:].T

def layout(b):
    """Where the annotations of each record stand in the file."""
    text = lambda a, n: b[a:a + n].decode("latin1").strip(" \0")
    ns, wide = int(text(252, 4)), 3 if b[0] == 255 else 2
    labels = [text(256 + 16 * i, 16) for i in range(ns)]
    counts = [wide * int(text(256 + 216 * ns + 8 * i, 8)) for i in range(ns)]
    header, size = 256 * (ns + 1), sum(counts)
    k = next(i for i, l in enumerate(labels) if l.endswith(" Annotations"))
    return header, size, sum(counts[:k]), counts[k], (len(b) - header) // size, float(text(244, 8))

def starts_of(b):
    header, size, at, long, n, span = layout(b)
    starts = [float(b[header + k * size + at:][:long].lstrip(b"\0").split(b"\x14")[0].decode().removeprefix("+")) for k in range(n)]
    return np.array(starts), span

def make(path, kind, fs, span, starts, marks, seed=1):
    """Noise with a spike at every mark: (true time in seconds, or None inside a pause)."""
    rng, n, per = np.random.default_rng(seed), len(starts), round(fs * span)
    x = np.cumsum(rng.normal(0, 3, (3, n * per)), 1) * .3 + rng.normal(0, 8, (3, n * per))
    x -= x.mean(1, keepdims=True)
    for t, lasts, text in marks:
        k = max(i for i, s in enumerate(starts) if s <= t + 1e-9)
        i = round((t - starts[k]) * fs)
        if i < per: x[0, k * per + i] = 3000
    x = np.clip(x, -3200, 3200)
    One, File = (edfio.BdfSignal, edfio.Bdf) if kind == "BDF" else (edfio.EdfSignal, edfio.Edf)
    names = ["EEG Fz-Ref", "EEG Cz-Ref", "ECG"]
    f = File([One(v, fs, label=l, physical_dimension="uV", physical_range=(-3276.8, 3276.7)) for v, l in zip(x, names)], data_record_duration=span,
             annotations=[edfio.EdfAnnotation(0, None, "room for the times of the records" * 6)])
    b = bytearray(f.to_bytes())
    header, size, at, long, count, _ = layout(b)
    assert count == n
    b[192:236] = f"{kind}+D".ljust(44).encode()
    for k in range(n):
        tal = f"+{starts[k]:.6f}".rstrip("0").rstrip(".").encode() + b"\x14\x14\0"
        for t, lasts, text in marks:
            # Any record may hold any annotation; most writers use the one at that time.
            if k == max(i for i, s in enumerate(starts) if s <= t + 1e-9): tal += f"+{t:g}".encode() + (f"\x15{lasts:g}".encode() if lasts else b"") + f"\x14{text}\x14\0".encode()
        assert len(tal) <= long
        b[header + k * size + at: header + k * size + at + long] = tal.ljust(long, b"\0")
    with open(path, "wb") as f: f.write(b)

def runs_of(starts, span, fs):
    """[start, end) in samples, from the starts of the records alone."""
    per, cut = round(span * fs), [0, *(k for k in range(1, len(starts)) if starts[k] - starts[k - 1] - span > .0011), len(starts)]
    return [(a * per, b * per) for a, b in zip(cut, cut[1:])]

def filtered(x, fs, low, high, notch):
    for b, a in (signal.butter(2, low, "high", fs=fs), signal.butter(2, high, "low", fs=fs), signal.iirnotch(notch, 30, fs=fs)):
        x = signal.filtfilt(b, a, x, padlen=min(x.shape[1] - 1, int(np.ceil(fs))))
    return x

def read(path):
    with warnings.catch_warnings(record=True) as said:
        warnings.simplefilter("always")
        raw = (mne.io.read_raw_bdf if path.endswith(".bdf") else mne.io.read_raw_edf)(path, preload=True)
    return raw, [str(w.message) for w in said]

tmp = tempfile.TemporaryDirectory()
CASES = [
    ("EDF", 256, 1, [0, 1, 2, 3, 4, 5, 6, 7, 40, 41, 42, 43, 44, 45, 46, 47, 48, 107.5, 108.5, 109.5, 110.5, 111.5, 112.5, 113.5],
     [(2.5, 0, "before"), (6.25, 35, "across"), (20, 5, "inside"), (40, 0, "edge"), (44.75, 0, "after one"), (110.25, 1.5, "after two")]),
    ("BDF", 512, .5, [.25 + k * .5 for k in range(20)] + [30.75 + k * .5 for k in range(12)], [(1.75, 0, "before"), (31.25, 2, "after"), (36.25, 0, "late")]),
    ("EDF", 200, .3, [round(k * .3, 6) for k in range(30)] + [round(12.345 + k * .3, 6) for k in range(30)], [(8.7, 0, "before"), (13.345, 0, "after")]),
]
for kind, fs, span, starts, marks in CASES:
    path = os.path.join(tmp.name, f"case.{kind.lower()}")
    make(path, kind, fs, span, starts, marks)
    raw, said = read(path)
    want, runs, name = raw.get_data() * 1e6, runs_of(starts, span, fs), f"{kind}+D, {fs} Hz, records of {span} s, "
    got = table(path)
    step = 6553.5 / (2 ** 24 if kind == "BDF" else 2 ** 16)
    check(name + "samples as in MNE", got.shape == want.shape and np.abs(got - want).max() < 1e-3 * step, f"largest difference {np.abs(got - want).max():.0e} µV")

    lines = [l for l in run("info", path).splitlines() if l.startswith("Pause at")]
    check(name + "pauses", len(lines) == len(runs) - 1, " / ".join(lines))

    notes = [(float(a), float(b), c) for a, b, c in (l.split("\t") for l in run("notes", path).splitlines())]
    true = {a.text: a.onset for a in (edfio.read_bdf if kind == "BDF" else edfio.read_edf)(path).annotations}
    theirs = dict(zip(raw.annotations.description, raw.annotations.onset))
    right, seen = len(notes) == len(marks), []
    for (t, lasts, text), (at, long, said_text) in zip(marks, notes):
        k = max(i for i, s in enumerate(starts) if s <= t + 1e-9)
        inside = t - starts[k] > span - 1e-9
        where = (k + 1) * span if inside else k * span + t - starts[k]
        right &= text == said_text and abs(at - where) < 1e-6 and abs(true[text] - (t - starts[0])) < 1e-6
        if not inside: right &= abs(got[0, round(at * fs)] - 3000) < step
        off = f"{text} {at:g} s" + (f" (MNE {theirs[text] - at:+.4g} s)" if text in theirs else " (dropped by MNE)")
        if text not in theirs: right &= t - starts[0] >= raw.times[-1]
        else: right &= abs(theirs[text] - (t - starts[0])) < 1e-3
        seen.append(off)
    check(name + "annotations at their spikes", right, ", ".join(seen))

    low, high, notch = 1, 30, 50
    mine, each = table(path, "--low", low, "--high", high, "--notch", notch), np.hstack([filtered(want[:, a:b], fs, low, high, notch) for a, b in runs])
    off, across = np.abs(mine - each).max(), np.abs(filtered(want, fs, low, high, notch) - each).max()
    check(name + "filters as in SciPy, run by run", off < 1e-6, f"largest difference {off:.0e} µV; filtering across the pauses would be off by {across:.0f} µV")

    out = os.path.join(tmp.name, "out.csv")
    run("spectrum", path, out, "--segment", 2, "--channels", "1,2,3")
    mine = np.loadtxt(out, delimiter=",", skiprows=1)[:, 1:].T
    n = 2 * (mine.shape[1] - 1)
    each = [(1 + (b - a - n) // (n // 2), mne.time_frequency.psd_array_welch(want[:, a:b], fs, 0, fs / 2, n_fft=n, n_per_seg=n, n_overlap=n // 2, window="hamming")[0]) for a, b in runs if b - a >= n]
    each = sum(k * p for k, p in each) / sum(k for k, _ in each)
    off = np.abs(mine / each - 1)[:, 1:].max()
    check(name + "spectrum as in MNE, run by run", off < 1e-6, f"largest difference {100 * off:.0e} %")

    clean = os.path.join(tmp.name, f"clean.{kind.lower()}")
    run("clean", path, clean, "--remove-notes")
    again, _ = read(clean)
    with open(clean, "rb") as f: b = f.read()
    check(name + "cleaned", b[192:197] == f"{kind}+D".encode() and np.array_equal(starts_of(b)[0], np.round(starts, 6)) and np.array_equal(again.get_data(), raw.get_data()) and not len(again.annotations) and run("notes", clean) == "")

# Marked as interrupted, but without a pause: everything as in a continuous file.
one, two = os.path.join(tmp.name, "d.edf"), os.path.join(tmp.name, "c.edf")
make(one, "EDF", 256, 1, range(30), [(3.5, 0, "a"), (20.25, 2, "b")])
with open(one, "rb") as f: b = f.read()
with open(two, "wb") as f: f.write(b[:192] + b"EDF+C" + b[197:])
how = ["--low", 1, "--high", 30]
check("EDF+D without a pause is like EDF+C", np.array_equal(table(one, *how), table(two, *how)) and run("notes", one) == run("notes", two) and run("info", one) == run("info", two))

# A file may hold its annotations in any order, and one may last beyond the next of its kind.
mixed = os.path.join(tmp.name, "mixed.edf")
make(mixed, "EDF", 256, 1, range(30), [(3.75, 0, "b"), (3.5, 10, "a"), (3.625, 2, "a")])
run("bands", mixed, out, "--each-note", "--segment", 1, "--channels", 1)
with open(out, encoding="utf-8") as f: rows = [l.split(",")[:3] for l in f][1:]
check("annotations in order", [l.split("\t")[0] for l in run("notes", mixed).splitlines()] == ["3.5", "3.625", "3.75"] and rows == [["a", "3.5", "13.5"], ["b", "3.75", "30.0"]], str(rows))

for path in files:
    with open(path, "rb") as f: b = f.read()
    starts, span = starts_of(b)
    raw, _ = read(path)
    fs, name = raw.info["sfreq"], os.path.basename(path)
    rows = [l.split("\t") for l in run("info", path).splitlines()]
    told = [r for r in rows if r[0].startswith("Pause at")]
    ids = [r[0] for r in rows if len(r) == 6 and r[0].isdigit() and r[2] != "annotations" and float(r[4]) == fs and r[3] == "µV"]
    names = [r[1] for r in rows if r[0] in ids]
    ids = [i for i, n in zip(ids, names) if n in raw.ch_names][:16]
    names = [n for n in names if n in raw.ch_names][:16]
    want = raw.get_data(picks=names, start=0, stop=round(10 * fs)) * 1e6
    got = table(path, "--seconds", 10, "--channels", ",".join(ids))
    off = np.abs(got - want).max() / max(np.ptp(want), 1e-9)
    notes = [float(l.split("\t")[0]) for l in run("notes", path).splitlines()]
    pauses = len(runs_of(starts, span, fs)) - 1
    # Without a pause both count the same seconds. MNE drops what lies outside the signal.
    same = pauses or all(np.abs(np.array(notes) - t).min() < 1e-3 for t in raw.annotations.onset)
    check(name, off < 1e-6 and len(told) == pauses and same, f"{len(starts)} records, {pauses} pauses, {len(notes)} annotations, {len(ids)} channels, samples differ by {off:.0e} of their range")
sys.exit(bad > 0)
