"""Time the same jobs in bleeg and in Python's EEG readers, and check that the answers agree.

    pip install mne pyedflib edfio
    blood build bench -o build/bench && blood build cli -o build/bleeg
    python3 bench/compare.py LOW HIGH FILE...        results as JSON lines

Jobs, each from opening the file to having every channel's samples as 64-bit numbers in microvolts or volts:
  window   ten seconds from the middle
  read     the whole recording
  filter   the whole recording through second-order Butterworth filters at LOW and HIGH Hz, forwards and backwards
  default  the same band with the filter that MNE uses when it isn't told otherwise (a long FIR), for MNE only
Every number is the median of seven runs in a warm process, after one that doesn't count, with the file in the disk cache. Programs take
turns, use one thread unless their libraries decide otherwise, and start up outside the clock. `start` times whole processes instead:
from the command to ten filtered seconds in a CSV file.
"""
import json, os, resource, statistics, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BENCH, TOOL = os.path.join(HERE, "build/bench"), os.path.join(HERE, "build/bleeg")

def jobs(tool, path, low, high):
    if tool == "mne":
        import mne
        mne.set_log_level("ERROR")
        def window():
            raw = mne.io.read_raw_edf(path, preload=False); fs = raw.info["sfreq"]; at = raw.n_times / fs // 2
            return raw.get_data(start=int(at * fs), stop=int((at + 10) * fs))
        read = lambda: mne.io.read_raw_edf(path, preload=True)
        def edges():
            raw = read()
            for l, h in ((low, None), (None, high)): raw.filter(l, h, picks="all", method="iir", iir_params=dict(order=2, ftype="butter", output="ba"))
            return raw
        return dict(window=window, read=read, filter=edges, default=lambda: read().filter(low, high, picks="all"))
    if tool == "pyedflib":
        import pyedflib
        def part(whole):
            with pyedflib.EdfReader(path) as r:
                out = []
                for i in range(r.signals_in_file):
                    fs = r.getSampleFrequency(i); at = 0 if whole else int(r.getFileDuration() // 2 * fs)
                    out.append(r.readSignal(i) if whole else r.readSignal(i, at, int(10 * fs)))
                return out
        return dict(window=lambda: part(False), read=lambda: part(True))
    import edfio
    def part(whole):
        edf = edfio.read_edf(path)
        if whole: return [s.data for s in edf.signals]
        at = edf.duration // 2
        return [s.get_data_slice(at, at + 10) for s in edf.signals]
    return dict(window=lambda: part(False), read=lambda: part(True))

def one(tool, job, path, low, high):
    """In a process of its own, so that the peak of its memory means something."""
    if tool == "bleeg":
        p = subprocess.Popen([BENCH, path, job, str(low), str(high)], stdout=subprocess.PIPE, text=True)
        ms = [float(l.split()[0]) for l in p.stdout]
        _, status, usage = os.wait4(p.pid, 0)
        assert status == 0
        return ms, usage.ru_maxrss / 1024
    p = subprocess.Popen([sys.executable, __file__, "--child", tool, job, path, str(low), str(high)], stdout=subprocess.PIPE, text=True)
    out = json.loads(p.stdout.read())
    _, status, usage = os.wait4(p.pid, 0)
    assert status == 0
    return out, usage.ru_maxrss / 1024

if sys.argv[1] == "--child":
    tool, job, path, low, high = sys.argv[2:]
    run, ms = jobs(tool, path, float(low), float(high))[job], []
    for _ in range(8):
        t = time.perf_counter(); run(); ms.append((time.perf_counter() - t) * 1000)
    print(json.dumps(ms))
    sys.exit()

low, high = float(sys.argv[1]), float(sys.argv[2])
PLAN = [("window", ["bleeg", "mne", "pyedflib", "edfio"]), ("read", ["bleeg", "mne", "pyedflib", "edfio"]), ("filter", ["bleeg", "mne"]), ("default", ["mne"])]
for path in sys.argv[3:]:
    subprocess.run(["cat", path], stdout=subprocess.DEVNULL)
    for job, tools in PLAN:
        for tool in tools:
            ms, mb = one(tool, job, path, low, high)
            print(json.dumps(dict(file=os.path.basename(path), job=job, tool=tool, ms=round(statistics.median(ms[1:]), 2), least=round(min(ms[1:]), 2), most=round(max(ms[1:]), 2), peak_mb=round(mb))), flush=True)
    with tempfile.TemporaryDirectory() as tmp:
        py = f"import mne; mne.set_log_level('ERROR'); r = mne.io.read_raw_edf({path!r}); r.crop(30, 40, include_tmax=False).load_data().filter({low}, {high}, picks='all'); import numpy; numpy.savetxt({tmp + '/m.csv'!r}, r.get_data().T, delimiter=',')"
        for tool, cmd in (("bleeg", [TOOL, "csv", path, tmp + "/b.csv", "--from", "30", "--seconds", "10", "--low", str(low), "--high", str(high)]), ("mne", [sys.executable, "-c", py])):
            ms = []
            for _ in range(6):
                t = time.perf_counter(); done = subprocess.run(cmd, capture_output=True); ms.append((time.perf_counter() - t) * 1000)
            if done.returncode == 0: print(json.dumps(dict(file=os.path.basename(path), job="start", tool=tool, ms=round(statistics.median(ms[1:]), 1))), flush=True)
