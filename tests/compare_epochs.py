"""Check epochs and averages against MNE.

    pip install mne
    python3 tests/compare_epochs.py build/bleeg FILE     a recording with the annotations T1 and T2, such as S001R04.edf
                                                         from https://physionet.org/content/eegmmidb/1.0.0/
"""
import csv, os, subprocess, sys, tempfile, time
import mne, numpy as np
from scipy.signal import butter, filtfilt
from scipy.stats import sem

tool, path = sys.argv[1:]
mne.set_log_level("ERROR")
raw = mne.io.read_raw_edf(path, preload=True)
fs, bad = raw.info["sfreq"], 0
events, ids = mne.events_from_annotations(raw)

def run(command, *options):
    """The table as text columns, the numbers, and what the tool said."""
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "out.csv")
        said = subprocess.run([tool, command, path, out, *options], check=True, stderr=subprocess.PIPE, encoding="utf-8").stderr.strip()
        with open(out, encoding="utf-8", newline="") as f: rows = list(csv.reader(f))
        text = rows[0].index("seconds")
        return [r[:text] for r in rows[1:]], np.array([[float(x or "nan") for x in r[text:]] for r in rows[1:]]), said

def filtered(low, high):
    """The tool's filters: Butterworth of second order, forwards and backwards, one after the other."""
    x = raw.get_data()
    for hz, kind in ((low, "highpass"), (high, "lowpass")):
        if hz: x = filtfilt(*butter(2, hz, kind, fs=fs), x, padtype="odd", padlen=int(np.ceil(fs)))
    return mne.io.RawArray(x, raw.info, first_samp=raw.first_samp)

def check(what, limit, names=("T1", "T2"), before=0.2, after=0.8, baseline=None, reject=0, low=0, high=0):
    global bad
    options = ["--events", ",".join(names), "--before", str(before), "--after", str(after), "--baseline", f"{baseline[0]}:{baseline[1]}" if baseline else "none"]
    for name, x in (("--reject", reject), ("--low", low), ("--high", high)):
        if x: options += [name, str(x)]
    want = mne.Epochs(filtered(low, high) if low or high else raw, events, {n: ids[n] for n in names}, -before, after, baseline, reject=dict(eeg=reject * 1e-6) if reject else None, preload=True)
    size, lines = len(want.times), len(raw.ch_names)
    text, got, _ = run("epochs", *options)
    cut = got[:, 1:].reshape(-1, size, lines).transpose(0, 2, 1)
    # Epoch by epoch: the same events in the same order, so the same ones were dropped.
    named = [{v: k for k, v in ids.items()}[e] for e in want.events[:, 2]]
    same = cut.shape == want.get_data().shape and [t[1] for t in text[::size]] == named and np.abs(got[:size, 0] - want.times).max() < 1e-12
    worst = np.abs(cut - want.get_data() * 1e6).max() if same else np.inf
    text, got, said = run("average", *options)
    for name in names:
        here = got[[len(names) == 1 or t[0] == name for t in text]]
        same &= f"{name}: {len(want[name])} epoch{"" if len(want[name]) == 1 else "s"} kept, {(events[:, 2] == ids[name]).sum() - len(want[name])} dropped" in said
        n = len(want[name])
        same &= here.shape == ((size, 1 + 2 * lines) if n else (0, 1 + 2 * lines))
        if not same or not n: continue
        worst = max(worst, np.abs(here[:, 1:1 + lines].T - want[name].average(picks="all").data * 1e6).max())
        # MNE's own standard error divides by n where SciPy's divides by n - 1. One epoch has none.
        error = here[:, 1 + lines:].T
        if n == 1:
            same &= bool(np.isnan(error).all())
            continue
        worst = max(worst, np.abs(error - sem(want[name].get_data() * 1e6, axis=0)).max(), np.abs(error - want[name].standard_error(picks="all").data * 1e6 * np.sqrt(n / (n - 1))).max())
    ok = same and worst <= limit
    bad += not ok
    print(f"{'ok ' if ok else 'BAD'} {what}: {len(want)} of {np.isin(events[:, 2], [ids[n] for n in names]).sum()} epochs, largest difference {worst:.0e} µV")

exact = 1e-8
check("no baseline", exact)
check("baseline before the event", exact, baseline=(-0.2, 0))
check("times between samples", exact, before=0.123, after=0.777, baseline=(-0.111, 0.0501))
check("one kind of event", exact, names=("T2",), baseline=(-0.2, 0))
check("long epochs, some outside", exact, before=5, after=6, baseline=(-1, 0))
# Limits halfway between the epochs' own spreads, so that a few, half and most of them go.
spread = np.sort(1e6 * np.ptp(mne.Epochs(raw, events, [ids["T1"], ids["T2"]], -0.2, 0.8, None, preload=True).get_data(), axis=2).max(axis=1))
for k in (2, len(spread) // 2, len(spread) - 2):
    uv = round((spread[k - 1] + spread[k]) / 2, 2)
    check(f"no more than {uv} µV", exact, baseline=(-0.2, 0), reject=uv)
# The tool filters a stretch around the events, not the whole recording, and a high pass still feels a little of what is left out.
check("low pass", exact, high=30, baseline=(-0.2, 0))
check("both filters", 1e-4, low=1, high=30, baseline=(-0.2, 0))
check("both filters and a limit", 1e-4, low=1, high=30, baseline=(-0.2, 0), reject=250)

options = ["--events", "T1,T2", "--low", "1", "--high", "30", "--reject", "250"]
def ours(): subprocess.run([tool, "average", path, os.devnull, *options], check=True, stderr=subprocess.DEVNULL)
def theirs():
    r = mne.io.read_raw_edf(path, preload=True)
    r.filter(1, 30, method="iir", iir_params=dict(order=2, ftype="butter"))
    e = mne.Epochs(r, *mne.events_from_annotations(r), -0.2, 0.8, (-0.2, 0), reject=dict(eeg=250e-6), preload=True)
    for n in ("T1", "T2"): e[n].average(); e[n].standard_error()
def best(f):
    times = []
    for _ in range(5): t = time.perf_counter(); f(); times.append(time.perf_counter() - t)
    return 1000 * min(times)
print(f"reading, filtering and averaging: {best(ours):.0f} ms with a new process and the table written, MNE {best(theirs):.0f} ms once it is loaded")
sys.exit(int(bad > 0))
