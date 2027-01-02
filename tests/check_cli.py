"""Check what the command line says and does with senseless, missing and misleading options. Needs nothing but Python.

    python3 tests/check_cli.py build/bleeg
"""
import array, csv, math, os, subprocess, sys, tempfile

tool, bad = os.path.abspath(sys.argv[1]), 0
os.chdir(tempfile.mkdtemp())

def run(*a):
    r = subprocess.run([tool, *map(str, a)], capture_output=True, text=True, timeout=60)
    return r.returncode, r.stdout, r.stderr
def check(what, fine, more=""):
    global bad
    bad += not fine
    print(f"{'ok ' if fine else 'BAD'} {what}{'' if fine else f': {more}'}")
def says(want, *a, code=1):
    before = set(os.listdir())
    got = run(*a)
    check(f"bleeg {' '.join(map(str, a))}", got[0] == code and want in got[2] and (code == 0 or set(os.listdir()) == before), got[::2])
def table(name):
    with open(name, encoding="utf-8", newline="") as f: return list(csv.reader(f))

def edf(name, channels, seconds, notes=()):
    """An EDF+ file whose signals are a saw of 100 µV; channels are (label, unit, rate)."""
    width = 400
    tal = lambda k: (f"+{k}\x14\x14\0" + "".join(f"+{at}\x15{lasts}\x14{text}\x14\0" for at, lasts, text in notes if k == 0)).encode().ljust(2 * width, b"\0")
    all_ = [*channels, ("EDF Annotations", "", width)]
    f = lambda v, n: str(v).encode().ljust(n)
    head = f(0, 8) + f("X X X X", 80) + f("Startdate X X X X", 80) + b"01.01.2600.00.00" + f(256 * (1 + len(all_)), 8) + f("EDF+C", 44) + f(seconds, 8) + f(1, 8) + f(len(all_), 4)
    for n, column in ((16, lambda c: c[0]), (80, lambda c: ""), (8, lambda c: c[1]), (8, lambda c: -1000), (8, lambda c: 1000), (8, lambda c: -1000), (8, lambda c: 1000), (80, lambda c: ""), (8, lambda c: c[2]), (32, lambda c: "")):
        head += b"".join(f(column(c), n) for c in all_)
    with open(name, "wb") as out:
        out.write(head)
        for k in range(seconds):
            for _, _, rate in channels: out.write(b"".join(((k * rate + i) * 37 % 100).to_bytes(2, "little", signed=True) for i in range(rate)))
            out.write(tal(k))

assert run("sample", "s.edf")[0] == 0
edf("slow.edf", [("Fpz", "uV", 100), ("Resp", "", 1), ("EMG", "uV", 60)], 20, [(1, 5, "one\nline"), (8, 5, "T1")])
edf("ears.edf", [("Fz", "uV", 100), ("LM", "uV", 100), ("RM", "uV", 100)], 4)

for a in (["--help"], ["help", "bands"], ["bands", "--help"], ["help"]):
    code, out, _ = run(*a)
    check(f"bleeg {' '.join(a)}", code == 0 and "spectrum FILE OUT" in out)
says("no command called foo", "foo", code=2)
says("needs the name of a file", "info", code=2)

# A forgotten name for the result must not become a file called --each-note.
says("needs a name for the result", "bands", "s.edf", "--each-note")
says("the recording comes first", "bands", "--each-note", "s.edf", "out")
says("info doesn't know extra", "info", "s.edf", "extra")
says("notes doesn't know --notes", "notes", "s.edf", "--notes", "s.edf")

says("ends in .svg", "svg", "s.edf", "o.png")
says("ends in .csv", "bands", "s.edf", "o.xlsx")

says("choose either --during or --each-note", "bands", "s.edf", "o", "--during", "Eyes open", "--each-note")
says("--notes needs", "bands", "s.edf", "o", "--notes", "slow.edf")
says("--low (30.0) has to be below --high (10.0)", "csv", "s.edf", "o", "--low", 30, "--high", 10)
says("leaves nothing", "csv", "s.edf", "o", "--low", 128)
says("not filtered with --low, because of too few samples per second: Resp", "svg", "slow.edf", "slow.svg", "--low", 1, code=0)
says("--channels needs a value", "csv", "s.edf", "o", "--channels", "")
says("empty name", "csv", "s.edf", "o", "--channels", "C3,")
says("with a plus", "csv", "s.edf", "o", "--reference", "C3,C4")
says("--seconds has to be above 0", "csv", "s.edf", "o", "--seconds", 0)
says("no sample in this part", "csv", "s.edf", "o", "--from", 1.001, "--seconds", 0.001)
says("--width has to be a whole number between 200 and 20000", "svg", "s.edf", "o", "--width", 10)
says("--components has to be a whole number", "ica", "s.edf", "o.csv", "--components", 2.7)

says("there is no Eyes closed in this part", "bands", "s.edf", "o", "--during", "Eyes closed", "--seconds", 20)
says("there is no Eyes closed in this part", "average", "s.edf", "o", "--events", "Eyes closed", "--from", 40)
says("no annotation says T9; see them with: bleeg notes slow.edf", "average", "s.edf", "o", "--events", "T9", "--notes", "slow.edf")

says("--every is longer", "bands", "s.edf", "o", "--every", 200)
says("the last 20 s are shorter than --every", "bands", "s.edf", "every.csv", "--every", 50, "--channels", "C3", code=0)
check("two rows of 50 s", [r[1:3] for r in table("every.csv")[1:]] == [["0.0", "50.0"], ["50.0", "100.0"]])
says("--segment has to be above 0", "bands", "s.edf", "o", "--segment", 0)
says("too short to tell the bands apart", "bands", "s.edf", "o", "--segment", 0.1)
says("the bands start at", "bands", "slow.edf", "o", "--channels", "Resp")
says("nothing above 30.0 Hz", "bands", "slow.edf", "emg.csv", "--channels", "EMG", code=0)
head, row = table("emg.csv")
check("a band above half the sample rate is empty, not 0", row[9] == row[14] == "" and all(float(x) > 0 for x in row[5:9] + row[10:14]), row)

says("", "bands", "slow.edf", "notes.csv", "--each-note", "--channels", "Fpz", code=0)
rows = table("notes.csv")
check("a text of two lines stays one field", [r[0] for r in rows[1:]] == ["one\nline", "T1"] and {len(r) for r in rows} == {15}, rows)
says("write it with its unit: \"alpha (µV²)\"", "map", "notes.csv", "o.svg", "--column", "alpha")

run("csv", "ears.edf", "ears.csv", "--reference", "ears"), run("csv", "ears.edf", "named.csv", "--reference", "LM+RM")
check("LM and RM are ears", os.path.exists("ears.csv") and table("ears.csv") == table("named.csv"))

edf("trials.edf", [("Cz", "uV", 100)], 30, [(t, 0, "AB"[t % 2]) for t in range(0, 30, 2)] + [(t, 0, "BCA"[t % 3]) for t in range(1, 30, 2)])
says("--window", "trials", "trials.edf", "o", "--events", "A,B")
says("reaches past the epoch", "effect", "trials.edf", "o", "--events", "A,B", "--window", "0.5:0.9")
says("needs two times", "trials", "trials.edf", "o", "--events", "A,B", "--window", "0.5")
says("one annotation or two", "effect", "trials.edf", "o", "--events", "A,B,C", "--window", "0.1:0.2")
says("doesn't know --window", "epochs", "trials.edf", "o", "--events", "A", "--window", "0.1:0.2")
says("two annotations or more", "compare", "trials.edf", "o", "--events", "A")
says("F beyond", "compare", "trials.edf", "three.csv", "--events", "A,B,C", code=0)
says("dropped", "trials", "trials.edf", "t.csv", "--events", "A,B", "--window", "0.1:0.2,0.3:0.4", code=0)
rows = table("t.csv")
check("every event has its row", rows[0] == ["recording", "trial", "event", "at", "dropped", "Cz_0.1_0.2", "Cz_0.3_0.4"] and rows[1][4:] == ["outside", "", ""] and all(r[4] == "" and r[5] and r[6] for r in rows[2:]), rows[:3])
says("kept", "effect", "trials.edf", "e.csv", "--events", "A", "--window", "0.1:0.2", code=0)
check("the size of an effect", len(table("e.csv")) == 2 and len(table("e.csv")[1]) == 13, table("e.csv"))

says("", "timefreq", "trials.edf", "maps.svg", "--events", "A,B", "--frequencies", "8:40", code=0)
import xml.dom.minidom
check("a map for each event, and the scale", len(xml.dom.minidom.parse("maps.svg").getElementsByTagName("image")) == 3)
says("kept", "timefreq", "trials.edf", "maps.csv", "--events", "A", "--frequencies", "8:40", code=0)
rows = table("maps.csv")
check("a row for every moment and frequency", rows[0] == ["event", "seconds", "Hz", "Cz (dB)"] and len(rows) == 1 + 151 * 20 and all(r[3] for r in rows[1:]), rows[:2])
run("timefreq", "trials.edf", "maps2.csv", "--events", "A", "--frequencies", "8:40")
says("no maps of the head", "map", "maps.csv", "o.svg")
says("it needs more people", "group", "o.csv", "maps.csv", "maps2.csv", "--clusters", code=0)
says("has to end in .svg", "timefreq", "trials.edf", "o")
says("are for --events", "timefreq", "trials.edf", "o.svg", "--before", 1)
says("show nothing from 50.0 Hz", "timefreq", "trials.edf", "o.svg", "--frequencies", "8:60")
says("no epoch of A was left", "timefreq", "trials.edf", "o.svg", "--events", "A", "--frequencies", "0.05:8")
says("too short", "timefreq", "trials.edf", "o.svg", "--seconds", 1, "--frequencies", "0.05:0.09")
says("calm part", "timefreq", "trials.edf", "o.svg", "--baseline", "20:90")
says("too close to an end", "timefreq", "trials.edf", "o.svg", "--baseline", "0:1")

says("", "rhythms", "s.edf", "back.csv", "--channels", "O1,Pz,Cz,Fz", "--each-note", code=0)
rows = table("back.csv")
alpha = {(r[0], r[3]): r[rows[0].index("alpha (Hz)")] for r in rows[1:]}
check("alpha stands out with closed eyes", 8 < float(alpha["Eyes closed", next(r[3] for r in rows if "O1" in r[3])]) < 13, alpha)
says("", "map", "back.csv", "back-map.svg", "--column", "slope", code=0)
says("", "rhythms", "s.edf", "back.svg", code=0)
says("above 30.0 Hz", "rhythms", "slow.edf", "o.csv", "--channels", "EMG")
says("2 seconds or longer", "rhythms", "s.edf", "o.csv", "--segment", 1)
says("bend the background", "rhythms", "s.edf", "o.csv", "--low", 5)
says("wider range", "rhythms", "s.edf", "o.csv", "--frequencies", "8:12")
says("has to end in .svg", "rhythms", "s.edf", "o")

says("4 states explain", "microstates", "s.edf", "states.csv", "--each-note", code=0)
rows = table("states.csv")
share = {}
for r in rows[1:]: share[r[0]] = share.get(r[0], 0) + float(r[4])
check("microstates share the time", len(share) > 1 and all(abs(v - 100) < 1e-6 for v in share.values()) and [r[3] for r in rows[1:5]] == list("ABCD"), share)
says("", "microstates", "s.edf", "again.csv", "--maps", "states.csv", "--each-note", code=0)
check("earlier maps give the same states", all(abs(float(a[4]) - float(b[4])) < 1e-6 for a, b in zip(rows[1:], table("again.csv")[1:])))
says("", "microstates", "s.edf", "states.svg", "--states", 5, "--seconds", 60, code=0)
says("", "map", "states.csv", "states-map.svg", code=0)
says("too few to tell patterns", "microstates", "trials.edf", "o.csv")
says("not a table that microstates wrote", "microstates", "s.edf", "o.csv", "--maps", "back.csv")
says("need single electrodes", "microstates", "s.edf", "o.csv", "--montage", "longitudinal")
says("between 2 and 8", "microstates", "s.edf", "o.csv", "--states", 9)
says("too short", "microstates", "s.edf", "o.csv", "--seconds", 1)

edf("two.edf", [("Cz", "uV", 100), ("Pz", "uV", 100)], 50, [(t + 0.3 * (t % 2), 0, "AB"[t % 2]) for t in range(1, 49)])
says("in 100 % (50 is luck, p = 0.01)", "decode", "two.edf", "dec.csv", "--events", "A,B", "--baseline", "none", "--permutations", 100, "--window", "0:0.3", code=0)
rows = table("dec.csv")
check("a row per trial with the right answer", len(rows) > 40 and all(r[0] == r[2] for r in rows[1:]), rows[:4])
says("tell A from B at", "decode", "two.edf", "dec.svg", "--events", "A,B", "--baseline", "none", "--permutations", 100, code=0)
says("tell A from B", "decode", "two.edf", "dec2.csv", "--events", "A,B", "--power", "8:30", "--segment", 0.5, "--permutations", 100, code=0)
check("a row per moment", table("dec2.csv")[0] == ["seconds", "right", "p"] and len(table("dec2.csv")) == 3, table("dec2.csv"))
says("--events A,B", "decode", "two.edf", "o.csv", "--events", "A")
says("ten or more epochs", "decode", "two.edf", "o.csv", "--events", "A,B", "--seconds", 12)
says("has to end in .csv", "decode", "two.edf", "o.svg", "--events", "A,B", "--window", "0:0.3")
says("reaches past the epoch", "decode", "two.edf", "o.csv", "--events", "A,B", "--window", "0:3")
says("less than two waves", "decode", "two.edf", "o.csv", "--events", "A,B", "--power", "2:8", "--segment", 0.5)
says("below half the sample rate", "decode", "two.edf", "o.csv", "--events", "A,B", "--power", "8:60")
says("--low and --high", "decode", "two.edf", "o.csv", "--events", "A,B", "--power", "8:30", "--low", 1)

few = ("--channels", "Fp1,Cz,O1,O2")
says("goes together", "connect", "s.edf", "net.csv", *few, "--permutations", 100, code=0)
rows = table("net.csv")
check("a row for every pair and band", rows[0] == ["band", "from (Hz)", "to (Hz)", "a", "b", "wPLI²", "p", "pieces"] and len(rows) == 1 + 6 * 5 and all(0 < float(r[6]) <= 1 and r[7] == "60" for r in rows[1:]), rows[:3])
run("connect", "s.edf", "net2.csv", *few, "--permutations", 100)
check("and the same again", table("net2.csv") == rows)
says("", "connect", "s.edf", "net.svg", *few, "--each-note", "--measure", "coh", "--bands", "alpha=8:13", code=0)
check("heads as a picture", b"strongest" in open("net.svg", "rb").read() or b"6 pairs" in open("net.svg", "rb").read())
says("two or more channels", "connect", "s.edf", "o.csv", "--channels", "Cz")
says("has to end in .svg", "connect", "s.edf", "o")
says("wpli, imcoh or coh", "connect", "s.edf", "o.csv", "--measure", "plv")
says("too short to show delta", "connect", "s.edf", "o.csv", "--segment", 0.2)
says("fewer than 10", "connect", "s.edf", "o.csv", "--seconds", 8)
says("are for --events", "connect", "s.edf", "o.csv", "--before", 1)
says("cuts its own pieces", "connect", "trials.edf", "o.csv", "--channels", "Cz,Cz", "--events", "A", "--segment", 2)
says("no pair goes together", "connect", "trials.edf", "same.csv", "--channels", "Cz,Cz", "--events", "A", "--bands", "beta=13:30", code=0)

edf("night.edf", [("EEG C4", "uV", 100), ("A1", "uV", 100), ("EOG", "uV", 100), ("EMG chin", "uV", 100), ("slow", "uV", 1)], 1500)
says("eyes: EOG; chin: EMG chin", "sleep", "night.edf", "stages.csv", code=0)
rows = table("stages.csv")
check("a stage for every half minute", rows[0] == ["from", "to", "stage", "W", "N1", "N2", "N3", "R"] and len(rows) == 51 and all(r[2] in rows[0][3:] and abs(sum(map(float, r[3:])) - 1) < .01 for r in rows[1:]), rows[:3])
says("eyes: none; chin: none", "sleep", "night.edf", "stages.edf", "--eog", "none", "--emg", "none", code=0)
check("stages as annotations", run("notes", "stages.edf")[1].splitlines()[0].split("\t")[2].startswith("Sleep stage "))
says("", "bands", "night.edf", "b.csv", "--channels", "EEG C4", "--each-note", "--notes", "stages.edf", code=0)
says("Judged by EEG C4;", "sleep", "night.edf", "stages.svg", "--channels", "EEG C4", code=0)
says("less than 20 minutes", "sleep", "s.edf", "o.csv")
says("has to end in .csv", "sleep", "night.edf", "o")
says("64 samples", "sleep", "night.edf", "o.csv", "--channels", "slow")
says("too few samples per second", "sleep", "night.edf", "o.csv", "--eog", "slow")
says("sleep doesn't know --events", "sleep", "night.edf", "o.csv", "--events", "A")

names = ["LAH1", "LAH2", "LAH3", "LAH4", "F'1", "F'2", "F'3", "F'4", "F'5", "ECG"]
edf("inside.edf", [(n, "uV", 500) for n in names], 10, [(4, 0, "A"), (6, 0, "A")])
check("contacts are known", [l.split("\t")[2] for l in run("info", "inside.edf")[1].splitlines() if l[:1].isdigit() and "\t" in l][:10] == ["contact"] * 9 + ["voltage"], run("info", "inside.edf")[1])
says("", "csv", "inside.edf", "shafts.csv", "--montage", "shafts", "--bad", "LAH2", code=0)
check("pairs along each electrode, without the bad one", [n.split(" ")[0] for n in table("shafts.csv")[0][1:]] == ["LAH3-LAH4", "F'1-F'2", "F'2-F'3", "F'3-F'4", "F'4-F'5"], table("shafts.csv")[0])
says("", "average", "inside.edf", "power.csv", "--events", "A", "--power", "70:150", "--notch", "50,100", code=0)
check("power is in dB", "dB" in ",".join(table("power.csv")[0]), table("power.csv")[0])
says("", "bands", "inside.edf", "own.csv", "--bands", "high=70:150", code=0)
check("a band of one's own", any("high" in n for n in table("own.csv")[0]) and not any("alpha" in n for n in table("own.csv")[0]), table("own.csv")[0])
says("power band needs", "csv", "inside.edf", "o", "--power", "70:400")
says("--power", "csv", "inside.edf", "o", "--power", "150:70")
says("--notch", "csv", "inside.edf", "o", "--notch", ",".join(["50"] * 9))
says("--reject", "average", "inside.edf", "o", "--events", "A", "--power", "70:150", "--reject", 100)
says("no channel", "csv", "inside.edf", "o", "--bad", "Nose")
says("--bands", "bands", "inside.edf", "o", "--bands", "high=70")

edf("long.edf", [("C3", "uV", 200), ("C4", "uV", 200), ("Cz", "uV", 200)], 100)
says("", "measures", "long.edf", "whole.csv", "--length", 10, code=0)
rows = table("whole.csv")
check("a row for every piece", [r[:2] for r in rows[1:]] == [[f"{a}.0", f"{a + 10}.0"] for a in range(0, 100, 10)] and len(rows[0]) == 3 + 57 + 3 * 58 and not os.path.exists("whole.csv.part"), rows[0][:5])
# A run that was stopped in the middle of its fourth row.
lines = open("whole.csv", "rb").read().splitlines(True)
def begun(*how):
    """The first line of the file that a run leaves when its result can't be written."""
    os.mkdir("stop.csv")
    run("measures", "long.edf", "stop.csv", *how)
    os.rmdir("stop.csv")
    return open("stop.csv.part", "rb").read().splitlines(True)
start = begun("--length", 10)
check("the pieces are kept when the result can't be written", start[1:] == lines, start[:1])
open("stop.csv.part", "wb").write(b"".join(start[:5]) + start[5][:40])
says("doesn't know --low", "measures", "long.edf", "o", "--low", 1)
says("other options", "measures", "long.edf", "stop.csv", "--length", 10, "--hum", 60)
says("other options", "measures", "long.edf", "stop.csv", "--length", 10, "--pairs")
says("3 of 10 pieces", "measures", "long.edf", "stop.csv", "--length", 10, code=0)
check("a stopped run goes on to the same result", open("stop.csv", "rb").read() == b"".join(lines) and not os.path.exists("stop.csv.part"))
says("", "measures", "long.edf", "pairs.csv", "--length", 20, "--every", 40, "--pairs", code=0)
check("a row for every pair", [r[0] for r in table("pairs.csv")[1:]] == ["0.0"] * 3 + ["40.0"] * 3 + ["80.0"] * 3, table("pairs.csv")[1][:5])
says("10 seconds", "measures", "long.edf", "o", "--length", 5)
says("shorter than one piece", "measures", "long.edf", "o", "--length", 200)
says("either --tangents or --pairs", "measures", "long.edf", "o", "--tangents", "--pairs")
says("80 samples", "measures", "slow.edf", "o", "--channels", "EMG")
open("fits.csv", "w").write("from,to\n50,55\n")
says("two or more seizures", "foretell", "whole.csv", "o", "--seizures", "fits.csv")
says("--seizures", "foretell", "whole.csv", "o")
says("row per pair", "foretell", "pairs.csv", "o", "--seizures", "fits.csv")
says("no column called from", "foretell", "whole.csv", "o", "--seizures", "t.csv")
says("can't replace", "foretell", "whole.csv", "fits.csv", "--seizures", "fits.csv")
says("60:5", "foretell", "whole.csv", "o", "--seizures", "fits.csv", "--ahead", "5:60")
open("days.csv", "w").write("day,risk,happened\n" + "".join(f"{d},{d % 5},{int(d % 5 == 4)}\n" for d in range(60)))
out = run("score", "days.csv")
check("a forecast that is always right", out[0] == 0 and "events\t12" in out[1] and "score\t1.000" in out[1], out)
says("no column called risk", "score", "whole.csv")
says("with and without", "score", "days.csv", "--apart", 31)
# Tests over people: the numbers of three made-up people can be worked out by hand.
def averages(name, shift, times=(0.0, 0.1, 0.2), events=("a", "b")):
    with open(name, "w") as f:
        f.write("seconds,event,Fz (µV),Fz error (µV),O1 (µV),O1 error (µV)\n")
        for e in events:
            for t in times: f.write(f"{t},{e},{shift + (e == 'a')},9,{shift if e == 'a' else 0},9\n")
def powers(name, value, channels=("Fz", "O1")):
    with open(name, "w") as f: f.write("channel,alpha (µV²)\n" + "".join(f"{c},{value}\n" for c in channels))
for k in (1, 2, 3):
    averages(f"p{k}.csv", k)
    averages(f"q{k}.csv", 2 * k, events=("a",))
    powers(f"b{k}.csv", 10 ** k)
    powers(f"c{k}.csv", 1, ("O1", "Fz", "Cz"))
ps, qs, bs, cs = ([f"{x}{k}.csv" for k in (1, 2, 3)] for x in "pqbc")
says("", "group", "g.csv", *ps, "--events", "a,b", "--window", "0:0.1,0.2:0.2", "--channels", "O1", code=0)
g = table("g.csv")
# The differences are 1, 2 and 3: mean 2, t = 2 / (1 / sqrt(3)) = 3.4641, p = 0.0742.
check("a test over people", len(g) == 3 and g[1][:5] == ["O1 (µV)", "0.0", "0.1", "3", "3"] and abs(float(g[1][5]) - 2) < 1e-9 and abs(float(g[1][12]) - 12 ** .5) < 1e-9 and abs(float(g[1][14]) - .0741799) < 1e-6, g)
says("", "group", "g.csv", *ps, "--against", *qs, "--events", "a", "--window", "0:0.2", "--channels", "Fz,O1", "--together", code=0)
g = table("g.csv")
# (k + 1 + k) / 2 minus (2 k + 1 + 2 k) / 2 is -k.
check("two lists, two channels as one", len(g) == 2 and g[1][0] == "Fz+O1" and g[1][4] == "0" and abs(float(g[1][5]) + 2) < 1e-9, g)
says("", "group", "g.csv", *bs, "--against", *cs[:2], "--separate", "--column", "alpha (µV²)", "--log", code=0)
g = table("g.csv")
# The second group is all the same, so the degrees of freedom after Welch are those of the first.
check("other people, in dB, and channels in another order", [r[0] for r in g[1:]] == ["Fz", "O1"] and g[1][3:5] == ["5", ""] and abs(float(g[1][5]) - 20) < 1e-9 and g[1][13] == "2.0", g)
says("1 cluster of t", "group", "g.csv", *ps, "--events", "a", "--clusters", "--channels", "O1", "--threshold", 1, code=0)
g = table("g.csv")
check("clusters over people", g[0] == ["cluster", "mass", "p", "from", "to", "channels"] and g[1][3:] == ["0.0", "0.2", "O1"], g)
kept = open("p1.csv").read()
says("the name of the result comes first", "group", *ps, "--events", "a,b", "--window", "0:0.1")
says("can't replace", "group", "p1.csv", *ps, "--events", "a,b", "--window", "0:0.1")
check("the tables are still there", open("p1.csv").read() == kept)
averages("late.csv", 1, times=(0.0, 0.1, 0.3))
averages("short.csv", 1, times=(0.0, 0.1))
W = ("--window", "0:0.1")
for want, *a in (("two people or more", "p1.csv"), ("both sides", *ps, "--against", "q1.csv"), ("named twice", "p1.csv", "p2.csv", "p1.csv", *W), ("several events", *ps, *W), ("has no x", *ps, "--events", "x", *W),
                 ("two events against each other", *ps, "--events", "a,b,c", *W), ("either two events or --against", *ps, "--against", *qs, "--events", "a,b", *W), ("--separate is for", *ps, "--separate", "--events", "a", *W),
                 ("same people in the same order", *ps, "--against", "q1.csv", "q2.csv", "--events", "a", *W), ("same moments", "p1.csv", "late.csv", "--events", "a", *W), ("same moments", "p1.csv", "short.csv", "--events", "a", *W),
                 ("say with --window", *ps, "--events", "a"), ("--column is for", *ps, "--events", "a", "--column", "x", *W), ("say with --column", *bs), ("--window is for", *bs, "--column", "alpha (µV²)", *W),
                 ("not every table has the channel Cz", *bs, "--column", "alpha (µV²)", "--channels", "Cz"), ("isn't a table from average, bands", "days.csv", "fits.csv"), ("group doesn't know --low", *ps, "--low", 1)):
    says(want, "group", "o", *a)
says("group needs a name", "group", "--window", "0:0.1", *ps)
# Patterns alike within people: two people whose patterns are opposite.
def pattern(name, values, channels=("Fz", "Cz", "Pz", "O1")):
    with open(name, "w") as f: f.write("channel,alpha (µV²)\n" + "".join(f"{c},{v}\n" for c, v in zip(channels, values)))
pattern("a1.csv", (1, 10, 100, 1000)); pattern("a2.csv", (2000, 200, 20, 2), ("O1", "Pz", "Cz", "Fz"))
pattern("a3.csv", (1000, 100, 10, 1)); pattern("a4.csv", (10, 1000, 100, 10000)); pattern("even.csv", (5, 5, 5, 5))
A, COLUMN = ("a1.csv", "a2.csv", "a3.csv"), ("--column", "alpha (µV²)")
says("same person: mean r 1.00, from 1 with several; different people: -1.00", "alike", "r.csv", *A, "--people", "1,1,2", *COLUMN, code=0)
g = table("r.csv")
check("r of every two tables", [r[:5] for r in g[1:]] == [["a1.csv", "1", "a2.csv", "1", "yes"], ["a1.csv", "1", "a3.csv", "2", "no"], ["a2.csv", "1", "a3.csv", "2", "no"]] and all(abs(float(r[5]) - v) < 1e-9 for r, v in zip(g[1:], (1, -1, -1))), g)
says("different people: 0.80", "alike", "r.csv", "a1.csv", "a4.csv", "--people", "1,2", *COLUMN, code=0)
says("different people: -0.80", "alike", "r.csv", "a3.csv", "a4.csv", "--people", "1,2", *COLUMN, "--against", "even.csv", "even.csv", code=0)
for want, *a in (("3 tables and 2 names", *A, "--people", "1,1", *COLUMN), ("3 tables and 0 names", *A, *COLUMN), ("two tables or more", "a1.csv", "--people", "1", *COLUMN), ("named twice", "a1.csv", "a1.csv", "--people", "1,1", *COLUMN),
                 ("one for each", *A, "--people", "1,1,2", *COLUMN, "--against", "even.csv"), ("no pattern", "a1.csv", "even.csv", "--people", "1,2", *COLUMN), ("three channels or more", *A, "--people", "1,1,2", *COLUMN, "--channels", "Fz,Cz"),
                 ("say with --column", *A, "--people", "1,1,2"), ("tables of bands", "p1.csv", "p2.csv", "--people", "1,2", *COLUMN), ("alike doesn't know --low", *A, "--low", 1)):
    says(want, "alike", "o", *a)
says("the name of the result comes first", "alike", *A, "--people", "1,2", *COLUMN)
says("alike needs a name", "alike", "--people", "1,2", *A)
# Bad electrodes: found, or named and made up in a copy that is otherwise the same.
says("no electrode looks broken", "repair", "s.edf", "odd.csv", code=0)
g = table("odd.csv")
check("a verdict for every electrode", g[0][:3] == ["channel", "verdict", "bad (% of the time)"] and len(g) > 19 and all(r[1] == "good" for r in g[1:]), g)
says("1 electrode made up from", "repair", "s.edf", "fixed.edf", "--bad", "C3", code=0)
old, new = (open(n, "rb").read() for n in ("s.edf", "fixed.edf"))
check("a copy of the same length and with the same header", len(old) == len(new) and old != new and old[:256] == new[:256])
run("csv", "s.edf", "old.csv", "--bad", "C3"); run("csv", "fixed.edf", "new.csv", "--bad", "C3")
check("the other channels stay", open("old.csv", "rb").read() == open("new.csv", "rb").read())
for want, *a in (("there is no broken electrode", "s.edf", "o.edf"), ("can't be a .csv", "s.edf", "o.csv", "--bad", "C3"), ("no channel called X9", "s.edf", "o.edf", "--bad", "X9"), ("has to end in .edf", "s.edf", "o.bdf", "--bad", "C3"),
                 ("eight or more", "ears.edf", "o.csv"), ("three or more good ones", "ears.edf", "o.edf", "--bad", "Fz"), ("no single electrode", "slow.edf", "o.edf", "--bad", "EMG"), ("repair doesn't know --low", "s.edf", "o.csv", "--low", 1),
                 ("is only", "s.edf", "o.csv", "--from", 1e6), ("--bad needs a value", "s.edf", "o.edf", "--bad"), ("can't replace", "s.edf", "s.edf", "--bad", "C3")):
    says(want, "repair", *a)
# Copies as BrainVision: three files, none of which may take the place of what is read.
says("has to end in .vhdr", "save", "s.edf", "o.edf")
says("different sample rates", "save", "slow.edf", "o.vhdr")
says("no sample", "save", "ears.edf", "o.vhdr", "--from", 1.001, "--seconds", 0.001)
says("written as kept.vhdr", "save", "s.edf", "kept.vhdr", code=0)
check("the copy holds the same samples", run("csv", "s.edf", "a.csv")[0] == run("csv", "kept.vhdr", "b.csv")[0] == 0 and all(abs(float(x) - float(y)) < 1e-4 for r, s in zip(table("a.csv")[1:50], table("b.csv")[1:50]) for x, y in zip(r, s, strict=True)))
says("can't replace", "save", "kept.vhdr", "kept.vhdr")
os.rename("kept.vhdr", "other.vhdr")
says("can't replace", "save", "other.vhdr", "kept.vhdr")
os.rename("other.vhdr", "kept.vhdr")
says("made up from", "repair", "kept.vhdr", "mended.vhdr", "--bad", "C3", code=0)
says("has to end in .vhdr", "repair", "kept.vhdr", "o.edf", "--bad", "C3")
says("written as", "clean", "s.edf", "nobody.vhdr", code=0)
check("nothing of the person or the day", "New Segment,,1,1,0\n" in open("nobody.vmrk", encoding="utf-8").read())
# Stretches marked as bad.
edf("marked.edf", [("Fz", "uV", 100)], 20, [(3, 0, "go"), (8, 0, "go"), (12, 0, "go"), (7.5, 1, "BAD_move")])
says("", "epochs", "marked.edf", "e.csv", "--events", "go", code=0)
says("", "epochs", "marked.edf", "f.csv", "--events", "go", "--keep-bad", code=0)
check("an epoch in a bad stretch is dropped, unless told otherwise", 2 * (len(table("f.csv")) - 1) == 3 * (len(table("e.csv")) - 1) > 0, [len(table("e.csv")), len(table("f.csv"))])
# Following a sound that one channel answers after 0.2 seconds, with the words of a table on top.
import random, struct
random.seed(1); rate, seconds = 100, 120
beat = [0.0] * (rate * seconds)
for k in range(0, len(beat), 25):
    if random.random() < 0.5: beat[k:k + 12] = [1.0] * len(beat[k:k + 12])
def recorded(name, lines):
    width = 100
    f = lambda v, n: str(v).encode().ljust(n)
    head = f(0, 8) + f("X X X X", 80) + f("Startdate X X X X", 80) + b"01.01.2600.00.00" + f(256 * (1 + len(lines)), 8) + f("", 44) + f(seconds, 8) + f(1, 8) + f(len(lines), 4)
    for n, column in ((16, lambda c: c), (80, lambda c: ""), (8, lambda c: "uV"), (8, lambda c: -32768), (8, lambda c: 32767), (8, lambda c: -32768), (8, lambda c: 32767), (80, lambda c: ""), (8, lambda c: rate), (32, lambda c: "")):
        head += b"".join(f(column(c), n) for c in lines)
    with open(name, "wb") as out:
        out.write(head)
        for k in range(seconds):
            for x in lines.values(): out.write(struct.pack(f"<{rate}h", *(round(v) for v in x[k * rate:(k + 1) * rate])))
recorded("heard.edf", {"Cz": [300 * (beat[i - 20] if i >= 20 else 0) + random.gauss(0, 100) for i in range(len(beat))], "Pz": [random.gauss(0, 100) for _ in beat], "Sound": [1000 * b * random.choice((-1, 1)) for b in beat]})
tone = b"".join(struct.pack("<h", round(20000 * b * (-1) ** (j // 4))) for b in beat for j in range(80))
with open("beat.wav", "wb") as f: f.write(b"RIFF" + struct.pack("<I", 36 + len(tone)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, 8000, 16000, 2, 16) + b"data" + struct.pack("<I", len(tone)) + tone)
for how in (("--sound", "beat.wav", "--at", 0), ("--sound", "Sound", "--channels", "Cz,Pz")):
    says("of loudness, in 10 parts", "follow", "heard.edf", "f.csv", *how, code=0)
    g = [[float(x) for x in r[1:]] for r in table("f.csv")[1:]]
    check("the response is where it belongs", abs(max(g, key=lambda r: r[1])[0] - 0.2) < 0.015 and max(abs(r[2]) for r in g) < 0.3 * max(r[1] for r in g))
says("1 of 2 channels", "follow", "heard.edf", "f.csv", "--sound", "beat.wav", "--at", 0, "--fit", "--channels", "Cz,Pz", code=0)
g = table("f.csv")
check("how well each channel is predicted", g[0] == ["channel", "r", "p"] and float(g[1][1]) > 0.5 and float(g[1][2]) < 0.01 < 0.05 < float(g[2][2]), g)
with open("words.csv", "w") as f: f.write("onset,word,rare\n" + "".join(f"{k / rate},w,{random.random()}\n" for k in range(0, len(beat), 25) if beat[k]))
says("of loudness, word and rare", "follow", "heard.edf", "f.svg", "--sound", "beat.wav", "--at", 0, "--words", "words.csv", code=0)
says("of word and rare", "follow", "heard.edf", "f.csv", "--words", "words.csv", code=0)
for want, *a in (("say what was heard", "o.csv"), ("say when the sound starts", "o.csv", "--sound", "beat.wav"), ("not a sound file", "o.csv", "--sound", "heard.edf", "--at", 0), ("could not", "o.csv", "--sound", "none.wav", "--at", 0), ("has to end in .csv", "o.svg", "--sound", "beat.wav", "--at", 0, "--fit"),
                 ("too little", "o.csv", "--sound", "beat.wav", "--at", 0, "--seconds", 5), ("can't replace", "words.csv", "--words", "words.csv"), ("column called onset", "o.csv", "--words", "f.csv"), ("which annotation starts each", "o.csv", "--sound", "beat.wav,beat.wav", "--at", 0),
                 ("nothing was heard", "o.csv", "--sound", "beat.wav", "--at", 500), ("follow doesn't know --cycles", "o.csv", "--cycles", 3)):
    says(want, "follow", "heard.edf", *a)
# Without a threshold, and maps over people.
def maps(name, up, empty=False):
    with open(name, "w") as f:
        f.write("seconds,Hz,Fz (dB),Cz (dB)\n")
        for i in range(8):
            for q in range(5): f.write(f"{i / 10},{4 * 2 ** (q / 4)},{'' if empty and i == 0 else random.gauss(0, 1)},{random.gauss(up if 2 <= i < 6 and q > 1 else 0, 1)}\n")
for i in range(9): maps(f"m{i}.csv", 4)
maps("hole.csv", 4, True)
M = [f"m{i}.csv" for i in range(9)]
says("p up to 0.05", "group", "g.csv", *M, "--clusters", code=0)
g = table("g.csv")
check("a cluster in time and frequency", g[0] == ["cluster", "mass", "p", "from", "to", "Hz from", "Hz to", "channels"] and "Cz" in g[1][7] and float(g[1][2]) < 0.05, g)
says("without a threshold", "group", "g.csv", *M, "--clusters", "--tfce", "--frequencies", "5:8", code=0)
says("", "group", "g.csv", *M, "--window", "0.2:0.5", "--frequencies", "5.6:8", code=0)
g = table("g.csv")
check("the mean of a part of a map", len(g) == 3 and abs(float(g[2][5]) - 4) < 1 > abs(float(g[1][5])), g)
for want, *a in (("--frequencies and --window", *M), ("no frequency between", *M, "--clusters", "--frequencies", "30:40"), ("near their ends", *M, "hole.csv", "--clusters"), ("goes with --clusters", *M, "--tfce", "--window", "0:0.1", "--frequencies", "5:8"), ("needs no --threshold", *M, "--tfce", "--clusters", "--threshold", 3)):
    says(want, "group", "o", *a)
# Recordings from the ward, made by tests/clinic/make.py: 10 seconds are missing after 2.
clinic = os.path.join(os.path.dirname(os.path.abspath(__file__)), "clinic")
for n, kind in (("ward.EEG", "Nihon Kohden"), ("many.EEG", "Nihon Kohden"), ("night.lay", "Persyst"), ("net.mff", "EGI")):
    f = os.path.join(clinic, n)
    told = subprocess.run([tool, "info", f], capture_output=True, text=True).stdout
    check(f"info of {n}", told.startswith(kind) and "Pause at 0:00:02, 0:00:10" in told, told)
    says("written as", "save", f, "ward.vhdr", code=0)
    run("csv", "ward.vhdr", "w.csv")
    check(f"samples of {n}", abs(float(table("w.csv")[-1][2]) - 149) < 0.05, table("w.csv")[-1])
with open(os.path.join(clinic, "night.lay"), "rb") as f, open("alone.lay", "wb") as g: g.write(f.read())
says("isn't beside this header", "info", "alone.lay")
# A whole study of five made-up people: A is 6 µV below B at Pz and its neighbours from 0.3 to 0.5 s, and blinks are everywhere.
LABELS = ["Fp1", "Fp2", "Fz", "C3", "Cz", "C4", "P3", "Pz", "P4", "O1", "O2", "VEOG"]
def person(name, trials=36, broken="", labels=LABELS):
    rate, every = 100, 1.2
    n = int((trials + 2) * every * rate)
    # Neighbours are alike, as on a head, or every electrode would look broken.
    front, back = ([random.gauss(0, 12) for _ in range(n)] for _ in "ab")
    x = [[(1 - c / 11) * front[i] + c / 11 * back[i] + random.gauss(0, 2) for i in range(n)] for c in range(len(labels))]
    notes = []
    for i in range(trials):
        at, kind = int((i + 1) * every * rate), "ABC"[i % 3]
        notes += [(at, kind), (at + 60, "no" if i in (0, 1) else "yes")]
        for c, l in enumerate(labels):
            for k in range(30, 50): x[c][at + k] -= {"A": 6, "B": 0, "C": 3}[kind] * (l in ("Cz", "P3", "Pz", "P4"))
        if i % 2:
            for c, l in enumerate(labels):
                for k in range(40): x[c][at - 10 + k] += {"VEOG": 300, "Fp1": 120, "Fp2": 120, "Fz": 60}.get(l, 10) * math.sin(math.pi * k / 40)
    if broken: x[labels.index(broken)] = [random.gauss(0, 900) for _ in range(n)]
    os.makedirs("people", exist_ok=True)
    with open(f"people/{name}.eeg", "wb") as f: f.write(array.array("f", [v for row in zip(*x) for v in row]).tobytes())
    with open(f"people/{name}.vhdr", "w") as f: f.write(f"Brain Vision Data Exchange Header File Version 1.0\n[Common Infos]\nCodepage=UTF-8\nDataFile={name}.eeg\nMarkerFile={name}.vmrk\nDataFormat=BINARY\nDataOrientation=MULTIPLEXED\nNumberOfChannels={len(labels)}\nSamplingInterval={1000000 // rate}\n[Binary Infos]\nBinaryFormat=IEEE_FLOAT_32\n[Channel Infos]\n" + "".join(f"Ch{i + 1}={l},,1,µV\n" for i, l in enumerate(labels)))
    with open(f"people/{name}.vmrk", "w") as f: f.write(f"Brain Vision Data Exchange Marker File, Version 1.0\n[Common Infos]\nCodepage=UTF-8\nDataFile={name}.eeg\n[Marker Infos]\n" + "".join(f"Mk{i + 1}=Stimulus,{t},{at + 1},1,0\n" for i, (at, t) in enumerate(notes)))
for k in range(1, 6): person(f"p{k}", broken="Pz" if k == 2 else "")
def recipe(name, *more, base=("high 30", "eyes regression", "condition a = Stimulus/A then Stimulus/yes not Stimulus/no", "condition b = Stimulus/B then Stimulus/yes not Stimulus/no", "least 5", "region back = Cz, Pz", "window late = 0.3:0.5 negative")):
    with open(name, "w") as f: f.write("\n".join([*base, *more]) + "\n")
recipe("r.txt", "repair", "clusters", "permutations 200", "# a remark")
says("5 of 5 people are in the test", "study", "r.txt", "res", "people", code=0)
check("what a study writes", sorted(os.listdir("res")) == ["clusters.csv", "measures.csv", "people", "people.csv", "results.csv", "study.html"] and len(os.listdir("res/people")) == 5, os.listdir("res"))
g, who = table("res/results.csv"), table("res/people.csv")
check("the difference of a study", abs(float(g[1][7]) + 6) < 2 and float(g[1][-1]) < 0.01, g)
check("answers and a broken electrode", [r[2] for r in who[1:]] == ["", "Pz", "", "", ""] and who[1][4:7] == ["11", "0", "1"], who)
g = table("res/measures.csv")
check("a row for everybody", len(g) == 11 and g[1][:5] == ["p1", "a", "back", "late", "11"] and 0.3 <= float(g[1][7]) <= 0.5, g[:2])
# Marks made by eye: those over the first two trials of B, at 2.4 and 6 s, of which the first has a wrong answer already.
with open("people/p1_bad.tsv", "w") as f: f.write("onset\tduration\ttrial_type\n2.4\t0.5\tbad\n6\t0.2\tmuscle\n")
code, out, err = run("notes", "people/p1.vhdr")
check("marks are among the annotations", "2 stretches are marked" in err and "6.0\t0.2\tbad muscle" in out, (out[:300], err))
says("5 of 5 people", "study", "r.txt", "res", "people", code=0)
who = table("res/people.csv")
check("marks made by eye count in a study, and a result is replaced", who[1][8:11] == ["10", "1", "1"], who)
with open("people/p1_bad.tsv", "w") as f: f.write("nonsense\n")
says("p1_bad.tsv marks what is bad, but", "notes", "people/p1.vhdr")
os.remove("people/p1_bad.tsv")
recipe("three.txt", "condition c = Stimulus/C", "bad p3 = Cz, Pz", "bad p2 = Pz", "skip p4")
says("4 of 5 people", "study", "three.txt", "res", "people", code=0)
g, who = table("res/results.csv"), table("res/people.csv")
check("three conditions", g[0][-4:] == ["F", "df", "df_error", "p"] and float(g[1][-1]) < 0.05 and who[3][2] == "Cz Pz" and "skipped" in who[4][1] and not os.path.exists("res/clusters.csv") and len(os.listdir("res/people")) == 4, (g, who))
g = table("res/pairs.csv")
check("which of three conditions differ", [r[5:7] for r in g[1:]] == [["a", "b"], ["a", "c"], ["b", "c"]] and abs(float(g[1][7]) + 6) < 2 and abs(float(g[2][7]) + 3) < 2, g)
p = sorted(float(r[13]) for r in g[1:])
check("their p after Holm", all(abs(a - b) < 1e-12 for a, b in zip(sorted(float(r[14]) for r in g[1:]), (3 * p[0], max(3 * p[0], 2 * p[1]), max(3 * p[0], 2 * p[1], p[2])))), g)
check("the pairs on the page", "Which conditions differ" in open("res/study.html").read() and "a minus c" in open("res/study.html").read())
recipe("one.txt", "clusters", base=("condition a = Stimulus/A", "least 5", "channels Cz,Pz,O1", "window late = 0.3:0.5"))
says("5 of 5 people", "study", "one.txt", "res1", *(f"people/p{k}.vhdr" for k in range(1, 6)), code=0)
g = table("res1/results.csv")
check("one condition against nothing, every electrode by itself", [r[0] for r in g[1:]] == ["Cz", "Pz", "O1"] and abs(float(g[3][6])) < 4, g)
person("q", labels=LABELS[:-1])
says("left out: regression needs channels", "study", "r.txt", "res", "people", code=0)
check("with two conditions there are no pairs, and old ones go", not os.path.exists("res/pairs.csv") and "Which conditions" not in open("res/study.html").read(), os.listdir("res"))
os.makedirs("mine"); open("mine/thesis.txt", "w").close()
F = ("people/p1.vhdr", "people/p3.vhdr")
for want, *a in (("study needs a recipe", "r.txt", "o"), ("holds something else", "r.txt", "mine", *F), ("no recording in mine", "r.txt", "o", "mine"), ("both seem to be of p1", "r.txt", "o", "people/p1.vhdr", "people/p1.vhdr"), ("skips p4", "three.txt", "o", *F), ("could not read none.txt", "none.txt", "o", *F)):
    says(want, "study", *a)
for want, *lines in (("", "colour red"), ("a condition needs", "condition a"), ("a window needs", "window x = 0.5:0.3"), ("two lines for eyes", "eyes ica"), ("answer needs", "answer 2:1")):
    recipe("wrong.txt", *lines)
    says(want, "study", "wrong.txt", "o", *F)
recipe("wrong.txt", "region x = Cz, Nowhere")
says("Nowhere, which not everybody has", "study", "wrong.txt", "res", *F)
recipe("few.txt", "bad p1 = Cz, Pz, P3, P4", base=("condition a = Stimulus/A", "least 5", "window late = 0.3:0.5"))
says("4 of 11 electrodes are broken", "study", "few.txt", "res", *F)
recipe("few.txt", base=("condition a = Stimulus/A", "least 13", "window late = 0.3:0.5"))
says("needs two or more, and nobody is left", "study", "few.txt", "res", *F)
sys.exit(bad > 0)
