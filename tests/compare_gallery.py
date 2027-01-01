"""Run the examples of examples/gallery and compute a part of their numbers again with MNE and SciPy.

    python3 tests/compare_gallery.py FOLDER [oddball ...]

FOLDER is where examples/gallery/fetch.mjs put the recordings. Needs Node, mne and scipy.
"""
import csv, json, os, re, subprocess, sys, tempfile
import numpy as np
import mne
from scipy import signal

mne.set_log_level("error")
BACK = ["O1", "Oz", "O2"]

def rows(path):
    with open(path, encoding="utf-8-sig", newline="") as f: return list(csv.DictReader(f, delimiter="\t"))

def filtered(raw, low, high):
    for a, b in ((low, None), (None, high)): raw.filter(a, b, picks="all", method="iir", iir_params=dict(order=2, ftype="butter", output="sos"))
    return raw

def averages(raw, events, kinds, **how):
    """The mean over channels of the average of every kind, in µV."""
    return [mne.Epochs(raw, events, k, picks="all", preload=True, reject=dict(eeg=150e-6), **how).average(picks="all").get_data().mean(0) * 1e6 for k in kinds]

def marked(raw, *kinds):
    ids = {t: k for k, texts in enumerate(kinds, 1) for t in texts if t in raw.annotations.description}
    return mne.events_from_annotations(raw, ids)[0]

def welch(x, fs, overlap=0):
    n = int(4 * fs)
    return mne.time_frequency.psd_array_welch(x, fs, n_fft=n, n_overlap=overlap, window="hamming")

def oddball(it):
    raw = filtered(mne.io.read_raw_brainvision(it["path"], preload=True).set_eeg_reference(["LM", "RM"]).pick(["Pz"]), 0.1, 30)
    pairs = [(a, b) for a in range(1, 6) for b in range(1, 6)]
    events = marked(raw, [f"Stimulus/S {a}{b}" for a, b in pairs if a == b], [f"Stimulus/S {a}{b}" for a, b in pairs if a != b])
    return averages(raw, events, (1, 2), tmin=-0.2, tmax=0.8)

def errors(it):
    raw = filtered(mne.io.read_raw_brainvision(it["path"], preload=True).set_eeg_reference(["LM", "RM"]).pick(["FC1", "FC2"]), 0.1, 30)
    events = marked(raw, [f"Stimulus/S{k}" for k in (112, 122, 211, 221)], [f"Stimulus/S{k}" for k in (111, 121, 212, 222)])
    return averages(raw, events, (1, 2), tmin=-0.6, tmax=0.4, baseline=(-0.4, -0.2))

def faces(it):
    raw = mne.io.read_raw_bdf(it["path"], preload=True)
    raw = filtered(raw.set_eeg_reference([f"EEG{i:03}" for i in range(1, 75) if not 61 <= i <= 64]).pick(["EEG065"]), 0.1, 30)
    shown = [r for r in rows(it["path"].replace("_eeg.bdf", "_events.tsv")) if r["event_type"].startswith("show_face")]
    events = np.array([[round(float(r["onset"]) * raw.info["sfreq"]), 0, 2 if r["face_type"].startswith("scrambled") else 1] for r in shown])
    return averages(raw, events, (1, 2), tmin=-0.2, tmax=0.6)

def symmetry(it):
    raw = mne.io.read_raw_bdf(it["path"], preload=True)
    events = mne.find_events(raw, "Status", mask=0xFFFF, mask_type="and", shortest_event=1, consecutive=True)
    raw.drop_channels([c for c in raw.ch_names if c.startswith("EXG") or c == "Status"]).set_eeg_reference("average").pick(["PO7", "PO8"])
    return averages(filtered(raw, 0.1, 25), events, (1, 3), tmin=-0.2, tmax=1)

def nonsense(it):
    """1980's way: Fp1 and Fp2 show the blinks, the 100 ms before the word are the baseline."""
    raw = mne.io.read_raw_bdf(it["path"], include=["C21", "A1", "A19", "C29", "C16", "D32", "B10"], preload=True).set_eeg_reference(["D32", "B10"])
    raw = filtered(raw.pick(["C21", "A1", "A19", "C29", "C16"]), 0.1, 30)
    said = [r for r in rows(it["path"].replace("_eeg.bdf", "_events.tsv")) if r["trial_type"] in ("NPC", "NPI")]
    events = np.array([[round(float(r["onset"]) * raw.info["sfreq"]), 0, 1 + (r["trial_type"] == "NPI")] for r in said])
    return np.concatenate([mne.Epochs(raw, events, k, tmin=-0.1, tmax=0.9, baseline=(None, 0), picks="all", preload=True, reject=dict(eeg=100e-6)).average(["C21", "A1", "A19"]).data * 1e6 for k in (1, 2)])

def sedation(it):
    raw = mne.io.read_raw_brainvision(it["path"], preload=True).drop_channels(["VEOG", "HEOG", "EMG"]).set_eeg_reference("average")
    fs = raw.info["sfreq"]
    p, f = welch(raw.get_data() * 1e6, fs, int(2 * fs))
    return dict(zip(raw.ch_names, np.log10(p[:, (f >= 8) & (f < 13)].sum(1) * f[1])))

def flicker(it):
    raw = mne.io.read_raw_brainvision(it["path"], preload=True).drop_channels(["A1", "A2"]).set_eeg_reference("average")
    out, fs = [], raw.info["sfreq"]
    for r in rows(it["path"].replace("_eeg.vhdr", "_events.tsv")):
        if not r["trial_type"].startswith("stim"): continue
        if float(r["onset"]) + 5 > raw.n_times / fs: break
        a = round((float(r["onset"]) + 1) * fs)
        p, f = welch(raw.get_data(BACK, a, a + int(4 * fs)) * 1e6, fs)
        p, at = p.mean(0), lambda hz: int(np.argmin(np.abs(f - hz)))
        out.append([sum(np.log10(p[i] / p[[i - 3, i - 2, i + 2, i + 3]].mean()) for i in (at(light), at(2 * light))) for light in (10, 12, 15)])
    return out

def seizures(it):
    raw = mne.io.read_raw_edf(it["path"])
    fs = raw.info["sfreq"]
    a = int((it["start"] - 180) * fs)
    # Lines between two electrodes; MNE numbers those that are there twice. Empty lines are called "-".
    x = raw.get_data([c for c in raw.ch_names if re.fullmatch(r"[A-Z]+\d*-[A-Z]+\d*(-\d)?", c)], a, a + int(240 * fs)) * 1e6
    p, f = welch(x.reshape(len(x), -1, int(4 * fs)), fs)
    out = np.log10(p[..., (f >= 1) & (f < 30)].sum(-1) * f[1] + 1e-3).mean(0)
    return out - out[:30].mean()

def looking(it):
    """The first ten contacts: the same power, step by step."""
    raw = mne.io.read_raw_brainvision(it["path"], preload=True)
    x, fs, power = raw.get_data(it["good"]) * 1e6, raw.info["sfreq"], 0
    x = (x - x.mean(0))[:10]
    t, sos = np.arange(x.shape[1]) / fs, signal.butter(4, 5, fs=fs, output="sos")
    for middle in range(75, 150, 10):
        z = (x - x.mean(1, keepdims=True)) * np.exp(2j * np.pi * middle * t)
        power = power + 10 * np.log10(2 * np.abs(signal.sosfiltfilt(sos, z.real) + 1j * signal.sosfiltfilt(sos, z.imag)) ** 2) / 8
    before, after = round(it["before"] * fs), round(it["after"] * fs)
    at = [round(e["at"] * fs) for e in it["events"]]
    made = mne.EpochsArray(np.stack([power[:, i - before:i + after + 1] for i in at]), mne.create_info(10, fs, "seeg"), np.array([[i, 0, 1] for i in at]), -before / fs)
    return made.apply_baseline((None, 0)).average().data

def ageing(it):
    raw = mne.io.read_raw_edf(it["path"], preload=True).drop_channels("Status").set_eeg_reference("average")
    fs = raw.info["sfreq"]
    p, f = welch(raw.get_data(BACK) * 1e6, fs, int(2 * fs))
    w, p = (f >= 7) & (f <= 13), p.mean(0)
    return (f[w] * p[w]).sum() / p[w].sum()

def mice(it):
    """Whole segments of 4 seconds that overlap by half inside every stretch of REM sleep."""
    raw = mne.io.read_raw_edf(it["path"])
    fs = raw.info["sfreq"]
    x, w, total, count = raw.get_data(["EEG1"])[0] * 1e6, int(4 * fs), 0, 0
    for n in it["notes"]:
        a, b = round(n["at"] * fs), round(min(n["at"] + n["lasts"], it["hours"] * 3600) * fs)
        k = (min(b, len(x)) - a - w) // (w // 2) + 1
        if n["text"] != "REM sleep" or k < 1: continue
        total, count = total + welch(x[None, a:a + w + (k - 1) * (w // 2)], fs, w // 2)[0][0] * k, count + k
    assert count == it["segments"], (count, it["segments"])
    return total / count

# How far they may differ, as a share of the largest value. The averages pass a filter that starts differently at the ends of the recording.
ALL = {ageing: 1e-6, sedation: 1e-6, seizures: 1e-6, faces: 0.01, symmetry: 0.01, oddball: 0.01, errors: 0.01, flicker: 1e-6, mice: 1e-6, looking: 1e-3, nonsense: 0.01}

def flat(ours, theirs):
    if isinstance(theirs, dict):
        assert ours.keys() == theirs.keys()
        ours, theirs = [ours[k] for k in theirs], list(theirs.values())
    ours, theirs = np.array(ours, float), np.array(theirs, float)
    assert ours.shape == theirs.shape, (ours.shape, theirs.shape)
    return ours.ravel(), theirs.ravel()

folder, wanted, bad = os.path.abspath(sys.argv[1]), sys.argv[2:], 0
gallery = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../examples/gallery")
for work, most in ALL.items():
    name = work.__name__
    if wanted and name not in wanted: continue
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(["node", f"{gallery}/{name}.mjs", folder, "--numbers", f"{t}/n.json"], check=True, stdout=subprocess.DEVNULL)
        with open(f"{t}/n.json") as f: found = json.load(f)
    a, b = map(np.concatenate, zip(*(flat(it["values"], work(it)) for it in found)))
    off = np.abs(a - b).max() / np.abs(b).max()
    fine = off <= most
    bad += not fine
    print(f"{'ok ' if fine else 'BAD'} {name}: {len(a)} numbers, largest difference {off:.1e} of the largest value", flush=True)
sys.exit(bad > 0)
