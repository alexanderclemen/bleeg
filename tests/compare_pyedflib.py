"""Check the command line tool against pyedflib (reading) and scipy (filters).

    pip install numpy scipy pyedflib
    python3 tests/compare_pyedflib.py build/bleeg FILE...

Reads the first six seconds of every channel. Files whose channels have several sample rates are done one rate at a time.
"""
import math, os, subprocess, sys, tempfile
import numpy as np, pyedflib
from scipy import signal

tool, files = sys.argv[1], sys.argv[2:]
UNITS = {"uV": 1, "mV": 1000, "nV": 0.001, "V": 1e6}
bad = 0
with tempfile.TemporaryDirectory() as tmp:
    def table(f, chosen, *more):
        out = os.path.join(tmp, "out.csv")
        subprocess.run([tool, "csv", f, out, "--seconds", str(T), "--channels", ",".join(str(i + 1) for i in chosen), *map(str, more)], check=True)
        return np.atleast_2d(np.loadtxt(out, delimiter=",", skiprows=1, quotechar='"', comments=None, encoding="utf-8"))[:, 1:].T
    for f in files:
        r = pyedflib.EdfReader(f)
        rows = [l.split("\t") for l in subprocess.run([tool, "info", f], check=True, capture_output=True, text=True).stdout.splitlines() if l[:1].isdigit()]
        signals = [x for x in rows if x[2] != "annotations"]
        labels = [x[1] for x in signals] == r.getSignalLabels()
        T = min(6.0, r.getFileDuration())
        span = r.datarecord_duration
        worst = filt = 0.0
        rates = {}
        for k, x in enumerate(signals): rates.setdefault(float(x[4]), []).append(k)
        for fs, ks in rates.items():
            idx = [int(signals[k][0]) - 1 for k in ks]
            unit = [UNITS.get(r.getPhysicalDimension(k).strip(), 1) for k in ks]
            for k, u, got in zip(ks, unit, table(f, idx)):
                lsb = abs((r.getPhysicalMaximum(k) - r.getPhysicalMinimum(k)) / (r.getDigitalMaximum(k) - r.getDigitalMinimum(k))) * u
                worst = max(worst, np.max(np.abs(r.readSignal(k)[: len(got)] * u - got)) / lsb)
            if fs <= 100: continue
            low, high, notch = 1, 30, 50
            # The tool loads three seconds more than asked for at 1 Hz, in whole records.
            n = int(min(math.ceil((T + 3 / low) / span) + 1, r.datarecords_in_file) * span * fs)
            for k, u, got in zip(ks, unit, table(f, idx, "--low", low, "--high", high, "--notch", notch)):
                if signals[k][2] == "other": continue
                x = r.readSignal(k)[:n] * u
                for b, a in (signal.butter(2, low, "high", fs=fs), signal.butter(2, high, "low", fs=fs), signal.iirnotch(notch, 30, fs=fs)):
                    x = signal.filtfilt(b, a, x, padlen=min(len(x) - 1, math.ceil(fs)))
                filt = max(filt, np.max(np.abs(x[: len(got)] - got)) / (np.std(x) + 1e-9))
        at, _, text = r.readAnnotations()
        mine = [l.split("\t") for l in subprocess.run([tool, "notes", f], check=True, capture_output=True, text=True).stdout.splitlines()]
        notes = len(at) == len(mine) and all(abs(float(m[0]) - t) < 1e-3 and m[2] == s for m, t, s in zip(mine, at, text))
        ok = labels and notes and worst < 1e-3 and filt < 1e-6
        bad += not ok
        print(f"{'ok ' if ok else 'BAD'} {os.path.basename(f)}: {len(signals)} channels, {len(mine)} annotations; largest difference {worst:.1e} of a digital step, filtered {filt:.1e} of the signal's spread")
sys.exit(bad > 0)
