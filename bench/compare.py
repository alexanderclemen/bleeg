"""Time the same jobs in bleeg and in Python's EEG readers.

    pip install mne pyedflib edfio scikit-learn python-picard
    blood build bench -o build/bench && blood build terminal -o build/bleeg
    python3 bench/compare.py LOW HIGH FILE...        results as JSON lines
    python3 bench/compare.py LOW HIGH --jobs ica,average FILE...

Jobs, each from opening the file to having every channel's samples as 64-bit numbers in microvolts or volts:
  window   ten seconds from the middle
  read     the whole recording
  filter   the whole recording through second-order Butterworth filters at LOW and HIGH Hz, forwards and backwards
  default  the same band with the filter that MNE uses when it isn't told otherwise (a long FIR), for MNE only
  spectrum the whole recording and every channel's power spectrum after Welch, 4 s segments that overlap by half (Hamming)
  average  the whole recording, the filter, epochs around T1 and T2 less their baseline, two averages with standard errors
and from samples in memory, filtered already, to the result:
  clusters all epochs of T1 and T2 against 0, 1000 orders, neighbouring electrodes joined, the same threshold
  ica      FastICA with all components at once, logcosh and the same limit on the last step (1e-4), above LOW Hz, on the same samples.
           Each search starts elsewhere and needs another number of rounds, so `rounds` stands beside the time.
           "mne, one thread" is the same with one thread for its matrix products, "mne, picard" MNE's faster method.
`spectrum`, `ica` and later jobs need channels of one rate, `average` and `clusters` the annotations T1 and T2 (eegmmidb). For the
last four the answers are compared too, except for ica (see tests/compare_ica.py).
Every number is the median of 21 runs, seven in each of three warm processes (for ica one process, and three runs in Python), after a
first run in each that doesn't count, with the file in the disk cache. Programs take turns, process by process, use one thread unless their libraries decide otherwise (and bleeg for ica, which takes all processors), and start up outside the clock. `start` times whole processes instead:
from the command to ten filtered seconds in a CSV file, and `start spectrum`, `start average` and `start ica` to a table of the result.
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
        return dict(window=window, read=read, filter=edges, default=lambda: read().filter(low, high, picks="all"), **analyses(mne, read, edges, low))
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

def welch(raw):
    n = int(4 * raw.info["sfreq"])
    return raw.compute_psd(method="welch", n_fft=n, n_per_seg=n, n_overlap=n // 2, window="hamming", picks="all").get_data()

def cut(mne, raw):
    events, ids = mne.events_from_annotations(raw)
    return mne.Epochs(raw, events, {n: ids[n] for n in ("T1", "T2")}, -0.2, 0.8, (-0.2, 0), picks="all", preload=True)

def averages(mne, raw):
    e = cut(mne, raw)
    return [(e[n].average(picks="all"), e[n].standard_error(picks="all")) for n in ("T1", "T2")]

def components(mne, raw, method="fastica"):
    samples, lines = raw.n_times, len(raw.ch_names)
    # As bleeg's `thinning`: at least 100000 samples, or 20 for each number to find.
    step = max(samples // max(100000, min(20 * lines ** 2, 40000000 // lines)), 1)
    more = dict(ortho=False, extended=True) if method == "picard" else dict(tol=1e-4)
    return mne.preprocessing.ICA(method=method, random_state=1, max_iter=500, fit_params=more).fit(raw, picks="all", decim=step)

def analyses(mne, read, edges, low):
    """Whatever a job needs before the clock starts is made on its first call, which doesn't count. Each gives the number that bleeg prints."""
    ready = {}
    def average():
        out = 0
        for mean, error in averages(mne, edges()):
            # bleeg divides by n - 1 for the standard error, MNE by n.
            out += 1e6 * (mean.data.flat[100] + error.data.flat[100] * (mean.nave / (mean.nave - 1)) ** 0.5)
        return out
    def clusters():
        if not ready:
            raw = edges()
            raw.rename_channels(lambda n: n.rstrip("."))
            mne.datasets.eegbci.standardize(raw)
            raw.set_montage("standard_1005")
            ready["x"] = cut(mne, raw).get_data().transpose(0, 2, 1)
            ready["near"] = mne.channels.find_ch_adjacency(raw.info, "eeg")[0]
        found = mne.stats.spatio_temporal_cluster_1samp_test(ready["x"], adjacency=ready["near"], n_permutations=1000, seed=1, out_type="indices", n_jobs=1)
        return max((found[0][c].sum() for c in found[1]), key=abs)
    def ica(method):
        if not ready: ready["x"] = read().filter(low, None, picks="all", method="iir", iir_params=dict(order=2, ftype="butter", output="ba"))
        return components(mne, ready["x"], method).n_iter_
    return dict(spectrum=lambda: 1e12 * welch(read())[:, 40].sum(), average=average, clusters=clusters, ica=lambda: ica("fastica"), picard=lambda: ica("picard"))

def table(job, path, out, low, high):
    """What `bleeg spectrum`, `average` and `ica` write, from a process that has to load MNE first."""
    import mne, numpy as np
    mne.set_log_level("ERROR")
    raw = mne.io.read_raw_edf(path, preload=True)
    def through(l, h): raw.filter(l, h, picks="all", method="iir", iir_params=dict(order=2, ftype="butter", output="ba"))
    if job == "spectrum": got = welch(raw).T
    elif job == "average":
        through(low, None); through(None, high)
        got = np.vstack([np.hstack([mean.data.T, error.data.T]) for mean, error in averages(mne, raw)])
    else:
        through(low, None)
        got = components(mne, raw).get_components().T
    np.savetxt(out, got, delimiter=",")

def one(tool, job, path, low, high):
    """In a process of its own, so that the peak of its memory means something."""
    if tool == "bleeg":
        p = subprocess.Popen([BENCH, path, job, str(low), str(high)], stdout=subprocess.PIPE, text=True)
        rows = [l.split() for l in p.stdout]
        _, status, usage = os.wait4(p.pid, 0)
        assert status == 0
        return [float(r[0]) for r in rows], float(rows[-1][1]), usage.ru_maxrss / 1024
    env = dict(os.environ)
    if tool.endswith(", one thread"): env.update(OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")
    if tool.endswith(", picard"): job = "picard"
    p = subprocess.Popen([sys.executable, __file__, "--child", tool.split(",")[0], job, path, str(low), str(high)], stdout=subprocess.PIPE, text=True, env=env)
    out = json.loads(p.stdout.read())
    _, status, usage = os.wait4(p.pid, 0)
    assert status == 0
    return *out, usage.ru_maxrss / 1024

if sys.argv[1] == "--child":
    tool, job, path, low, high = sys.argv[2:]
    run, ms = jobs(tool, path, float(low), float(high))[job], []
    for _ in range(4 if job in ("ica", "picard") else 8):
        t = time.perf_counter(); got = run(); ms.append((time.perf_counter() - t) * 1000)
        # Samples must not stay in memory during the next run.
        got = float(got) if job in ("spectrum", "average", "clusters", "ica", "picard") else 0
    print(json.dumps([ms, got]))
    sys.exit()
if sys.argv[1] == "--table":
    table(*sys.argv[2:5], float(sys.argv[5]), float(sys.argv[6]))
    sys.exit()

low, high, files = float(sys.argv[1]), float(sys.argv[2]), sys.argv[3:]
PLAN = [("window", ["bleeg", "mne", "pyedflib", "edfio"]), ("read", ["bleeg", "mne", "pyedflib", "edfio"]), ("filter", ["bleeg", "mne"]), ("default", ["mne"]),
    ("spectrum", ["bleeg", "mne"]), ("average", ["bleeg", "mne"]), ("clusters", ["bleeg", "mne"]), ("ica", ["bleeg", "mne", "mne, one thread", "mne, picard"]),
    ("start", ["bleeg", "mne"]), ("start spectrum", ["bleeg", "mne"]), ("start average", ["bleeg", "mne"]), ("start ica", ["bleeg", "mne"])]
if files[0] == "--jobs":
    PLAN = [(j, t) for j, t in PLAN if j in files[1].split(",")]
    files = files[2:]

def fits(path):
    """The jobs that a file has the channels and annotations for. Without MNE, whose memory would count as that of every process started here."""
    notes = subprocess.run([TOOL, "notes", path], capture_output=True, text=True).stdout.splitlines()
    with open(path, "rb") as f:
        head = f.read(256); n = int(head[252:256]); head += f.read(256 * n)
    counts = {head[256 + 216 * n + 8 * i:264 + 216 * n + 8 * i] for i in range(n) if b"Annotations" not in head[256 + 16 * i:272 + 16 * i]}
    out = ["window", "read", "filter", "default", "start"]
    if len(counts) == 1: out += ["spectrum", "ica", "start spectrum", "start ica"]
    if {"T1", "T2"} <= {n.split("\t")[-1] for n in notes}: out += ["average", "clusters", "start average"]
    return out

def command(tool, job, path, out):
    if tool == "mne" and job != "start": return [sys.executable, __file__, "--table", job.split()[1], path, out, str(low), str(high)]
    if tool == "mne": return [sys.executable, "-c", f"import mne; mne.set_log_level('ERROR'); r = mne.io.read_raw_edf({path!r}); r.crop(30, 40, include_tmax=False).load_data().filter({low}, {high}, picks='all'); import numpy; numpy.savetxt({out!r}, r.get_data().T, delimiter=',')"]
    return [TOOL, *{
        "start": ["csv", path, out, "--from", "30", "--seconds", "10", "--low", str(low), "--high", str(high)],
        "start spectrum": ["spectrum", path, out],
        "start average": ["average", path, out, "--events", "T1,T2", "--low", str(low), "--high", str(high)],
        "start ica": ["ica", path, out, "--low", str(low)]}[job]]

def say(path, job, tool, **more): print(json.dumps(dict(file=os.path.basename(path), job=job, tool=tool, **more)), flush=True)

bad = False
for path in files:
    subprocess.run(["cat", path], stdout=subprocess.DEVNULL)
    here = fits(path)
    for job, tools in PLAN:
        if job not in here: continue
        if job.startswith("start"):
            times = {t: [] for t in tools}
            with tempfile.TemporaryDirectory() as tmp:
                for _ in range(6):
                    for tool in tools:
                        t = time.perf_counter(); done = subprocess.run(command(tool, job, path, tmp + "/out.csv"), capture_output=True, text=True)
                        times[tool].append((time.perf_counter() - t) * 1000)
                        if done.returncode != 0: times[tool] = None; print(f"{tool} {job}: {done.stderr.strip()[-300:]}", file=sys.stderr); break
                    if None in times.values(): break
            for tool, ms in times.items():
                if ms: say(path, job, tool, ms=round(statistics.median(ms[1:]), 1))
            continue
        answers, times, peaks = {}, {t: [] for t in tools}, {}
        for _ in range(1 if job == "ica" else 3):
            for tool in tools:
                ms, answers[tool], peaks[tool] = one(tool, job, path, low, high)
                times[tool] += ms[1:]
        for tool, ms in times.items():
            more = dict(rounds=int(answers[tool])) if job == "ica" else {}
            say(path, job, tool, ms=round(statistics.median(ms), 2), least=round(min(ms), 2), most=round(max(ms), 2), peak_mb=round(peaks[tool]), **more)
        if job in ("spectrum", "average", "clusters") and abs(answers["bleeg"] / answers["mne"] - 1) > 1e-5:
            bad = True
            print(f"{os.path.basename(path)} {job}: the answers differ, {answers}", file=sys.stderr)
sys.exit(int(bad))
