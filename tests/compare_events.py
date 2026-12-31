"""Events on the trigger channel of public recordings, read by bleeg and by MNE, and the tables that the authors wrote.

    python tests/compare_events.py FOLDER

Takes the first 16 MB of one recording from each of 50 OpenNeuro datasets with a Status or Trigger channel in EDF or BDF: 800 MB in all.
MNE needs to be told which inputs to look at and whether codes stay until the next one; bleeg finds that out by itself, and this script tells MNE the same
by looking at the numbers. Exits with 1 when bleeg misses an event that MNE finds, or has one of its own that no table confirms and that isn't
a code right after a higher one.
"""
import csv, os, re, sys, urllib.parse, warnings
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import numpy as np
from compare_openneuro import BUCKET, ask

MOST = 16_000_000
FILES = """ds001787/sub-002/ses-02/eeg/sub-002_ses-02_task-meditation_eeg.bdf ds002034/sub-01/ses-03/eeg/sub-01_ses-03_task-onlinereal_run-03_eeg.edf
ds002725/sub-01/eeg/sub-01_task-washout_eeg.edf ds002778/sub-pd9/ses-on/eeg/sub-pd9_ses-on_task-rest_eeg.bdf
ds003343/sub-14/ses-01/eeg/sub-14_ses-01_task-fps_run-01_eeg.bdf ds003638/sub-001/eeg/sub-001_task-5CCPTPSTPRBP_eeg.bdf
ds003645/sub-003/eeg/sub-003_task-FacePerception_run-6_eeg.bdf ds004279/sub-003/ses-01/eeg/sub-003_ses-01_task-sentences_eeg.edf
ds004347/sub-024/eeg/sub-024_task-jacobsen_eeg.bdf ds004444/sub-001/ses-15/eeg/sub-001_ses-15_task-smrbmi_eeg.edf
ds004446/sub-001/ses-08/eeg/sub-001_ses-08_task-smrbmi_eeg.edf ds004447/sub-001/ses-07/eeg/sub-001_ses-07_task-smrbmi_eeg.edf
ds004477/sub-001/eeg/sub-001_task-PES_eeg.bdf ds004514/sub-02/eeg/sub-02_task-eeg_eeg.bdf
ds004517/sub-02/eeg/sub-02_task-eeg_eeg.bdf ds004541/sub-03/ses-01/eeg/sub-03_ses-01_task-anesthesia_eeg.edf
ds004563/sub-40/ses-03/eeg/sub-40_ses-03_task-touchdecoding_eeg.bdf ds004706/sub-LTP449/ses-0/eeg/sub-LTP449_ses-0_task-NiclsCourierReadOnly_eeg.bdf
ds004860/sub-102/eeg/sub-102_task-HarmN400_eeg.bdf ds004940/sub-001/eeg/sub-001_task-N400Passive_eeg.bdf
ds005284/sub-026/eeg/sub-026_task-26ByBiosemi_eeg.bdf ds005292/sub-142/ses-3/eeg/sub-142_ses-3_task-142ByBiosemi_eeg.bdf
ds005383/sub-01/ses-1/eeg/sub-01_ses-1_task-fuzzysemanticrecognition_eeg.edf ds005385/sub-001/ses-2/eeg/sub-001_ses-2_task-EyesClosed_acq-pre_eeg.edf
ds005642/sub-21/eeg/sub-21_task-faceobj_eeg.bdf ds005648/sub-02/eeg/sub-02_task-targets_eeg.bdf
ds005662/sub-01/eeg/sub-01_task-video_eeg.bdf ds005841/sub-002/eeg/sub-002_task-signalvr_eeg.bdf
ds005857/sub-LTP502/ses-3/eeg/sub-LTP502_ses-3_task-ltpDelayRepFRReadOnly_eeg.bdf ds006104/sub-S16/ses-02/eeg/sub-S16_ses-02_task-Words_eeg.edf
ds006171/sub-01/eeg/sub-01_task-nocue_eeg.bdf ds006317/sub-01/ses-01/eeg/sub-01_ses-01_task-para2_run-04_eeg.edf
ds006446/sub-P29/eeg/sub-P29_task-itc_eeg.edf ds006465/sub-02/ses-1/eeg/sub-02_ses-1_task-imaginedspeech_eeg.edf
ds006761/sub-34/eeg/sub-34_task-RPS_eeg.bdf ds006768/sub-02/eeg/sub-02_task-MOM_run-03_eeg.edf
ds006777/sub-10036/eeg/sub-10036_task-AVSRT_run-01_eeg.bdf ds006780/sub-10025/eeg/sub-10025_task-Restingstate_run-06_eeg.bdf
ds006802/sub-02/eeg/sub-02_task-categorisation_eeg.bdf ds006817/sub-35/eeg/sub-35_task-CTP_eeg.edf
ds006979/sub-01/eeg/sub-01_task-visualworkingmemorytask_eeg.edf ds007012/sub-006/eeg/sub-006_task-categorisation_eeg.bdf
ds007222/sub-02/eeg/sub-02_task-treadmill08flow00_eeg.edf ds007554/sub-001/ses-01/eeg/sub-001_ses-01_task-activemotor_eeg.edf
ds007591/sub-1/ses-20230529/eeg/sub-1_ses-20230529_task-covert_acq-online_run-01_eeg.edf ds007688/sub-P44/eeg/sub-P44_task-JustFaces_eeg.edf
ds007827/sub-01/eeg/sub-01_task-RovingOddball_eeg.bdf ds008014/sub-087/eeg/sub-087_task-tp_eeg.bdf
ds008161/sub-03/eeg/sub-03_task-motor_run-1_eeg.bdf ds009134/sub-01/eeg/sub-01_task-detection_eeg.bdf""".split()

def fetch(job):
    folder, key = job
    path = os.path.join(folder, key.split("/")[0], os.path.basename(key))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for name, to in ((key, path), (re.sub(r"_eeg\.\w+$", "_events.tsv", key), re.sub(r"_eeg\.\w+$", "_events.tsv", path))):
        if not os.path.exists(to):
            part = ask(BUCKET + urllib.parse.quote(name), Range=f"bytes=0-{MOST - 1}")
            with open(to, "wb") as f: f.write(part)
    return path

def onsets(path):
    with open(re.sub(r"_eeg\.\w+$", "_events.tsv", path), encoding="utf-8-sig", errors="replace") as f: rows = list(csv.DictReader(f, delimiter="\t", quoting=3))
    out = []
    for r in rows:
        try: out.append(float(r["onset"]))
        except (KeyError, TypeError, ValueError): pass
    return np.array(out)

def compare(path):
    import bleeg, mne
    warnings.simplefilter("ignore")
    name = path.split("/")[-2]
    try: rec = bleeg.open(path, events=False)
    except bleeg.EegError as e: return name, None, e.message
    fs, notes = rec.trigger.rate, rec.notes()
    if len(rec.signals) < len(rec.channels) and any(rec._notes_in(part, False) for part in rec._pieces()): return name, None, "holds annotations, which come first"
    raw = (mne.io.read_raw_bdf if path.endswith("bdf") else mne.io.read_raw_edf)(path, verbose="error", infer_types=False, stim_channel=None)
    if abs(raw.info["sfreq"] - fs) > 1e-6 * fs or raw.ch_names.count(rec.trigger.label) != 1: return name, None, ""
    x = rec.samples([rec.trigger.index]).data[0]
    # A scale on which 0 falls between two steps. The lower 16 bits are the inputs.
    step = np.diff(np.unique(x)).min(initial=1e9)
    x = np.rint(np.where((x < 0) & (x >= -step * 1.001), 0, x)).astype(np.int64) & 0xFFFF
    on = int(np.bitwise_and.reduce(x))
    x -= on & 0xFF00
    # A wrong number for one sample while several inputs switch. MNE takes it for an event.
    for i in np.flatnonzero(np.diff(x)) + 1:
        if i + 1 < len(x) and x[i] and x[i + 1] and x[i] != x[i + 1] and x[i] != x[i - 1]: x[i] = x[i - 1]
    held = on == 0 and x.min() > 0
    stim = mne.io.RawArray(x[None].astype(float), mne.create_info(["S"], fs, "stim"), verbose="error")
    theirs = {(int(s), str(c)) for s, _, c in mne.find_events(stim, "S", shortest_event=1, consecutive=True if held else "increasing", verbose="error")}
    ours = {(round(n.at * fs), n.text) for n in notes}
    table = onsets(path)
    near = lambda s: len(table) and np.abs(table - s / fs).min() < 2.5 / fs + 0.002
    more = {(s, c) for s, c in ours - theirs}
    odd = [s for s, _ in more if not near(s) and not (x[s] < x[s - 1] and x[s] & ~x[s - 1])]
    end = rec.seconds
    # The tables of some datasets count from elsewhere or hold other events, so this is only shown.
    inside = table[table < end]
    said = sum(np.abs(np.array([s for s, _ in ours]) / fs - t).min() < 2.5 / fs + 0.002 for t in inside) if ours else 0
    return name, not (theirs - ours or odd), f"{len(ours)} events{', codes stay' if held else ''}; MNE {len(theirs)}, only bleeg {len(more)}, only MNE {len(theirs - ours)}; {said} of the {len(inside)} in the table"

if __name__ == "__main__":
    with ThreadPoolExecutor(16) as pool: paths = list(pool.map(fetch, [(sys.argv[1], f) for f in FILES]))
    with ProcessPoolExecutor(4) as pool: got = list(pool.map(compare, paths))
    for name, good, what in got: print(f"{'ok ' if good else '-  ' if good is None else 'BAD'} {name}: {what or 'several sample rates or labels, left out'}")
    sys.exit(int(any(g[1] is False for g in got)))
