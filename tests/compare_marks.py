"""Stretches marked as bad: do bleeg and MNE leave out the same?

    python tests/compare_marks.py S001R04.edf build/bleeg

Takes run 4 of a subject of the EEG Motor Movement/Imagery Dataset and marks 12 stretches, some as short as a sample or with an end that falls on an
epoch's. Exits with 1 when the epochs kept, their mean, the spectra or the mean of the samples for an ICA differ.
"""
import csv, os, shutil, subprocess, sys, tempfile, warnings
import mne, numpy as np
from scipy.signal import welch
import bleeg

source, tool = map(os.path.abspath, sys.argv[1:3])
os.chdir(tempfile.mkdtemp())
warnings.simplefilter("ignore")
path, wrong = "sub-1_task-x_eeg.edf", 0
shutil.copy(source, path)

def check(what, off, most):
    global wrong
    wrong += not off <= most
    print(f"{'ok ' if off <= most else 'BAD'} {what}: {off:.2g}")

def table(name):
    with open(name, encoding="utf-8", newline="") as f: return list(csv.reader(f))

rec = bleeg.open(path, events=False)
raw = mne.io.read_raw_edf(path, preload=True, verbose="error")
rate, own, rng = raw.info["sfreq"], rec.notes(), np.random.default_rng(5)
marks = [(round(float(a), 3), round(float(l), 3), t) for a, l, t in zip(rng.uniform(0, 118, 8), rng.uniform(0.1, 6, 8), ["BAD_muscle", "bad", "Bad blink", "BAD"] * 2)]
hit = [n.at for n in own if n.text == "T1"]
# Just before an epoch, on its last sample, a moment inside one, and one past the end.
marks += [(hit[0] - 1.2, 1.0, "BAD_before"), (hit[1] + 0.8, 0.5, "BAD_after"), (hit[2] + 0.1, 0, "BAD_moment"), (124.0, 50.0, "BAD_end")]
with open("sub-1_task-x_events.tsv", "w") as f:
    f.write("onset\tduration\ttrial_type\n" + "".join(f"{n.at}\t{n.lasts}\t{n.text}\n" for n in own) + "".join(f"{a}\t{l}\t{t}\n" for a, l, t in marks))
rec = bleeg.open(path)
raw.set_annotations(mne.Annotations([n.at for n in own] + [m[0] for m in marks], [n.lasts for n in own] + [m[1] for m in marks], [n.text for n in own] + [m[2] for m in marks]))

for text in ("T0", "T1", "T2"):
    # MNE leaves the marked events out of the list as well.
    events, ids = mne.events_from_annotations(raw, regexp=f"^{text}$", verbose="error")
    theirs = mne.Epochs(raw, events, ids, -0.2, 0.8, baseline=(None, 0), preload=True, verbose="error")
    ours = rec.epochs(text)
    kept = set(theirs.events[:, 0].tolist()) ^ {round(e.at * rate) for e in ours.kept}
    check(f"{text}: {ours.count} epochs kept, {sum(d.why == 'marked-bad' for d in ours.dropped)} marked", len(kept), 0)
    check(f"{text}: mean in µV", np.abs(theirs.average(picks="all").data * 1e6 - rec.average(text).mean).max(), 1e-9)
    assert rec.epochs(text, skip_bad=False).count > ours.count
    subprocess.run([tool, "average", path, "a.csv", "--events", text], check=True, capture_output=True)
    check(f"{text}: command line", np.abs(np.array(table("a.csv")[1:], float)[:, 1:65].T - rec.average(text).mean).max(), 1e-12)

x, n = rec.samples().data, len(rec.samples().times)
good = np.ones(n, bool)
for a, l, _ in marks: good[np.ceil(a * rate - 1e-6).astype(int) : max(np.ceil((a + l) * rate - 1e-6).astype(int), 0)] = l == 0
edges = np.flatnonzero(np.diff(np.r_[0, good, 0]))
size, sums, count = 640, 0, 0
for a, b in edges.reshape(-1, 2):
    if b - a < size: continue
    k = (b - a - size) // (size // 2) + 1
    sums, count = sums + k * welch(x[:, a:b], rate, "hamming", size, detrend="constant")[1], count + k
ours = rec.spectrum()
check(f"spectrum of {count} segments against SciPy, share", np.abs(ours.power / (sums / count) - 1)[:, 1:].max() if ours.segments == count else np.inf, 1e-9)
subprocess.run([tool, "spectrum", path, "s.csv"], check=True, capture_output=True)
check("spectrum: command line, share", np.abs(np.array(table("s.csv")[1:], float)[:, 1:].T / ours.power - 1).max(), 1e-12)

ica = rec.ica(components=10)
check("mean of what an ICA sees", np.abs(ica.mean - x[:, np.arange(n) % ica.step == 0][:, good[:: ica.step]].mean(1)).max(), 1e-9)
subprocess.run([tool, "ica", path, "i.csv", "--components", "10"], check=True, capture_output=True)
check("ICA: command line", np.abs(np.array([r[5:] for r in table("i.csv")[1:]], float).T - ica.mixing).max(), 1e-6)
sys.exit(int(wrong > 0))
