"""Check the components of `bleeg ica`, and what is left without the blinks, against MNE's FastICA.

    pip install mne scikit-learn
    python3 tests/compare_ica.py build/bleeg FILE...      recordings with blinks, such as S001R01.edf and S001R04.edf from
                                                          https://physionet.org/content/eegmmidb/1.0.0/

Both get the same samples after the same filter. FastICA starts anywhere and on real recordings ends in one of many
places that are equally good, so MNE with another seed is the yardstick for how alike two results can be.
"""
import csv, os, subprocess, sys, tempfile, time, warnings
import mne, numpy as np
from scipy.signal import find_peaks

tool, *paths = sys.argv[1:]
mne.set_log_level("ERROR")
bad = 0

def check(good, text):
    global bad
    bad += not good
    print(f"  {'ok ' if good else 'BAD'} {text}")

def alike(a, b):
    """Best partner for each component of a: the largest absolute correlation of their courses."""
    return np.abs(np.corrcoef(a, b)[:len(a), len(a):])

def contrast(s):
    """What FastICA looks for: how far the sources are from normal distributions."""
    s = s / s.std(1, keepdims=True)
    return np.sum((np.mean(np.logaddexp(s, -s) - np.log(2), 1) - 0.3745672) ** 2)

with tempfile.TemporaryDirectory() as tmp:
    print("What is refused, on the made-up example")
    made = os.path.join(tmp, "made.edf")
    subprocess.run([tool, "sample", made], check=True)
    every = ",".join(str(i + 1) for i in range(19))
    for says, args in [("annotations and no signal", ["ica", made, "x.csv", "--eog", "EDF Annotations"]),
                       ("all the components", ["ica", made, "x.edf", "--remove", every]),
                       ("has to end in .edf", ["ica", made, "x.bdf", "--remove", "1"]),
                       ("has to end in .edf", ["clean", made, "x.bdf"])]:
        p = subprocess.run([os.path.abspath(tool), *args], cwd=tmp, capture_output=True, text=True)
        check(p.returncode == 1 and says in p.stderr and os.listdir(tmp) == ["made.edf"], p.stderr.strip().splitlines()[-1].split(": ", 1)[-1])

for path in paths:
    print(os.path.basename(path))
    with tempfile.TemporaryDirectory() as tmp:
        out, table, clean = (os.path.join(tmp, n) for n in ("x.csv", "ica.csv", "clean.edf"))
        started = time.time()
        said = subprocess.run([tool, "ica", path, table], check=True, capture_output=True, text=True).stderr
        ours = time.time() - started
        print("  " + said.strip())
        step = int(said.split("one sample in ")[1].split(",")[0]) if "one sample in" in said else 1
        rows = list(csv.reader(open(table, encoding="utf-8")))
        maps = np.array([[float(v) for v in r[5:]] for r in rows[1:]]).T
        raw = mne.io.read_raw_edf(path, preload=True)
        count = len(rows[0]) - 5
        # Labels may stand twice in a file, and MNE renames those, so channels go by their number here.
        labels = [h.rsplit(" (", 1)[0] for h in rows[0][5:]]
        who = [i for i, n in enumerate(raw.ch_names) if any(n == l or n.startswith(l + "-") for l in labels)]
        assert len(who) == count, "the channels of the two readers don't match"
        # A name comes before a number, so a number is only for a label that stands twice.
        chosen = [l if labels.count(l) == 1 else str(i + 1) for l, i in zip(labels, who)]
        subprocess.run([tool, "csv", path, out, "--low", "1", "--channels", ",".join(chosen)], check=True)
        x = np.loadtxt(out, delimiter=",", skiprows=1)[:, 1:].T
        info = mne.create_info([f"E{i}" for i in range(count)], raw.info["sfreq"], "eeg")
        filtered = mne.io.RawArray(x * 1e-6, info)

        def fit(seed):
            started = time.time()
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                m = mne.preprocessing.ICA(method="fastica", random_state=seed).fit(filtered, decim=step)
            return m, m.get_sources(filtered).get_data(), time.time() - started
        m, theirs, took = fit(1)
        m2, again, _ = fit(2)
        _, third, _ = fit(3)
        mine = np.linalg.pinv(maps) @ (x - x.mean(1, keepdims=True))
        check(len(mine) == len(theirs), f"{len(mine)} components, MNE {len(theirs)}")
        r = alike(mine, theirs)
        for limit in (0.95, 0.9, 0.8):
            shared = lambda a, b: int(np.sum(alike(a, b).max(1) > limit))
            a = [shared(mine, v) for v in (theirs, again, third)]
            b = [shared(theirs, again), shared(theirs, third), shared(again, third)]
            # Chance decides about a few, so the middle of three has to come within two of the yardstick's lowest.
            check(sorted(a)[1] >= min(b) - 2, f"of {len(mine)} components {a} agree above {limit} with three seeds of MNE; these agree with each other on {b}")
        a, b = contrast(mine[:, ::step]), contrast(theirs[:, ::step])
        check(a > 0.97 * b, f"what the search makes as large as it can: {a:.4f}, MNE {b:.4f}")

        blink = [i for i, row in enumerate(rows[1:]) if row[1] == "blinks"]
        if not blink:
            check(False, "no component was called blinks")
            continue
        top = max(blink, key=lambda i: abs(float(rows[1 + i][3])))
        twin = int(np.argmax(r[top]))
        check(r[top, twin] > 0.95, f"the clearest blink component ({top + 1}, correlation with the forehead {float(rows[1 + top][3]):.2f}) agrees {r[top, twin]:.4f} with MNE's, maps {abs(np.corrcoef(maps[:, top], m.get_components()[:, twin])[0, 1]):.4f}")

        # The whole way into a file and back, against MNE taking its own partners of the same components out.
        said = subprocess.run([tool, "ica", path, clean, "--remove", "blinks"], check=True, capture_output=True, text=True).stderr
        if "edge" in said: print("      " + said.strip().splitlines()[-1])
        def partners(sources): return sorted({int(np.argmax(alike(mine, sources)[i])) for i in blink})
        twins = partners(theirs)
        before = raw.get_data(picks=who) * 1e6
        after = mne.io.read_raw_edf(clean, preload=True).get_data(picks=who) * 1e6
        apply = lambda m, gone: m.apply(mne.io.RawArray(before * 1e-6, info), exclude=gone).get_data() * 1e6
        want, other = apply(m, twins), apply(m2, partners(again))
        front = int(np.argmax(np.abs(maps[:, top])))
        # A channel that holds nothing, such as the reference itself, correlates with nothing.
        full = [i for i in range(count) if x[i].std() > 1e-6]
        same, base = ([np.corrcoef(v[i], want[i])[0, 1] for i in full] for v in (after, other))
        check(min(same) > min(0.95, min(base) - 0.02), f"cleaned channels against MNE's: correlation {np.median(same):.4f} in the middle, {min(same):.4f} at worst; MNE with another seed {np.median(base):.4f} and {min(base):.4f}")
        band = lambda v: mne.filter.filter_data(v, raw.info["sfreq"], 1, 10)
        b0, b1, b2, b3 = (band(v[front]) for v in (before, after, want, other))
        way = np.sign(b0[np.argmax(np.abs(b0))])
        peaks, _ = find_peaks(way * b0, height=6 * np.median(np.abs(b0)) / 0.6745, distance=int(0.3 * raw.info["sfreq"]))
        print(f"      {len(blink)} components taken out, {len(twins)} of MNE's; {len(peaks)} blinks at {labels[front]}: {way * b0[peaks].mean():.1f} µV high before, {way * b1[peaks].mean():.1f} after, {way * b2[peaks].mean():.1f} with MNE, {way * b3[peaks].mean():.1f} with another seed")
        check(abs(b1[peaks].mean() - b2[peaks].mean()) < 0.1 * abs(b0[peaks].mean()), "what is left of them agrees with MNE to a tenth of a blink")
        moved = np.abs(after.mean(1) - before.mean(1)).max()
        # Unless the copy ran into the edge of the file's range.
        check(moved < 1 or "edge" in said, f"the constant voltages stay: none moves by more than {moved:.2f} µV")
        old, new = open(path, "rb").read(), open(clean, "rb").read()
        head = int(old[184:192])
        check(len(old) == len(new) and old[:head] == new[:head], "the copy has the same length and header")
        others = [i for i in range(len(raw.ch_names)) if i not in who]
        keep = mne.io.read_raw_edf(clean, preload=True)
        check(all((keep.get_data(picks=[i]) == raw.get_data(picks=[i])).all() for i in others) and list(keep.annotations.description) == list(raw.annotations.description), f"{len(others)} other signals and {len(raw.annotations)} annotations are untouched")
        print(f"      {ours:.1f} s for reading, components and scores; MNE's fit alone {took:.1f} s")
sys.exit(int(bad > 0))
