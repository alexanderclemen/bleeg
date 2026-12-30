"""Check BrainVision recordings against MNE: names, sample rate, length, date, samples and markers.

    pip install mne pybv
    python3 tests/compare_brainvision.py build/bleeg [FILE.vhdr ...]

Without files it writes some with pybv. Real ones are in MNE's repository under mne/io/brainvision/tests/data, and on
OpenNeuro, such as ds003190 and ds002336.
"""
import os, re, subprocess, sys, tempfile, warnings
import mne, numpy as np

tool, files = sys.argv[1], sys.argv[2:]
mne.set_log_level("ERROR")
warnings.simplefilter("ignore")
bad = 0

def run(*a): return subprocess.run([tool, *a], check=True, capture_output=True, encoding="utf-8").stdout

def check(path):
    global bad
    raw, wrong = mne.io.read_raw_brainvision(path), []
    told, _, rows = run("info", path).partition("\nnumber\t")
    head, table = told.splitlines()[0], [r.split("\t") for r in rows.splitlines()[1:]]
    fs = raw.info["sfreq"]
    if [r[1] for r in table] != raw.ch_names: wrong.append("names")
    rates = {float(r[4]) for r in table}
    if max(abs(x - fs) for x in rates) > 1e-9 * fs: wrong.append(f"rate {rates} and {fs}")
    date = raw.info["meas_date"]
    told = re.search(r"recorded (\S+) at (\S+)", head)
    if (told and told.groups()) != (date and (date.strftime("%d.%m.%y"), date.strftime("%H.%M.%S"))): wrong.append(f"date {told and told.groups()} and {date}")

    # A thousand samples from three places, both as plain samples and against MNE's volts. MNE keeps other units as they are.
    worst = 0.0
    n, take = raw.n_times, min(raw.n_times, 1000)
    volts = np.array([r[3] == "µV" for r in table])
    for at in {0, (n - take) // 2, n - take}:
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "out.csv")
            run("csv", path, out, "--from", repr(float(at / fs)), "--seconds", repr(float(take / fs)))
            got = np.loadtxt(out, delimiter=",", skiprows=1, ndmin=2)[:, 1:].T
        want = raw.get_data(start=at, stop=at + take)
        # What MNE calls µS and the like it scales to the plain unit, by the header's own prefix.
        by = np.where(volts, 1e6, [1e6 if r[3][:1] in "µu" and not v else 1.0 for r, v in zip(table, volts)])[:, None]
        if got.shape != want.shape: wrong.append(f"{got.shape} samples and {want.shape}"); break
        worst = max(worst, np.max(np.abs(got - want * by) / np.maximum(np.abs(got), 1e-6)))
    if worst > 1e-9: wrong.append("samples")

    # MNE leaves out markers beyond the end of the data, and gives a moment the length of one sample.
    notes = [l.split("\t") for l in run("notes", path).splitlines()]
    notes = [(float(a), float(b), t) for a, b, t in notes if float(a) * fs < n - 0.5]
    theirs = [(a["onset"], a["duration"] if a["duration"] * fs > 1.5 else 0.0, a["description"].replace("\t", " ")) for a in raw.annotations]
    start = (raw.first_time if raw.first_samp else 0.0)
    notes.sort(); theirs.sort()
    if [t for _, _, t in notes] != [t for _, _, t in theirs] or any(abs(a - x + start) > 1e-6 or abs(b - y) > 1e-6 for (a, b, _), (x, y, _) in zip(notes, theirs)): wrong.append(f"markers {notes[:3]} and {theirs[:3]}")
    bad += bool(wrong)
    print(f"{'BAD' if wrong else 'ok '} {os.path.basename(path)}: {len(table)} channels, {n} samples at {fs:g} Hz, {len(notes)} markers, largest difference {worst:.0e} of the value{'; differs in ' + ', '.join(wrong) if wrong else ''}")

if files:
    for f in files: check(f)
else:
    from pybv import write_brainvision
    rng = np.random.default_rng(1)
    with tempfile.TemporaryDirectory() as tmp:
        for fmt in ("binary_int16", "binary_float32"):
            for fs in (256, 1000, 173.61):
                events = [dict(onset=100, type="Stimulus", description=7), dict(onset=500, duration=40, type="Response", description=12), dict(onset=900, type="Comment", description="eyes closed, asleep")]
                write_brainvision(data=rng.normal(0, 3e-5, (5, 3000)), sfreq=fs, ch_names=["Fp1", "Cz", "a,b", "EOG", "x y"], fname_base=f"{fmt}-{fs}", folder_out=tmp, events=events, fmt=fmt, resolution=[0.1, 0.05, 0.001, 7, 0.1], unit=["µV", "µV", "mV", "nV", "µV"], meas_date="20240229101112131415")
                check(os.path.join(tmp, f"{fmt}-{fs}.vhdr"))
        # pybv writes neither whole numbers of four bytes nor one channel after the other, but the same bytes can be read as such.
        with open(os.path.join(tmp, "binary_float32-256.vhdr"), encoding="utf-8") as f: text = f.read()
        for orientation in ("MULTIPLEXED", "VECTORIZED"):
            for fmt in ("INT_32", "IEEE_FLOAT_32"):
                path = os.path.join(tmp, f"{orientation}-{fmt}.vhdr")
                with open(path, "w", encoding="utf-8") as f: f.write(text.replace("=MULTIPLEXED", f"={orientation}").replace("=IEEE_FLOAT_32", f"={fmt}"))
                check(path)
        # Archives such as DataLad's consist of links to files elsewhere.
        os.mkdir(os.path.join(tmp, "links"))
        for end in ("vhdr", "vmrk", "eeg"): os.symlink(f"../binary_int16-256.{end}", os.path.join(tmp, "links", f"binary_int16-256.{end}"))
        check(os.path.join(tmp, "links", "binary_int16-256.vhdr"))
        edf, link = os.path.join(tmp, "a.edf"), os.path.join(tmp, "links", "b.edf")
        run("sample", edf)
        os.symlink("../a.edf", link)
        good = run("info", link) == run("info", edf)
        bad += not good
        print(f"{'ok ' if good else 'BAD'} a link to an EDF file")
        for source, target in ((edf, os.path.join(tmp, "links", "..", "a.edf")), (link, edf)):
            r = subprocess.run([tool, "clean", source, target], capture_output=True, encoding="utf-8")
            good = r.returncode != 0 and "can't replace" in r.stderr
            bad += not good
            print(f"{'ok ' if good else 'BAD'} a recording isn't written over under another name")
sys.exit(int(bad > 0))
