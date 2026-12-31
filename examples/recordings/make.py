"""Cut the example recordings from the public ones. Needs numpy and scipy, and these files in FOLDER (12 to 48 MB each):

  chb05_06.edf                                  https://physionet.org/content/chbmit/1.0.0/chb05/
  SC4001E0-PSG.edf, SC4001EC-Hypnogram.edf      https://physionet.org/content/sleep-edfx/1.0.0/sleep-cassette/
  sub-1010_task-WordPR_eeg.set                  https://openneuro.org/datasets/ds007052 (sub-1010/eeg)

  python make.py FOLDER

The header is written anew, so nothing about the person or the day comes along.
"""
import math
import re
import sys
from pathlib import Path

import numpy as np

folder, here = Path(sys.argv[1]), Path(__file__).parent


def read(path):
    """The channels of an EDF file: name, unit, the four ends of its scale, prefilter, and the stored numbers."""
    d = path.read_bytes()
    ns, records, length = int(d[252:256]), int(d[236:244]), float(d[244:252])
    at, out = 256, []
    fields = []
    for width in (16, 80, 8, 8, 8, 8, 8, 80, 8, 32):
        fields.append([d[at + k * width:at + (k + 1) * width].decode("latin-1").strip() for k in range(ns)])
        at += ns * width
    counts = [int(n) for n in fields[8]]
    raw = np.frombuffer(d, "<i2", offset=at).reshape(records, sum(counts))
    ends = np.cumsum([0, *counts])
    for k in range(ns):
        out.append(dict(name=fields[0][k], unit=fields[2][k], ends=[fields[j][k] for j in (3, 4, 5, 6)], filters=fields[7][k], rate=counts[k] / (length or 1),
                        data=raw[:, ends[k]:ends[k + 1]].ravel()))
    return out, d[at:]


def write(name, channels, notes, record=1):
    """EDF+ without a name, a sex, a birthday, a place or a date."""
    seconds = len(channels[0]["data"]) / channels[0]["rate"]
    records = int(seconds / record)
    texts = []
    for r in range(records):
        t = f"+{r * record}\x14\x14\0"
        for start, length, text in notes:
            if r * record <= start < (r + 1) * record:
                t += f"+{start:.3f}".rstrip("0").rstrip(".") + (f"\x15{length:g}" if length else "") + f"\x14{text}\x14\0"
        texts.append(t.encode())
    room = math.ceil(max(map(len, texts)) / 2)
    ns = len(channels) + 1
    every = [c["name"] for c in channels] + ["EDF Annotations"]
    counts = [round(c["rate"] * record) for c in channels] + [room]
    ends = [c["ends"] for c in channels] + [["-1", "1", "-32768", "32767"]]
    head = f"{'0':<8}{'X X X X':<80}{'Startdate X X X X':<80}01.01.8500.00.00{256 * (ns + 1):<8}{'EDF+C':<44}{records:<8}{record:<8}{ns:<4}"
    for width, column in ((16, every), (80, [""] * ns), (8, [c["unit"] for c in channels] + [""]), *((8, [e[j] for e in ends]) for j in range(4)),
                          (80, [c["filters"] for c in channels] + [""]), (8, counts), (32, [""] * ns)):
        assert all(len(str(v)) <= width for v in column), column
        head += "".join(f"{v:<{width}}" for v in column)
    with open(here / name, "wb") as f:
        f.write(head.encode("ascii"))
        for r in range(records):
            for c, n in zip(channels, counts):
                f.write(c["data"][r * n:(r + 1) * n].astype("<i2").tobytes())
            f.write(texts[r].ljust(2 * room, b"\0"))
    print(name, (here / name).stat().st_size)


def part(channel, start, stop):
    rate = channel["rate"]
    return {**channel, "data": channel["data"][round(start * rate):round(stop * rate)]}


def seizure():
    # Experts marked 417 to 532 s. The stored numbers stay as they are; the last five lines repeat others or leave the usual scheme.
    channels, _ = read(folder / "chb05_06.edf")
    write("seizure.edf", [part({**c, "name": "EEG " + c["name"]}, 387, 567) for c in channels[:18]], [(30, 115, "Seizure")])


def sleep():
    # From five minutes before falling asleep to the end of the first dream sleep. The stored numbers stay as they are.
    start, stop = 30330, 36870
    names = {"W": "Awake", "1": "Sleep stage 1", "2": "Sleep stage 2", "3": "Sleep stage 3", "4": "Sleep stage 4", "R": "REM sleep"}
    channels, _ = read(folder / "SC4001E0-PSG.edf")
    _, stages = read(folder / "SC4001EC-Hypnogram.edf")
    notes = []
    for a, n, text in re.findall(rb"\+([\d.]+)\x15([\d.]+)\x14Sleep stage (\w)\x14", stages):
        a, b = max(float(a), start), min(float(a) + float(n), stop)
        if b > a:
            notes.append((a - start, b - a, names[text.decode()]))
    write("sleep.edf", [part(c, start, stop) for c in channels[:3]], notes, record=30)


def words():
    # 200 instead of 500 samples a second, without drifts below 0.05 Hz, against the mean of TP9 and TP10 behind the ears.
    from scipy.io import loadmat
    from scipy.signal import butter, resample_poly, sosfiltfilt

    eeg = loadmat(folder / "sub-1010_task-WordPR_eeg.set", simplify_cells=True)
    eeg = eeg.get("EEG", eeg)
    names = [c["labels"] for c in eeg["chanlocs"]]
    x = dict(zip(names, np.asarray(eeg["data"], float)))
    behind = (x["TP9"] + x["TP10"]) / 2
    lines = {f"EEG {n.replace('FP', 'Fp')}": x[n] - behind for n in "FP1 FP2 F7 F3 Fz F4 F8 C3 Cz C4 CPz P7 P3 Pz P4 P8 O1 Oz O2".split()}
    lines |= {"EOG left-right": x["HEOG L"] - x["HEOG R"], "EOG below": x["VEOG L"] - behind}
    kinds = {"11": "First word", "12": "First word", "21": "Word that fits", "22": "Word that doesn't fit"}
    notes = [((e["latency"] - 1) / 500, 0, kinds[str(e["type"])[:2]]) for e in eeg["event"] if re.fullmatch(r"[12][12][12]", str(e["type"]))]
    start = math.floor(notes[0][0]) - 5
    stop = min(math.ceil(notes[-1][0]) + 5, len(behind) // 500)
    out = []
    for name, v in lines.items():
        v = resample_poly(sosfiltfilt(butter(2, 0.05, "high", fs=500, output="sos"), v), 2, 5)[start * 200:stop * 200]
        top = math.ceil(np.abs(v).max())
        out.append(dict(name=name, unit="uV", ends=[str(-top), str(top), "-32767", "32767"], filters="HP:0.05Hz", rate=200, data=np.round(v / top * 32767).astype("<i2")))
    write("words.edf", out, [(a - start, n, text) for a, n, text in notes])


for make in (seizure, sleep, words):
    make()
