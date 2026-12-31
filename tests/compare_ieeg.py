"""Check contacts inside the skull against MNE and SciPy: montage along the electrodes, average, several notches, band power.

    pip install mne scipy
    python3 tests/compare_ieeg.py build/bleeg HEADER.vhdr [BAD,BAD]     such as spatialpattern run 1 of sub-p11, ses-nyuecog01
                                                                        from https://openneuro.org/datasets/ds004194
"""
import os, re, subprocess, sys, tempfile
import mne, numpy as np
from scipy import signal

tool, path, out_ = (*sys.argv[1:], "")[:3]
mne.set_log_level("ERROR")
raw = mne.io.read_raw_brainvision(path, preload=True)
kinds = [l.split("\t") for l in subprocess.run([tool, "info", path], capture_output=True, text=True, check=True).stdout.splitlines() if re.match(r"\d+\t", l)]
inside = [r[1] for r in kinds if r[2] == "contact"]
raw.pick(inside)
fs, bad = raw.info["sfreq"], 0
volts = raw.get_data() * 1e6
gone = [b for b in out_.split(",") if b]
kept = [i for i, n in enumerate(inside) if n not in gone]
mean = volts[kept].mean(0)

def check(what, options, want, most=1e-6, unit="µV"):
    """`want` gives for a line's name what it should be, in µV or dB."""
    global bad
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "out.csv")
        subprocess.run([tool, "csv", path, out, *options], check=True)
        with open(out, encoding="utf-8") as f: names = [n.split(" (")[0] for n in f.readline().strip().split(",")[1:]]
        got = np.loadtxt(out, delimiter=",", skiprows=1)[:, 1:].T
    worst = max(np.abs(g - want(n)).max() for g, n in zip(got, names) if n in inside or "-" in n)
    bad += not worst <= most
    print(f"{'ok ' if worst <= most else 'BAD'} {what}: {len(names)} lines, largest difference {worst:.0e} {unit}")

row = dict(zip(inside, volts))
def pair(name):
    a, b = name.split("-")
    return row[a] - row[b]
def mne_pairs():
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "o.csv")
        subprocess.run([tool, "csv", path, out, "--montage", "shafts", "--seconds", "1"], check=True)
        with open(out, encoding="utf-8") as f: names = [n.split(" (")[0] for n in f.readline().strip().split(",")[1:]]
    a, b = zip(*(n.split("-") for n in names))
    r = mne.set_bipolar_reference(raw, list(a), list(b), ch_name=names, drop_refs=False)
    return dict(zip(names, r.get_data(names) * 1e6))

def notched(x, *hums):
    for hz in hums:
        b, a = signal.iirnotch(hz, 30, fs)
        x = signal.filtfilt(b, a, x, padlen=int(fs))
    return x

def power(x, low, high):
    """The definition, step by step: shift every part of the band to 0 Hz, low-pass, square, average the decibels."""
    parts = max(1, round((high - low) / 10))
    width, t, total = (high - low) / parts, np.arange(len(x)) / fs, 0
    sos = signal.butter(4, width / 2, fs=fs, output="sos")
    for k in range(parts):
        z = (x - x.mean()) * np.exp(2j * np.pi * (low + (k + .5) * width) * t)
        z = signal.sosfiltfilt(sos, z.real, padlen=int(fs)) + 1j * signal.sosfiltfilt(sos, z.imag, padlen=int(fs))
        total = total + 10 * np.log10(2 * np.abs(z) ** 2 + 1e-12)
    return total / parts

pairs = mne_pairs()
check("along each electrode", ["--montage", "shafts"], pairs.get)
if gone: raw.info["bads"] = gone
average = dict(zip(inside, raw.copy().set_eeg_reference("average", ch_type=raw.get_channel_types()[0]).get_data() * 1e6))
leave = ["--bad", out_] if gone else []
check("average of all contacts" + (f" without {out_}" if gone else ""), ["--reference", "average", *leave], average.get)
check("notches at 60, 120 and 180 Hz", ["--notch", "60,120,180", "--channels", ",".join(inside[:8])], lambda n: notched(row[n], 60, 120, 180))
check("high gamma, 70 to 150 Hz", ["--power", "70:150", "--reference", "average", *leave], lambda n: power(row[n] - mean, 70, 150), unit="dB")
check("beta, 13 to 30 Hz", ["--power", "13:30", "--montage", "shafts"], lambda n: power(pairs[n], 13, 30), unit="dB")

# Another way to the same thing, with sharper filters and the envelope from a Hilbert transform.
def hilbert(x):
    return np.mean([20 * np.log10(np.abs(signal.hilbert(mne.filter.filter_data(x, fs, f, f + 10, l_trans_bandwidth=3, h_trans_bandwidth=3, verbose=False)))) - 10 * np.log10(2) for f in range(70, 150, 10)], 0)
edge, smooth = int(2 * fs), np.ones(int(fs / 10)) / int(fs / 10)
r = [np.corrcoef(np.convolve(power(x, 70, 150), smooth, "same")[edge:-edge], np.convolve(hilbert(x), smooth, "same")[edge:-edge])[0, 1] for x in volts[kept[:20]] - mean]
print(f"    high gamma from MNE's filters and a Hilbert transform instead: correlation {min(r):.3f} to {max(r):.3f}")
sys.exit(int(bad > 0))
