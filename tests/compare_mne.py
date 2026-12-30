"""Check references and montages against MNE.

    pip install mne
    python3 tests/compare_mne.py build/bleeg FILE     a recording with single electrodes, such as S001R04.edf from
                                                      https://physionet.org/content/eegmmidb/1.0.0/
"""
import os, subprocess, sys, tempfile
import mne, numpy as np

tool, path = sys.argv[1:]
mne.set_log_level("ERROR")
raw = mne.io.read_raw_edf(path, preload=True)
raw.rename_channels(lambda n: n.rstrip("."))
fs, bad = raw.info["sfreq"], 0

def table(*options):
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "out.csv")
        subprocess.run([tool, "csv", path, out, "--from", "10", "--seconds", "20", *options], check=True)
        with open(out, encoding="utf-8") as f: names = [n.split(" (")[0] for n in f.readline().strip().split(",")[1:]]
        return names, np.loadtxt(out, delimiter=",", skiprows=1)[:, 1:].T

def check(what, options, other):
    global bad
    names, got = table(*options)
    want = other(names).get_data(start=int(10 * fs), stop=int(30 * fs)) * 1e6
    worst = np.abs(got - want).max()
    bad += worst > 1e-6
    print(f"{'ok ' if worst <= 1e-6 else 'BAD'} {what}: {len(names)} lines, largest difference {worst:.0e} µV")

def bipolar(names):
    a, b = zip(*(n.split("-") for n in names))
    find = {c.upper(): c for c in raw.ch_names}
    return mne.set_bipolar_reference(raw, [find[x.upper()] for x in a], [find[x.upper()] for x in b], ch_name=list(names), drop_refs=False).pick(list(names))

check("average reference", ["--reference", "average"], lambda _: raw.copy().set_eeg_reference("average"))
check("against Cz", ["--reference", "Cz"], lambda _: raw.copy().set_eeg_reference(["Cz"]))
check("against T9 and T10", ["--reference", "T9+T10"], lambda _: raw.copy().set_eeg_reference(["T9", "T10"]))
check("longitudinal montage", ["--montage", "longitudinal"], bipolar)
check("transverse montage", ["--montage", "transverse"], bipolar)
sys.exit(bad > 0)
