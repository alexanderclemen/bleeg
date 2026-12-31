"""Check MEG recordings against MNE: channels, units, date, samples, projections, events and epochs.

    pip install mne
    python3 tests/compare_meg.py build/bleeg [FILE.fif | FOLDER.ds ...]

Without files it writes some with MNE. Real ones are in MNE's test data, and on OpenNeuro, such as ds000117 (FIF) and
ds000246 (CTF).
"""
import datetime, os, re, subprocess, sys, tempfile, warnings
import mne, numpy as np

tool, files = sys.argv[1], sys.argv[2:]
mne.set_log_level("ERROR")
warnings.simplefilter("ignore")
bad = 0
# MNE keeps volts, tesla and tesla per metre.
SCALE = {"mag": 1e15, "grad": 1e13, "ref_meg": 1e15, "eeg": 1e6, "eog": 1e6, "ecg": 1e6, "emg": 1e6}

def run(*a): return subprocess.run([tool, *a], check=True, capture_output=True, encoding="utf-8").stdout

def table(path, *how):
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "out.csv")
        run("csv", path, out, *how)
        return np.loadtxt(out, delimiter=",", skiprows=1, ndmin=2)[:, 1:].T

def far(got, want):
    """The largest difference, as a share of the largest value of each channel."""
    return np.inf if got.shape != want.shape else np.max(np.abs(got - want) / np.maximum(np.abs(want).max(axis=1, keepdims=True), 1e-9))

def read(path):
    raw = mne.io.read_raw_ctf(path, clean_names=True) if path.endswith(".ds") else mne.io.read_raw_fif(path, allow_maxshield=True)
    # MNE also stores an average reference for EEG as a projection. It is no outside noise, and bleeg has `--reference average`.
    return raw.del_proj([i for i, p in enumerate(raw.info["projs"]) if p["kind"] == mne._fiff.constants.FIFF.FIFFV_PROJ_ITEM_EEG_AVREF])

def runs_of(raw):
    """First and last sample of each stretch between the pauses. MNE fills these with zeros; bleeg leaves them out."""
    edges, at = [], 0
    for a in raw.annotations:
        if a["description"].upper() != "BAD_ACQ_SKIP": continue
        start = round((a["onset"] - (raw.first_time if raw.info["meas_date"] else 0)) * raw.info["sfreq"])
        edges.append((at, start)); at = start + round(a["duration"] * raw.info["sfreq"])
    return [(a, b) for a, b in [*edges, (at, raw.n_times)] if b > a]

def check(path, name=None):
    global bad
    raw, wrong, seen = read(path), [], []
    told, _, rows = run("info", path).partition("\nnumber\t")
    head, rows = told.splitlines()[0], [r.split("\t") for r in rows.splitlines()[1:]]
    fs, kinds = raw.info["sfreq"], raw.get_channel_types()
    if [r[1] for r in rows] != raw.ch_names: wrong.append("names")
    if any({"magnetometer": "mag", "gradiometer": "grad"}.get(r[2], "") != (k if k in ("mag", "grad") else "") for r, k in zip(rows, kinds)): wrong.append("kinds")
    if max(abs(float(r[4]) - fs) for r in rows) > 1e-9 * fs: wrong.append("rate")
    # MNE keeps the moment from which the scanner counts, and bleeg tells when the first sample was taken.
    date = raw.info["meas_date"] and raw.info["meas_date"] + datetime.timedelta(seconds=raw.first_time)
    told_date = re.search(r"recorded (\S+) at (\S+)", head)
    if (told_date and told_date.groups()) != (date and (date.strftime("%d.%m.%y"), date.strftime("%H.%M.%S"))): wrong.append(f"date {head} and {date}")
    marked = re.search(r"Marked as bad[^:]*: (.*)", told)
    if set(marked[1].split(", ") if marked else []) != set(raw.info["bads"]): wrong.append("bad channels")

    # A thousand samples from three places of the recording without its pauses.
    runs, by = runs_of(raw), np.array([SCALE.get(k, 1.0) for k in kinds])
    keep = np.concatenate([np.arange(a, b) for a, b in runs])
    n, take, worst = len(keep), min(len(keep), 1000), 0.0
    # Other channels can be in volts too, and MNE doesn't tell which.
    by = np.array([1e6 if r[3] == "µV" else b for r, b in zip(rows, by)])[:, None]
    every = ("--channels", ",".join(str(i + 1) for i in range(len(rows))))
    clean = raw.copy().load_data().apply_proj() if n < 200000 and any(not p["active"] for p in raw.info["projs"]) else None
    away = 0.0
    for at in sorted({0, (n - take) // 2, n - take}):
        cut, where = ("--from", repr(at / fs), "--seconds", repr(take / fs)), keep[at:at + take]
        def theirs(r): return r.get_data(start=where[0], stop=where[-1] + 1)[:, where - where[0]] * by
        worst = max(worst, far(table(path, *every, *cut), theirs(raw)))
        if clean is not None: away = max(away, far(table(path, *every, *cut, "--projections"), theirs(clean)))
    if worst > 1e-9: wrong.append(f"samples ({worst:.0e})")
    if away > 1e-6: wrong.append(f"projections ({away:.0e})")
    if clean is not None: seen.append(f"projections within {away:.0e}")

    # What a file says itself, and what stands on its trigger channel.
    notes = [(float(a), float(b), t) for a, b, t in (l.split("\t") for l in run("notes", path).splitlines())]
    recorded = lambda s: np.searchsorted(keep, s) / fs
    shift = raw.first_time if date else 0
    want = [(recorded(round((a["onset"] - shift) * fs)), a["description"]) for a in raw.annotations if a["description"].upper() != "BAD_ACQ_SKIP"]
    channel = re.search(r"Events are read from (.*)\.", told)
    events = np.zeros((0, 3), int)
    if channel:
        stim = raw.copy().pick([channel[1]]).load_data()
        x = stim._data[0]
        # While several inputs switch, a wrong number can stand there for one sample. MNE takes it for an event.
        for i in np.flatnonzero(np.diff(x)) + 1:
            if i + 1 < len(x) and x[i] and x[i + 1] and x[i] != x[i + 1] and x[i] != x[i - 1]: x[i] = x[i - 1]
        events = mne.find_events(stim, channel[1], shortest_event=1)
    want += [(recorded(s - raw.first_samp), str(c)) for s, _, c in events]
    ours = sorted((round(a * fs), t) for a, _, t in notes)
    if ours != sorted((round(a * fs), t) for a, t in want): wrong.append(f"events {len(ours)} and {len(want)}")
    seen.append(f"{len(events)} trigger events")

    # The mean around the commonest event, without the pauses, whose edges are treated differently.
    if len(events) and len(runs) == 1:
        codes, counts = np.unique(events[:, 2], return_counts=True)
        code = codes[np.argmax(counts)]
        project = any(not p["active"] for p in raw.info["projs"])
        for kind in ("mag", "grad"):
            if kind not in kinds: continue
            good = [n for n, k in zip(raw.ch_names, kinds) if k == kind and n not in raw.info["bads"]]
            e = mne.Epochs(raw, events[events[:, 2] == code], tmin=-0.1, tmax=0.4, baseline=(-0.1, 0), picks=good, proj=project, preload=True)
            # A limit that some of the epochs break.
            limit = np.percentile(np.ptp(e.get_data(), axis=2).max(axis=1), 70) * SCALE[kind]
            e.drop_bad(reject={kind: limit / SCALE[kind]})
            mean = np.array([]) if not len(e) else e.average(picks=good).data * SCALE[kind]
            with tempfile.TemporaryDirectory() as tmp:
                out = os.path.join(tmp, "out.csv")
                r = subprocess.run([tool, "average", path, out, "--channels", kind, "--events", str(code), "--before", "0.1", "--after", "0.4", "--reject", f"{kind}={float(limit)!r}", *(["--projections"] if project else [])], capture_output=True, encoding="utf-8")
                if not len(e):
                    if r.returncode == 0: wrong.append(f"{kind} average, where MNE keeps no epoch")
                    continue
                if r.returncode: wrong.append(f"{kind} average: {r.stderr.strip()}"); continue
                with open(out, encoding="utf-8") as f: titles = f.readline().strip().split(",")
                got = np.genfromtxt(out, delimiter=",", skip_header=1)
            got = got[:, [i for i, t in enumerate(titles) if t.endswith(")") and " error (" not in t]].T
            off = far(got, mean)
            if off > 1e-6: wrong.append(f"{kind} average ({off:.0e})")
            seen.append(f"{kind} average of {len(e)} within {off:.0e}")
    bad += bool(wrong)
    print(f"{'BAD' if wrong else 'ok '} {name or os.path.basename(path.rstrip('/'))}: {len(rows)} channels, {n} samples at {fs:g} Hz, samples within {worst:.0e}, {', '.join(seen)}{'; differs in ' + ', '.join(wrong) if wrong else ''}", flush=True)

def interrupt(path, at, buffers):
    """Turn some blocks of samples of a FIF file into notes that the recording stood still for as long."""
    with open(path, "r+b") as f:
        k = pos = 0
        while pos >= 0:
            f.seek(pos); kind, sort, size, after = np.frombuffer(f.read(16), ">i4").tolist()
            if kind == 300:
                if k in at: f.seek(pos); f.write(np.array([301, 3, 4, pos + 16 + size, buffers], ">i4").tobytes())
                k += 1
            pos = after if after else pos + 16 + size

def made(rng, fs=600.614990234375, seconds=20):
    """A recording with every kind of channel, the sensors where a real helmet has them."""
    names, types, places = [], [], []
    for i in range(30):
        # A grid over the upper half of a sphere.
        up, round_ = 0.2 + 1.3 * (i // 10) / 2, 2 * np.pi * (i % 10) / 10
        z = np.array([np.cos(up / 1.2) * np.cos(round_), np.cos(up / 1.2) * np.sin(round_), np.sin(up / 1.2)])
        x = np.cross(z, [0.1, 0.2, 1.0]); x /= np.linalg.norm(x)
        for k, coil in ((2, 3012), (3, 3012), (1, 3024)):
            names.append(f"MEG {i + 11:03d}{k}"); types.append("mag" if k == 1 else "grad")
            places.append((np.concatenate([0.12 * z, *((x, np.cross(z, x), z) if k == 2 else (np.cross(z, x), -x, z))]), coil))
    names += ["EEG 001", "EEG 002", "EOG 061", "STI 014"]; types += ["eeg", "eeg", "eog", "stim"]
    info = mne.create_info(names, fs, types)
    # Whole numbers in a file need a step that suits the channel.
    for c, t in zip(info["chs"], types): c["cal"] = {"mag": 1e-16, "grad": 1e-15, "stim": 1}.get(t, 1e-8)
    for c, (loc, coil) in zip(info["chs"], places): c["loc"][:] = loc; c["coil_type"] = coil
    n = int(fs * seconds)
    x = rng.normal(size=(len(names), n)) * np.array([{"mag": 4e-13, "grad": 3e-12, "eeg": 2e-5, "eog": 5e-5, "stim": 0}[t] for t in types])[:, None]
    for k, at in enumerate(range(500, n - 400, 450)): x[-1, at:at + 40] = [1, 2, 5, 32][k % 4]
    raw = mne.io.RawArray(x, info, first_samp=1234)
    raw.set_meas_date(datetime.datetime(2019, 3, 31, 23, 59, 58, 250000, tzinfo=datetime.timezone.utc))
    raw.info["bads"] = ["MEG 0131", "EEG 002"]
    mags = [n for n, t in zip(names, types) if t == "mag"]
    projs = [mne.Projection(active=False, kind=1, desc=f"noise-v{k + 1}", explained_var=None, data=dict(nrow=1, ncol=len(mags), row_names=None, col_names=mags, data=rng.normal(size=(1, len(mags))))) for k in range(3)]
    raw.add_proj(projs)
    return raw

if files:
    for f in files: check(f)
else:
    rng = np.random.default_rng(1)
    with tempfile.TemporaryDirectory() as tmp:
        for fmt in ("short", "int", "single", "double"):
            path = os.path.join(tmp, f"{fmt}_raw.fif")
            made(rng).save(path, fmt=fmt, buffer_size_sec=0.7)
            check(path)
        raw = made(rng)
        raw.set_annotations(mne.Annotations([4.0 + raw.first_time, 11.5 + raw.first_time], [0.5, 0], ["eyes closed, asleep", "Grüße"], orig_time=raw.info["meas_date"]))
        path = os.path.join(tmp, "notes_raw.fif"); raw.save(path); check(path)
        path = os.path.join(tmp, "pauses_raw.fif"); raw.save(path, buffer_size_sec=0.5, overwrite=True); interrupt(path, (12, 25, 30), 2); check(path)
        # A recording that goes on in further files, whose names each one tells.
        path = os.path.join(tmp, "long_raw.fif"); made(rng, seconds=60).save(path, split_size="5MB", buffer_size_sec=1)
        check(path, f"in {len([f for f in os.listdir(tmp) if f.startswith('long_raw')])} files")
        path = os.path.join(tmp, "clean_raw.fif"); made(rng).load_data().apply_proj().save(path); check(path, "with its projections already out")
sys.exit(int(bad > 0))
