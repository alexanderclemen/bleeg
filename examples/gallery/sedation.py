"""Under propofol, alpha grows, and most at the front of the head. 20 people, eyes closed, awake and sedated, BrainVision.

    python sedation.py FOLDER

Data: OpenNeuro ds005620, CC0, https://doi.org/10.18112/openneuro.ds005620.v1.0.0. The first 75 seconds of each recording.
"""
import glob, sys
import numpy as np
import bleeg
from common import *

FRONT, BACK = ["F3", "Fz", "F4"], ["O1", "Oz", "O2"]

def alpha(path):
    """log10 of the alpha power of every electrode, against the average reference."""
    rec = bleeg.open(path)
    s = rec.spectrum([c for c in rec.signals if c.kind == "scalp"], reference="average")
    return s.labels, np.log10(s.bands["alpha"])

def by_mne(path):
    import mne
    raw = mne.io.read_raw_brainvision(path, preload=True, verbose="error").drop_channels(["VEOG", "HEOG", "EMG"]).set_eeg_reference("average", verbose="error")
    n = int(4 * raw.info["sfreq"])
    p, f = mne.time_frequency.psd_array_welch(raw.get_data() * 1e6, raw.info["sfreq"], fmax=20, n_fft=n, n_overlap=n // 2, window="hamming", verbose="error")
    return raw.ch_names, np.log10(p[:, (f >= 8) & (f < 13)].sum(1) * f[1])

if __name__ == "__main__":
    awake = sorted(glob.glob(f"{sys.argv[1]}/ds005620/*/eeg/*awake*.vhdr"))
    got = everyone(alpha, awake + [p.replace("awake_acq-EC", "sed_acq-rest_run-1") for p in awake])
    # Not everyone has the same electrodes.
    names = [n for n in got[0][0] if all(n in g[0] for g in got)]
    x = np.array([[v[l.index(n)] for n in names] for l, v in got]).reshape(2, len(awake), -1)
    change = x[1] - x[0]
    at = lambda sites: [names.index(s) for s in sites]
    front, back = change[:, at(FRONT)].mean(1), change[:, at(BACK)].mean(1)
    print(f"{len(awake)} people, {len(names)} electrodes that all have; change of alpha power as log10, sedated against awake")
    against_zero("front", front, "")
    against_zero("back", back, "")
    against_zero("front minus back", front - back, "")
    test = bleeg.cluster_test(change[:, :, None], neighbours=bleeg.neighbours(names), permutations=5000)
    for c in test.clusters[:3]: print(f"cluster of {len(c.lines)} electrodes, {'more' if c.mass > 0 else 'less'} alpha, p = {c.p:.2g}: {' '.join(names[i] for i in c.lines)}")
    m = by_mne(awake[0])
    agree([(got[0][1][got[0][0].index(n)], v) for n, v in zip(*m)], 1e-6)
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "figures", "sedation.svg"), "w", encoding="utf-8") as f:
        f.write(bleeg.topography(change.mean(0) * 10, names, title="Alpha power, sedated against awake", unit="dB", kind="signed"))
