"""Check what the command line does with odd files, hostile texts and dangerous paths. Needs only Python.

    python3 tests/check_files.py build/bleeg
"""
import csv, io, math, os, random, struct, subprocess, sys, tempfile
import xml.dom.minidom

tool, bad = os.path.abspath(sys.argv[1]), 0
random.seed(1)
start = os.getcwd()

def run(*a):
    try: return subprocess.run([tool, *a], capture_output=True, timeout=20)
    except subprocess.TimeoutExpired: return subprocess.CompletedProcess(a, "endless", b"", b"")

def check(what, good):
    global bad
    bad += not good
    print(f"{'ok ' if good else 'BAD'} {what}")

def field(s, n): return (s if isinstance(s, bytes) else str(s).encode("latin1"))[:n].ljust(n)

def edf(path, names, notes=b"", span="1", records=20, told=None, n=50, begin=None, tail=b""):
    """Some channels of noise with a wave in it, and annotations in the first record."""
    ns = len(names) + 1
    body = b"".join(
        b"".join(struct.pack(f"<{n}h", *(int(900 * math.sin(k * n + i)) + random.randrange(-400, 400) * (c + 1) for i in range(n))) for c in range(len(names)))
        + ((begin or b"+0\x14\x14\0") + notes if k == 0 else b"+%d\x14\x14\0" % k).ljust(400, b"\0") for k in range(records))
    all_names = [*names, "EDF Annotations"]
    head = field("0", 8) + field("Jane Doe", 80) + field("Startdate X", 80) + b"01.02.0304.05.06" + field(256 * (ns + 1), 8) + field("EDF+C", 44) + field(records if told is None else told, 8) + field(span, 8) + field(ns, 4)
    head += b"".join(field(x, 16) for x in all_names) + b" " * 80 * ns + b"".join(field(u, 8) for u in ["uV"] * len(names) + [""])
    for v in (-1000, 1000, -32768, 32767): head += field(v, 8) * ns
    head += b" " * 80 * ns + b"".join(field(x, 8) for x in [n] * len(names) + [200]) + b" " * 32 * ns
    with open(path, "wb") as f: f.write(head + body + tail)

def bytes_of(path):
    with open(path, "rb") as f: return f.read()

with tempfile.TemporaryDirectory() as tmp:
    os.chdir(tmp)

    # The result never replaces what it is made from, whatever the path is called.
    edf("a.edf", ["Fp1", "Cz"], b"+1\x14T1\x14\0")
    whole = bytes_of("a.edf")
    os.symlink("a.edf", "soft.edf")
    os.link("a.edf", "hard.edf")
    os.mkdir("sub")
    for to in ("a.edf", "./a.edf", "sub/../a.edf", os.path.abspath("a.edf"), "soft.edf", "hard.edf"):
        got = run("csv", "a.edf", to)
        check(f"no writing over the recording as {to if not os.path.isabs(to) else 'a whole path'}", got.returncode == 1 and b"can't replace" in got.stderr and bytes_of("a.edf") == whole)
    edf("notes.edf", ["Cz"], b"+1\x14T1\x14\0")
    check("nor over the annotations", run("bands", "a.edf", "./notes.edf", "--each-note", "--notes", "notes.edf").returncode == 1)
    with open("b.vhdr", "w") as f: f.write("Brain Vision Data Exchange Header File Version 1.0\n[Common Infos]\nDataFile=b.eeg\nMarkerFile=b.vmrk\nDataFormat=BINARY\nDataOrientation=MULTIPLEXED\nNumberOfChannels=1\nSamplingInterval=10000\n[Binary Infos]\nBinaryFormat=INT_16\n[Channel Infos]\nCh1=Cz,,1\n")
    with open("b.eeg", "wb") as f: f.write(bytes(4000))
    with open("b.vmrk", "w") as f: f.write("Brain Vision Data Exchange Marker File, Version 1.0\n[Marker Infos]\nMk1=Stimulus,T1,1,1,0\n")
    check("nor over the markers of a BrainVision recording with the annotations", run("bands", "a.edf", "b.vmrk", "--each-note", "--notes", "b.vhdr").returncode == 1)
    run("bands", "a.edf", "bands.csv")
    os.symlink("bands.csv", "again.csv")
    check("nor over the table of a map", b"can't replace" in run("map", "bands.csv", "again.csv").stderr)

    # What is no file has no length and no end.
    os.mkfifo("pipe")
    for path in ("pipe", ".", "/dev/zero"):
        for a in (["info", path], ["map", path, "m.svg"]):
            got = run(*a)
            check(f"{a[0]} of {path} says that it isn't a file", got.returncode == 1 and (b"is not a file" in got.stderr or b"is a folder" in got.stderr))

    # Texts of a file can't command the terminal, break a picture or become formulas.
    edf("evil.edf", ["Cz\x1b[31m", "=1+1"], b"+1\x14\x1b]0;x\x07<b>\xc2\x9b31m\x14\0+2\x14a\nb,\"c\"\x14\0+3\x14\t=1+1\x14\0")
    out = b"".join(run(*a).stdout + run(*a).stderr for a in (["info", "evil.edf"], ["notes", "evil.edf"], ["average", "evil.edf", "x.csv", "--events", "\x1b[31m"]))
    check("no control characters reach the terminal", not any(c < 32 and c not in b"\n\t" for c in out) and b"\xc2\x9b" not in out)
    run("svg", "evil.edf", "evil.svg")
    try: xml.dom.minidom.parse("evil.svg"); good = True
    except Exception: good = False
    check("a picture with such texts opens", good)
    run("bands", "evil.edf", "evil.csv", "--each-note", "--segment", "0.5")
    rows = list(csv.reader(io.StringIO(bytes_of("evil.csv").decode(), newline="")))
    check("a table with such texts keeps its columns", len(rows) == 7 and len({len(r) for r in rows}) == 1)
    check("and holds no formulas", not any(c.strip()[:1] in ("=", "+", "@") for r in rows for c in r))

    # Cleaning leaves nothing that the header doesn't tell of, and no text where a time should be.
    edf("tail.edf", ["Cz"], told=10, tail=b"Jane Doe" * 9)
    run("clean", "tail.edf", "c.edf")
    check("cleaning drops what follows the last record", b"Jane Doe" not in bytes_of("c.edf") and b"+15\x14" not in bytes_of("c.edf"))
    edf("odd.edf", ["Cz"], begin=b"Jane Doe\x14\x14\0")
    run("clean", "odd.edf", "c.edf", "--remove-notes")
    check("cleaning removes a text in the place of a time", b"Jane Doe" not in bytes_of("c.edf"))

    # Numbers that make no sense end in an answer.
    edf("zero.edf", ["Cz"], told=0)
    check("a header that counts no records", b"0:00:20" in run("info", "zero.edf").stdout)
    edf("slow.edf", ["Fp1", "Cz", "F3"], span="1e300", records=40)
    check("components of samples that lie ages apart", run("ica", "slow.edf", "slow.csv").returncode in (0, 1))
    with open("many.csv", "w") as f: f.write("event,seconds,Fz (µV),Cz (µV),Pz (µV)\n" + "".join(f"e{i},0.1,1,2,3\n" for i in range(60000)))
    check("a table with too many events for a map", b"60000 maps" in run("map", "many.csv", "m.svg", "--at", "0.1").stderr)

    # A FIF file is a chain, and may point anywhere; it may name any file as the one in which it goes on.
    def tag(kind, sort, d=b"", after=0): return struct.pack(">4i", kind, sort, len(d), after) + d
    def fif(path, follows=b"", loop=False, samples=1000):
        whole = lambda *v: struct.pack(f">{len(v)}i", *v)
        name = lambda k: whole(k, k, 1) + struct.pack(">2f", 1, 1) + whole(3024) + struct.pack(">12f", 0, 0.1 * k, 0.1, *[0] * 9) + whole(112, 0) + b"MEG 00%d1" % k + bytes(8)
        d = tag(100, 31, bytes(20)) + tag(104, 3, whole(101)) + tag(200, 3, whole(2)) + tag(201, 4, struct.pack(">f", 100)) + tag(203, 30, name(1)) + tag(203, 30, name(2)) + tag(105, 3, whole(101))
        d += tag(104, 3, whole(102)) + tag(300, 3, whole(*[k % 7 for k in range(2 * samples)])) + (tag(104, 3, whole(118)) + tag(115, 3, whole(2)) + tag(118, 10, follows) + tag(105, 3, whole(118)) if follows else b"")
        with open(path, "wb") as f: f.write(d + tag(105, 3, whole(102), after=36 if loop else 0))
    fif("m.fif")
    check("a FIF recording opens", b"0:00:10" in run("info", "m.fif").stdout)
    fif("loop.fif", loop=True)
    check("a chain that leads back ends", run("info", "loop.fif").returncode in (0, 1))
    fif("self.fif", follows=b"self.fif")
    check("a recording that goes on in itself ends", run("info", "self.fif").returncode == 1)
    fif("one.fif", follows=b"../m.fif"); os.replace("one.fif", "sub/one.fif")
    check("files are only looked for in the same folder", b"which isn't beside it" in run("info", "sub/one.fif").stderr)
    fif("two.fif")
    fif("one.fif", follows=b"two.fif")
    check("a recording in two files is one", b"0:00:20" in run("info", "one.fif").stdout)
    check("and neither is written over", b"can't replace" in run("csv", "one.fif", "two.fif").stderr and b"can't replace" in run("csv", "one.fif", "one.fif").stderr)
    whole = bytes_of("m.fif")
    good = True
    for k in range(200):
        d = bytearray(whole[:600] + whole[-20:]) if k % 2 else bytearray(whole)
        d[random.randrange(480)] = random.randrange(256)
        with open("broken.fif", "wb") as f: f.write(d)
        good = good and run("info", "broken.fif").returncode in (0, 1)
    check("200 damaged FIF files end in an answer", good)

    # A MATLAB file is a tree of parts that say how long they are, packed or not; one of version 7.3 is full of addresses.
    here = os.path.join(os.path.dirname(os.path.abspath(sys.argv[0] if os.path.isabs(sys.argv[0]) else os.path.join(start, sys.argv[0]))), "eeglab")
    for kind in ("five", "packed", "beside", "seven", "epochs"):
        got = run("csv", f"{here}/{kind}.set", "e.csv")
        rows = list(csv.reader(open("e.csv", newline="")))
        want = [[c * 1000 + k for c in range(4)] for k in range(1000)]
        check(f"the EEGLAB recording {kind} has its samples", got.returncode == 0 and rows[0][1:] == ["Fp1 (µV)", "Cz (µV)", "O2 (µV)", "VEOG (µV)"] and [[float(v) for v in r[1:]] for r in rows[1:]] == want)
        os.remove("e.csv")
    notes = [run("notes", f"{here}/{kind}.set").stdout.decode().split("\n") for kind in ("five", "packed", "beside", "seven")]
    check("and its events", all(n == ["1.0\t0.0\tgo", "3.0\t0.5\t7", "4.995\t0.0\tboundary", "7.0\t0.0\tstop", ""] for n in notes))
    check("a break of known length and epochs", b"0:00:05, 0:00:01" in run("info", f"{here}/seven.set").stdout and b"9 pauses" in run("info", f"{here}/epochs.set").stdout)
    with open("lost.set", "wb") as f: f.write(bytes_of(f"{here}/beside.set"))
    check("missing samples are told by name", b"beside.fdt, which isn't beside it" in run("info", "lost.set").stderr)
    with open("lost.fdt", "wb") as f: f.write(bytes_of(f"{here}/beside.fdt"))
    check("a pair that was renamed opens", b"0:00:10" in run("info", "lost.set").stdout)
    for kind in ("five", "packed", "beside", "seven"):
        whole, good = bytes_of(f"{here}/{kind}.set"), True
        places = [i for i in range(len(whole)) if whole[i]]
        for k in range(150):
            d = bytearray(whole[:random.randrange(1, len(whole))] if k % 5 == 0 else whole)
            for _ in range(0 if k % 5 == 0 else 1 + k % 3): d[random.choice(places)] = random.randrange(256)
            with open("lost.set", "wb") as f: f.write(d)
            got = run("info", "lost.set")
            if got.returncode not in (0, 1): good = False; print(kind, k, got.returncode, got.stderr[-200:])
        check(f"150 damaged copies of {kind} end in an answer", good)
    # The table with the events of a recording lies beside it under a name of the BIDS standard.
    edf("sub-1_eeg.edf", ["Fp1", "Cz"], b"+1\x14T1\x14\0")
    def table(text):
        with open("sub-1_events.tsv", "wb") as f: f.write(text)
        return run("notes", "sub-1_eeg.edf")
    got = table(b"onset\tduration\ttrial_type\n2\t0.5\tgo\n3\tn/a\tstop\n")
    check("events come from the table beside a recording", got.stdout == b"2.0\t0.5\tgo\n3.0\t0.0\tstop\n" and b"sub-1_events.tsv" in got.stderr and b"read from sub-1_events.tsv" in run("info", "sub-1_eeg.edf").stdout)
    whole = bytes_of("sub-1_events.tsv")
    check("which nothing replaces", b"can't replace" in run("average", "sub-1_eeg.edf", "./sub-1_events.tsv", "--events", "go").stderr and bytes_of("sub-1_events.tsv") == whole)
    check("--notes takes the recording's own events, or any table", run("average", "sub-1_eeg.edf", "t.csv", "--events", "T1", "--notes", "sub-1_eeg.edf").returncode == 0
          and run("average", "a.edf", "t.csv", "--events", "stop", "--notes", "sub-1_events.tsv").returncode == 0)
    for text in (b"", b"onset\n", b"time\n1\n", b"onset\ttype\n2215\tgo\n4711\tgo\n", bytes(random.randrange(256) for _ in range(3000))):
        got = table(text)
        check(f"a table that is no use takes nothing away: {text[:12]}", got.returncode == 0 and got.stdout == b"1.0\t0.0\tT1\n")
    os.chdir("/")
sys.exit(int(bad > 0))
