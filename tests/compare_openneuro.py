"""One recording from every OpenNeuro dataset with EDF, BDF or BrainVision files, opened by bleeg and by MNE.

    python tests/compare_openneuro.py FOLDER [HOW_MANY_DATASETS]

Takes the smallest recording of the first two and the last person of each dataset, and of that at most the first 24 MB: about 7 GB in all.
Compares every channel in three windows of two seconds, and the times of the annotations. Trigger channels are left out, because MNE masks them.
Datasets come and go, so the counts change. Exits with 1 when samples disagree or when bleeg refuses what MNE opens.
"""
import collections, http.client, os, re, sys, urllib.error, urllib.parse, urllib.request, warnings
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from xml.etree import ElementTree
import numpy as np

BUCKET, MOST = "https://s3.amazonaws.com/openneuro.org/", 24_000_000

def ask(url, **headers):
    for turn in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as r: return r.read()
        except urllib.error.HTTPError: raise
        except (OSError, http.client.HTTPException) as e:
            if turn == 3: raise OSError(str(e)) from e

def listing(prefix, folders=False):
    """The first thousand files below a prefix with their sizes, or all its folders."""
    out, more = [], ""
    while True:
        q = dict({"list-type": 2, "prefix": prefix}, **({"delimiter": "/"} if folders else {}), **({"continuation-token": more} if more else {}))
        tree = ElementTree.fromstring(re.sub(rb' xmlns="[^"]+"', b"", ask(BUCKET + "?" + urllib.parse.urlencode(q)), count=1))
        out += [p.findtext("Prefix") for p in tree.findall("CommonPrefixes")] if folders else [(c.findtext("Key"), int(c.findtext("Size"))) for c in tree.findall("Contents")]
        more = tree.findtext("NextContinuationToken") or ""
        if not more or not folders: return out

def fetch(job):
    folder, dataset = job
    try:
        people = [p for p in listing(dataset, True) if "/sub-" in p]
        files = dict(f for p in dict.fromkeys(people[:2] + people[-1:]) for f in listing(p) if re.search(r"/i?eeg/[^.]", f[0]))
        data = {k: files.get(k[:-4] + "eeg", files.get(k[:-4] + "dat", 0)) if k.endswith(".vhdr") else n for k, n in files.items() if k.lower().endswith((".edf", ".bdf", ".vhdr"))}
        data = {k: n for k, n in data.items() if n}
        if not data: return None
        k = min(data, key=lambda k: (data[k], k))
        most = MOST
        for name in [k] + ([k[:-4] + e for e in ("eeg", "dat", "vmrk") if k[:-4] + e in files] if k.endswith(".vhdr") else []):
            path = os.path.join(folder, dataset, os.path.basename(name))
            if os.path.exists(path): continue
            os.makedirs(os.path.dirname(path), exist_ok=True)
            part = ask(BUCKET + urllib.parse.quote(name), **({"Range": f"bytes=0-{MOST - 1}"} if files[name] > most else {}))
            with open(path, "wb") as f: f.write(part)
            # Where the channels stand one after the other, a beginning is no shorter recording.
            if name.endswith(".vhdr") and re.search(rb"DataOrientation\s*=\s*VECTORIZED", part, re.I): most = float("inf")
        return os.path.join(folder, dataset, os.path.basename(k))
    except OSError: return None  # Some are listed, but not public.

def compare(path):
    import bleeg, mne
    warnings.simplefilter("ignore")
    name, bad, seen = path.split("/")[-2], [], 0
    try: raw, wrong = {"edf": mne.io.read_raw_edf, "bdf": mne.io.read_raw_bdf, "vhdr": mne.io.read_raw_brainvision}[path.rsplit(".")[-1].lower()](path, verbose="error"), ""
    except Exception as e: raw, wrong = None, type(e).__name__
    try: rec = bleeg.open(path)
    except bleeg.EegError as e: return name, "both refuse" if raw is None else "only MNE opens", str(e), 0
    if raw is None: return name, "only bleeg opens", wrong, 0
    fs = raw.info["sfreq"]
    count = collections.Counter(c.label for c in rec.signals)
    lines = [c for c in rec.signals if abs(c.rate - fs) < 1e-6 * fs and count[c.label] == 1 and c.label in raw.ch_names and not re.match("status|trigger", c.label, re.I)]
    end = min(rec.seconds, raw.n_times / fs)
    for a in sorted({0.0, float(end // 2), float(max(0, end // 1 - 3))}):
        if not lines or min(a + 2, end) <= a: continue
        x = rec.samples(lines, a, min(a + 2, end)).data
        first = int(np.ceil(a * fs - 1e-6))
        y = raw.get_data([c.label for c in lines], first, first + x.shape[1])
        for c, p, q in zip(lines, np.nan_to_num(x[:, :y.shape[1]]), np.nan_to_num(y)):
            # MNE turns known units into volts and leaves the others.
            if min(np.abs(p * k - q).max() for k in (1e-6, 1)) > 1e-6 * (np.abs(q).max() or 1): bad.append(c.label)
            seen += 1
    # MNE leaves out what lies behind the end of the data, and here most data is cut off.
    here, there = (np.array(sorted(t)) for t in ([n.at for n in rec.notes() if n.at < end], raw.annotations.onset))
    late = len(here) == len(there) > 0 and np.abs(here - there).max() > 1.01 / fs
    return name, "samples differ" if bad else "annotations differ" if late else "same", " ".join(bad[:5]), seen

if __name__ == "__main__":
    datasets = [d for d in listing("ds", True)][:int(sys.argv[2]) if len(sys.argv) > 2 else None]
    with ThreadPoolExecutor(24) as pool: paths = [p for p in pool.map(fetch, [(sys.argv[1], d) for d in datasets]) if p]
    print(f"{len(datasets)} datasets, {len(paths)} with a recording that can be had")
    with ProcessPoolExecutor(4) as pool: got = list(pool.map(compare, paths))
    for name, how, why, _ in got:
        if how != "same": print(f"{name}: {how}. {why}")
    counts = collections.Counter(g[1] for g in got)
    print(", ".join(f"{k}: {n}" for k, n in counts.items()) + f"; {sum(g[3] for g in got)} windows of a channel compared")
    sys.exit(int(counts["samples differ"] + counts["only MNE opens"] > 0))
