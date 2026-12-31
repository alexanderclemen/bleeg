"""Copies as BrainVision: does MNE read from them what bleeg and MNE read from the recording itself?

    python tests/compare_keep.py S001R04.edf build/bleeg

Takes run 4 of a subject of the EEG Motor Movement/Imagery Dataset and the EEGLAB files of these tests. Copies hold 32-bit floats, so they may differ in
the seventh digit. Exits with 1 when samples, names, times, annotations or pauses differ.
"""
import glob, os, shutil, subprocess, sys, tempfile, warnings
import mne, numpy as np
import bleeg

source, tool = map(os.path.abspath, sys.argv[1:3])
sets = [os.path.join(os.path.dirname(os.path.abspath(__file__)), "eeglab", n) for n in ("five.set", "packed.set", "beside.set")]
os.chdir(tempfile.mkdtemp())
warnings.simplefilter("ignore")
mne.set_log_level("ERROR")
shutil.copy(source, "own.edf")
wrong = 0

def check(what, off, most=0):
    global wrong
    wrong += not off <= most
    print(f"{'ok ' if off <= most else 'BAD'} {what}: {off:.2g}")

def run(*a): return subprocess.run([tool, *map(str, a)], check=True, capture_output=True, encoding="utf-8")
def far(a, b): return float(np.abs(a - b).max() / np.abs(b).max()) if a.shape == b.shape else np.inf
def read(name): return mne.io.read_raw_brainvision(name, preload=True)
def same(a, b):
    """How far the samples of two copies are apart, and infinitely far when their other files differ."""
    texts = [[open(n + e, "rb").read().replace(n.encode() + b".", b"x.") for e in (".vhdr", ".vmrk")] for n in (a, b)]
    return far(*(np.fromfile(n + ".eeg", "<f4") for n in (a, b))) if texts[0] == texts[1] else np.inf
def marks(raw): return [(o, d, t) for o, d, t in zip(raw.annotations.onset, raw.annotations.duration, raw.annotations.description) if t != "New Segment/"]

rec, raw = bleeg.open("own.edf"), mne.io.read_raw_edf("own.edf", preload=True)
run("save", "own.edf", "a.vhdr"); rec.save("b.vhdr"); a = read("a.vhdr")
check("everything, samples", far(a.get_data(), raw.get_data()), 1e-7)
check("  names", a.ch_names != rec.samples().labels and a.ch_names != [c.name for c in rec.signals])
check("  date", abs((a.info["meas_date"] - raw.info["meas_date"]).total_seconds()))
got, own = marks(a), rec.notes()
check("  annotations", len(got) != len(own) or any(t != "Comment/" + n.text for (_, _, t), n in zip(got, own)))
check("  their times, in samples", max(max(abs(o - n.at), abs(d - n.lasts)) for (o, d, _), n in zip(got, own)) * rec.signals[0].rate, 0.51)
check("  command line and Python", same("a", "b"))

some = dict(low=1, high=40, notch=50, reference="average")
run("save", "own.edf", "a.vhdr", "--from", 10, "--seconds", 70, "--channels", "C3,C4,Cz-Pz", "--low", 1, "--high", 40, "--notch", 50, "--reference", "average")
rec.save("b.vhdr", ["C3", "C4", "Cz-Pz"], 10, 80, **some)
check("a filtered part, samples", far(read("a.vhdr").get_data() * 1e6, rec.samples(["C3", "C4", "Cz-Pz"], 10, 80, **some).data), 1e-6)
check("  command line and Python", same("a", "b"), 1e-6)
check("  time", abs((read("a.vhdr").info["meas_date"] - raw.info["meas_date"]).total_seconds() - 10))

# Without components: the copy as EDF rounds to the steps of the file.
run("ica", "own.edf", "c.edf", "--remove", "1,3", "--components", 15); run("ica", "own.edf", "c.vhdr", "--remove", "1,3", "--components", 15)
step = max(1e-6, np.abs(mne.io.read_raw_edf("c.edf", preload=True).get_data() - read("c.vhdr").get_data()).max() * 1e6)
check("without components, against the EDF copy, in µV", step, 0.51)
ica = rec.ica(components=15); rec.save("d.vhdr", without=(ica, [0, 2]))
check("  command line and Python", far(read("c.vhdr").get_data(), read("d.vhdr").get_data()), 1e-6)
run("repair", "own.edf", "e.edf", "--bad", "Cz,F3"); run("repair", "own.edf", "e.vhdr", "--bad", "Cz,F3")
check("repaired, against the EDF copy, in µV", np.abs(mne.io.read_raw_edf("e.edf", preload=True).get_data() - read("e.vhdr").get_data()).max() * 1e6, 0.51)

# A copy of a copy with pauses, one of which has no known length, and marks of several kinds.
run("save", "own.edf", "f.vhdr", "--seconds", 60)
text = open("f.vmrk", encoding="utf-8", newline="").read().split("Mk2=")[0]
open("f.vmrk", "w", encoding="utf-8", newline="").write(text + "Mk2=New Segment,,1601,1,0,20090812161525000000\r\nMk3=Stimulus,S  1,1700,1,0\r\nMk4=Bad Interval,a\\1 b,2000,320,0\r\nMk5=New Segment,,4801,1,0\r\nMk6=Comment,Wört,4900,1,0\r\n")
f = bleeg.open("f.vhdr"); f.save("g.vhdr"); run("save", "f.vhdr", "h.vhdr"); g = bleeg.open("g.vhdr")
check("pauses", len(f.pauses) != 2 or repr(f.pauses) != repr(g.pauses) or f.notes() != g.notes() or (f.date, f.time) != (g.date, g.time))
check("  annotations in MNE", marks(read("f.vhdr")) != marks(read("g.vhdr")) or len(marks(read("g.vhdr"))) != 3)
check("  command line and Python", same("h", "g"))
f.save("g.vhdr", start=20); g = bleeg.open("g.vhdr")
check("  from within", [(p.at, p.lasts) for p in g.pauses if p.lasts == p.lasts] != [] or len(g.pauses) != 1 or f.elapsed(20) != g.elapsed(0) + 0 and g.time == f.time)

for path in sets:
    e = mne.io.read_raw_eeglab(path, preload=True)
    run("save", path, "s.vhdr"); s = read("s.vhdr")
    check(f"{os.path.basename(path)}, samples", far(s.get_data(), e.get_data()), 1e-7)
    # MNE writes the number 7 as "7.0".
    there = [(round(float(o), 6), t.removesuffix(".0")) for o, t in zip(e.annotations.onset, e.annotations.description) if t != "boundary"]
    check("  annotations", [(round(o, 6), t.removeprefix("Comment/")) for o, _, t in marks(s) if t != "Comment/boundary"] != there)

run("clean", "own.edf", "k.vhdr"); run("clean", "own.edf", "l.vhdr", "--keep-date", "--remove-notes")
check("clean, no date", read("k.vhdr").info["meas_date"] is not None)
check("  date and no annotations", read("l.vhdr").info["meas_date"] is None or len(marks(read("l.vhdr"))))
sys.exit(1 if wrong else 0)
