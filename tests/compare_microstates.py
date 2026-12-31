"""Set `bleeg microstates` against pycrostates: the same maps, and the same state at each moment?

    python3 tests/compare_microstates.py build/bleeg FILE.edf [FILE.edf ...]     # needs mne and pycrostates

Both get the same filtered voltages: pycrostates those that `bleeg csv` writes. What differs is the search and how short states are smoothed away.
"""
import csv, subprocess, sys, tempfile
from itertools import permutations

import mne, numpy as np
from pycrostates.cluster import ModKMeans
from pycrostates.preprocessing import extract_gfp_peaks

mne.set_log_level("ERROR")
program, files = sys.argv[1], sys.argv[2:]
alike, shares, theirs, lengths, explained = [], [], [], [], []
for f in files:
    with tempfile.TemporaryDirectory() as d:
        subprocess.run([program, "microstates", f, f"{d}/o.csv"], check=True, capture_output=True)
        subprocess.run([program, "csv", f, f"{d}/x.csv", "--low", "2", "--high", "20", "--reference", "average"], check=True, capture_output=True)
        table = np.genfromtxt(f"{d}/x.csv", delimiter=",", skip_header=1)
        rows = list(csv.reader(open(f"{d}/o.csv")))
    head = rows[0].index("explained (%)") + 1
    names, body = rows[0][head:], rows[1:]
    ours = np.array([[float(v) for v in r[head:]] for r in body])
    info = mne.create_info(len(names), mne.io.read_raw_edf(f).info["sfreq"], "eeg")
    raw = mne.io.RawArray(table[:, -len(names):].T * 1e-6, info).set_eeg_reference("average")
    k = ModKMeans(n_clusters=4, n_init=100, random_state=1)
    k.fit(extract_gfp_peaks(raw), n_jobs=4)
    found = k._cluster_centers_ - k._cluster_centers_.mean(1, keepdims=True)
    found /= np.linalg.norm(found, axis=1, keepdims=True)
    c = np.abs(ours @ found.T)
    who = max(permutations(range(4)), key=lambda p: sum(c[i, p[i]] for i in range(4)))
    # Both hand states that hold for less than 30 ms to their neighbours, but not in the same order.
    s = k.predict(raw, factor=0, min_segment_length=int(np.ceil(0.03 * info["sfreq"])), reject_edges=False).compute_parameters()
    n = k.cluster_names
    alike += [c[i, who[i]] for i in range(4)]
    shares += [float(body[i][4]) for i in range(4)]
    theirs += [100 * s[f"{n[who[i]]}_timecov"] for i in range(4)]
    lengths += [(float(body[i][5]), 1000 * s[f"{n[who[i]]}_meandurs"]) for i in range(4)]
    explained.append((sum(float(r[7]) for r in body), 100 * sum(s[f"{n[j]}_gev"] for j in range(4))))
    print(f.split("/")[-1], "alike", np.round(alike[-4:], 4), "time", np.round(shares[-4:], 1), np.round(theirs[-4:], 1), "explained", np.round(explained[-1], 1), flush=True)
print(f"{len(files)} recordings: likeness of the maps, middle {np.median(alike):.5f}, least {min(alike):.4f}; share of time off by {np.mean(np.abs(np.subtract(shares, theirs))):.2f} points on average, mean length by {np.mean([abs(a - b) for a, b in lengths]):.1f} ms, explained by {np.mean([abs(a - b) for a, b in explained]):.2f} points")
