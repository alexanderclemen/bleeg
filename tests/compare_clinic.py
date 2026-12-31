"""Check recordings by Nihon Kohden, Persyst and EGI against MNE: channels, rate, date, samples, annotations and places.

    pip install mne mffpy
    python3 tests/compare_clinic.py build/bleeg mne-testing-data      a clone of https://github.com/mne-tools/mne-testing-data

The high-density Nihon Kohden files (DA001000 and so on) take an MNE newer than 1.13; older ones skip them.
"""
import csv, os, subprocess, sys, tempfile, warnings
import numpy as np
import mne
import bleeg

tool, data = os.path.abspath(sys.argv[1]), sys.argv[2]
mne.set_log_level("error"); warnings.simplefilter("ignore")
failed = 0


def check(what, good, more=""):
    global failed
    failed += not good
    print("ok " if good else "BAD", what, more)


def nihon(path):
    # Text that isn't UTF-8 is read as Latin-1 by bleeg.
    return mne.io.read_raw_nihon(path, preload=True, encoding="latin1")


NK, EGI = os.path.join(data, "NihonKohden"), os.path.join(data, "EGI")
cases = [(os.path.join(NK, f"{n}.EEG"), nihon) for n in ("MB0400FU", "DA00100E", "DA001000", "DA001001", "DA001002", "DA001003")]
cases += [(os.path.join(data, "Persyst", n), mne.io.read_raw_persyst) for n in sorted(os.listdir(os.path.join(data, "Persyst"))) if n.endswith(".lay")]
cases += [(os.path.join(EGI, n), mne.io.read_raw_egi) for n in ("test_egi.mff", "test_egi_multiepoch_paused.mff", "test_egi_pns.mff")]
for path, read in cases:
    print(os.path.basename(path))
    try:
        raw = read(path, preload=True) if read is not nihon else nihon(path)
    except Exception as e:
        print("    MNE can't read it:", str(e)[:90])
        continue
    rec = bleeg.open(path)
    egi = path.endswith(".mff")
    # MNE shows the second file of EGI and a channel for every event, bleeg the net alone.
    names = raw.ch_names[: len(rec.channels)]
    if path.endswith(".lay"):
        check("  names", [c.label.upper().split("-REF")[0] for c in rec.channels] == names)
    else:
        check("  names", [c.label for c in rec.channels] == names or len(set(names)) < len(names) or any(n.endswith("-0") for n in names), len(names))
    check("  rate", rec.channels[0].rate == raw.info["sfreq"], rec.channels[0].rate)
    when = raw.info["meas_date"]
    zone = raw.info.get("utc_offset")
    if zone:
        from datetime import timedelta
        when += timedelta(hours=int(zone[:3]), minutes=int(zone[0] + zone[-2:]))
    check("  date", (rec.date, rec.time) == (when.strftime("%d.%m.%y"), when.strftime("%H.%M.%S")), f"{rec.date} {rec.time}")

    # MNE fills the pauses of EGI with zeros; bleeg leaves them out.
    x, fs = raw.get_data(picks=range(len(names))), raw.info["sfreq"]
    keep, gone = np.ones(x.shape[1], bool), []
    if egi:
        for a in raw.annotations:
            if a["description"] == "BAD_ACQ_SKIP":
                first, n = round(a["onset"] * fs), round(a["duration"] * fs)
                keep[first:first + n] = False
                gone.append((first, n))
        x = x[:, keep]
        check("  pauses", len(rec.pauses) == len(gone) and all(abs(p.lasts - n / fs) < 1e-6 for p, (_, n) in zip(rec.pauses, gone)), [round(p.lasts, 3) for p in rec.pauses])
    # MNE finds the scale of a Nihon Kohden input by its name, which goes wrong when a name comes twice or is empty.
    some = [i for i, n in enumerate(names) if not path.endswith(".EEG") or n == rec.channels[i].label]
    mine, theirs = rec.samples(some).data, 1e6 * x[some]
    good = mine.shape == theirs.shape
    far = np.abs(mine - theirs).max() / np.abs(theirs).max() if good else np.inf
    # MNE has 32-bit numbers for EGI.
    check("  samples", far < 1e-12 or egi and far < 2e-7, f"{mine.shape}, {far:.1e}")

    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "x.csv")
        subprocess.run([tool, "csv", path, out, "--channels", "1,2,3", "--seconds", "1"], check=True, capture_output=True)
        with open(out, encoding="utf-8") as f: rows = np.array([[float(v) for v in r[1:4]] for r in list(csv.reader(f))[1:]])
        check("  samples of the command line", np.abs(rows.T - rec.samples([0, 1, 2]).data[:, : len(rows)]).max() <= 1e-9, len(rows))

    want = [(a["onset"], a["description"]) for a in raw.annotations if a["description"] not in ("BAD boundary", "EDGE boundary", "BAD_ACQ_SKIP")]
    if egi:
        # What happened only once is no annotation there, but it has a channel.
        seen = {d for _, d in want}
        for i, n in enumerate(raw.ch_names):
            if raw.get_channel_types([i]) == ["stim"] and n not in seen and n != "STI 014":
                y = raw.get_data(picks=[i])[0]
                want += [(t / fs, n) for t in np.flatnonzero(np.diff(y, prepend=0) > 0)]
        # From true time into recorded time.
        want = [(t - sum(min(max(t - a / fs, 0), n / fs) for a, n in gone), d) for t, d in want]
    have = [(n.at, n.text) for n in rec.notes()]
    order = lambda l: sorted((round(t, 2), d.strip()) for t, d in l)
    near = len(want) == len(have) and all(abs(a[0] - b[0]) <= 1.01 / fs + 0.01 and a[1] == b[1] for a, b in zip(order(want), order(have)))
    check("  annotations", near, len(have))
    if not near: print("    ", order(want)[:12], "\n    ", order(have)[:12])

    if egi:
        spots = [(i, c.place) for i, c in enumerate(rec.channels) if c.place is not None]
        ours = np.array([p for _, p in spots]); his = np.array([raw.info["chs"][i]["loc"][:3] for i, _ in spots])
        shift = ours - his
        check("  places", len(spots) >= 128 and np.abs(shift - shift[0]).max() < 1e-6, f"{len(spots)}, all moved by {np.round(-shift[0], 4)} m from between the ears")
sys.exit(failed > 0)
