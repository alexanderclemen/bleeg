"""Download the recordings of the gallery: python fetch.py FOLDER [ageing sedation seizures faces symmetry oddball errors flicker mice looking]

All ten need about 18 GB. People are the first ones in each database, not the best ones. Of some long BrainVision
recordings only the beginning is fetched; bleeg and MNE both read such a file as a shorter recording.
"""
import os, re, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

NEURO, PHYSIO = "https://s3.amazonaws.com/openneuro.org/", "https://physionet-open.s3.amazonaws.com/"

def text(url): return urllib.request.urlopen(url, timeout=60).read().decode("utf-8-sig")

def get(url, path, most=None):
    """`most` takes only so many bytes from the start."""
    if os.path.exists(path): return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for turn in range(5):
        try:
            ask = urllib.request.Request(urllib.parse.quote(url, safe=":/"), headers={"Range": f"bytes=0-{most - 1}"} if most else {})
            with urllib.request.urlopen(ask, timeout=60) as r, open(path + ".part", "wb") as f:
                want = int(r.headers["Content-Length"])
                while part := r.read(1 << 20): f.write(part)
            if os.path.getsize(path + ".part") != want: raise OSError("cut off")
            return os.rename(path + ".part", path)
        except OSError:
            if turn == 4: raise

def vision(base, most=None): return [(base + e, most if e == ".eeg" else None) for e in (".vhdr", ".vmrk", ".eeg")]
def people(a, b, width=3): return [f"sub-{i:0{width}}" for i in range(a, b)]

def ageing():
    """30 people of each decade from 20 to 70."""
    rows = [l.split("\t") for l in text(NEURO + "ds005385/participants.tsv").splitlines()[1:]]
    yield "ds005385/participants.tsv", None
    for low in range(20, 70, 10):
        for r in [r for r in rows if low <= int(r[2]) < low + 10 + (low == 60)][:30]:
            yield f"ds005385/{r[0]}/ses-1/eeg/{r[0]}_ses-1_task-EyesClosed_acq-pre_eeg.edf", None

def sedation():
    # Number 1037 was never sedated. 100 MB are about 75 seconds of 65 channels.
    for s in (1010, 1016, 1017, 1022, 1024, 1033, 1036, 1045, 1046, 1054, 1055, 1057, 1060, 1061, 1062, 1064, 1067, 1068, 1071, 1074):
        for t in ("awake_acq-EC", "sed_acq-rest_run-1"): yield from vision(f"ds005620/sub-{s}/eeg/sub-{s}_task-{t}_eeg", 100_000_000)

def faces():
    for s in people(2, 20):
        for e in ("eeg.bdf", "events.tsv"): yield f"ds003645/{s}/eeg/{s}_task-FacePerception_run-1_{e}", None

def symmetry():
    for s in people(1, 25): yield f"ds004347/{s}/eeg/{s}_task-jacobsen_eeg.bdf", None

def oddball():
    for s in people(1, 31): yield from vision(f"ds006018/{s}/eeg/{s}_task-visualoddball_eeg")

def errors():
    for s in people(1, 31): yield from vision(f"ds006018/{s}/eeg/{s}_task-flanker_eeg")

def flicker():
    for s in people(1, 13, 2):
        yield from vision(f"ds008081/{s}/eeg/{s}_task-ssvep_eeg", 240_000_000)
        yield f"ds008081/{s}/eeg/{s}_task-ssvep_events.tsv", None

def looking():
    """Inside the skull: the first two runs of everyone who saw these pictures."""
    for s, place in [(1, "umcuiemu01"), (2, "umcuiemu01"), *((i, "nyuecog01") for i in range(5, 12))]:
        for run in (1, 2):
            base = f"ds004194/sub-p{s:02}/ses-{place}/ieeg/sub-p{s:02}_ses-{place}_task-spatialpattern_acq-clinical_run-{run:02}_"
            yield from vision(base + "ieeg")
            for e in ("events", "channels"): yield f"{base}{e}.tsv", None

def mice():
    """The first two of each of the five laboratories."""
    rows = [l.split("\t") for l in text(NEURO + "ds006366/participants.tsv").split("\n")[1:] if l]
    yield "ds006366/participants.tsv", None
    for lab in sorted({r[1].strip() for r in rows}):
        for r in [r for r in rows if r[1].strip() == lab][:2]:
            for e in ("eeg.edf", "events.tsv"): yield f"ds006366/{r[0]}/eeg/{r[0]}_task-sleep_run-1_{e}", None

def seizures():
    """The first recording with a seizure of 20 seconds or more, with 3 minutes before it, of everyone. chb21 is chb01 again."""
    for i in (*range(1, 21), 22, 23, 24):
        name = f"chbmit/1.0.0/chb{i:02}/chb{i:02}-summary.txt"
        yield name, None
        for part in text(PHYSIO + name).split("File Name: ")[1:]:
            at = [int(x) for x in re.findall(r"Seizure.*?Time: *(\d+)", part)]
            if any(a >= 180 and b - a >= 20 for a, b in zip(at[::2], at[1::2])):
                yield f"chbmit/1.0.0/chb{i:02}/{part.split()[0]}", None
                break

ALL = dict(ageing=ageing, sedation=sedation, seizures=seizures, faces=faces, symmetry=symmetry, oddball=oddball, errors=errors, flicker=flicker, mice=mice, looking=looking)

if __name__ == "__main__":
    there = {}
    def one(job):
        name, most = job
        try: get((PHYSIO if name.startswith("chbmit") else NEURO) + name, os.path.join(sys.argv[1], name.replace("chbmit/1.0.0", "chbmit")), most)
        except OSError as e: return f"{name}: {e}"
    for what in sys.argv[2:] or ALL:
        with ThreadPoolExecutor(16) as pool: bad = [b for b in pool.map(one, ALL[what]()) if b]
        print(what, "done" if not bad else "\n  missing " + "\n  missing ".join(bad), flush=True)
