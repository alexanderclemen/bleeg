"""Fetch the nights from which `bleeg sleep` learned and those on which it is judged, as tables of numbers.

    python3 tests/sleep_nights.py build/bleeg FOLDER [HOW_MANY_OF_EACH]
    build/tools learn FOLDER/learn core/src/sleep_weights.blood
    build/tools judge FOLDER/test

Everything comes from public buckets: HMC (PhysioNet, CC BY 4.0), BOAS (OpenNeuro ds005555, CC0) and Sleep-EDF (PhysioNet, ODC-BY 1.0), 40 GB in all, of
which each recording is deleted once it was measured. Every fourth person of the first two is kept for judging, and all of the third. Needs only Python and curl.
"""
import csv
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

PHYSIONET, OPENNEURO = "https://physionet-open.s3.amazonaws.com/", "https://s3.amazonaws.com/openneuro.org/ds005555/"
tool, folder = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
most = int(sys.argv[3]) if len(sys.argv) > 3 else 1000
for part in ("learn", "test"): os.makedirs(os.path.join(folder, part), exist_ok=True)


def fetch(url, to=None):
    return subprocess.run(["curl", "-sf", "--retry", "3", "--globoff", url, *(["-o", to] if to else [])], check=True, capture_output=True).stdout.decode("latin1")


def bleeg(*a): return subprocess.run([tool, *a], check=True, capture_output=True, text=True).stdout


def night(name, part, url, stages, channels, eyes, chin):
    """`stages` are numbers by epoch, and the others functions of the channels there are."""
    to, raw = os.path.join(folder, part, name + ".csv"), os.path.join(folder, name + ".edf")
    if os.path.exists(to): return
    fetch(url, raw)
    try:
        there = [line.split("\t")[1] for line in bleeg("info", raw).split("\n") if re.match(r"\d+\t", line)]
        bleeg("sleep", raw, to + ".part.csv", "--numbers", "--channels", ",".join(channels(there)), "--eog", ",".join(eyes(there)) or "none", "--emg", ",".join(chin(there)) or "none")
        asleep = [e for e, s in stages.items() if s > 0]
        # Sleep-EDF has whole days.
        first, last = (min(asleep) - 60, max(asleep) + 60) if name.startswith("sedf") else (0, 1e9)
        with open(to + ".part.csv", encoding="utf-8") as f, open(to + ".part", "w", encoding="utf-8") as out:
            for line in f:
                channel, kind, epoch, _, rest = (line.rstrip("\n") + ",").split(",", 4)
                if first <= int(epoch) <= last: out.write(",".join([channel, kind, epoch, str(stages.get(int(epoch), -1)), rest]).rstrip(",") + "\n")
        os.replace(to + ".part", to)
    finally:
        for f in (raw, to + ".part.csv"):
            if os.path.exists(f): os.remove(f)


def hmc(k):
    base, code, stages = f"{PHYSIONET}hmc-sleep-staging/1.0.0/recordings/SN{k:03d}", {"W": 0, "N1": 1, "N2": 2, "N3": 3, "R": 4}, {}
    for line in fetch(base + "_sleepscoring.txt").split("\n"):
        p = [x.strip() for x in line.split(",")]
        if len(p) > 4 and p[4].startswith("Sleep stage") and p[4].split()[-1] in code: stages[round(float(p[2]) / 30)] = code[p[4].split()[-1]]
    night(f"hmc_SN{k:03d}", "learn" if k % 4 else "test", base + ".edf", stages, lambda c: ["EEG F4-M1", "EEG C4-M1", "EEG O2-M1", "EEG C3-M2"], lambda c: ["EOG E1-M2", "EOG E2-M2"], lambda c: ["EMG chin"])


def boas(k, person):
    base = f"{OPENNEURO}sub-{k}/eeg/sub-{k}_task-Sleep_acq-psg_"
    stages = {round(float(r["onset"]) / 30): int(r["stage_hum"]) for r in csv.DictReader(fetch(base + "events.tsv").split("\n"), delimiter="\t") if r["stage_hum"] in "01234"}
    night(f"boas_{k:03d}", "learn" if person % 4 else "test", base + "eeg.edf", stages, lambda c: [x for x in c if re.match("PSG_[FCO][1-4]$", x)], lambda c: [x for x in c if "EOG" in x][:2], lambda c: [x for x in c if "EMG" in x][:1])


def sleep_edf(key):
    name, code, stages = key.split("/")[-1][:7], {"W": 0, "1": 1, "2": 2, "3": 3, "4": 3, "R": 4}, {}
    scored = os.path.join(folder, name + "-stages.edf")
    fetch(PHYSIONET + key, scored)
    for line in bleeg("notes", scored).split("\n"):
        p = line.split("\t")
        if len(p) == 3 and p[2].split()[-1] in code and abs(float(p[0]) / 30 - round(float(p[0]) / 30)) < .03:
            for e in range(int(float(p[1]) / 30)): stages[round(float(p[0]) / 30) + e] = code[p[2].split()[-1]]
    os.remove(scored)
    night("sedf_" + name, "test", f"{PHYSIONET}{key.rsplit('/', 1)[0]}/{name}0-PSG.edf", stages, lambda c: ["EEG Fpz-Cz", "EEG Pz-Oz"], lambda c: ["EOG horizontal"], lambda c: [])


people = {int(r["participant_id"][4:]): int(r["pid"]) for r in csv.DictReader(fetch(OPENNEURO + "participants.tsv").split("\n"), delimiter="\t")}
keys = re.findall(r"<Key>(sleep-edfx[^<]*Hypnogram.edf)", fetch(PHYSIONET + "?list-type=2&prefix=sleep-edfx/1.0.0/sleep-cassette/&max-keys=1000"))
jobs = [(hmc, k) for k in [int(x) for x in re.findall(r"SN(\d+)\b", fetch(PHYSIONET + "hmc-sleep-staging/1.0.0/RECORDS"))][:most]] + [(boas, k, p) for k, p in sorted(people.items())[:most]] + [(sleep_edf, k) for k in keys[::2][:most]]


def one(job):
    try: job[0](*job[1:])
    except Exception as e: print(job[1:], repr(e)[:300], flush=True)


with ThreadPoolExecutor(6) as pool: list(pool.map(one, jobs))
