"""The alpha rhythm slows down with age. 150 people from 20 to 70 with closed eyes, EDF.

    python ageing.py FOLDER

Data: OpenNeuro ds005385 (Dortmund Vital Study), CC0, https://doi.org/10.18112/openneuro.ds005385.v1.0.3
Alpha frequency is the centre of gravity of the power from 7 to 13 Hz, the mean of O1, Oz and O2.
"""
import glob, sys
import numpy as np
from scipy import stats
import bleeg
from common import *

SITES = ["O1", "Oz", "O2"]

def centre(f, power):
    w = (f >= 7) & (f <= 13)
    return (f[w] * power[w]).sum() / power[w].sum()

def person(path):
    s = bleeg.open(path).spectrum(SITES, reference="average")
    return centre(s.hz, s.power.mean(0))

def by_mne(path):
    import mne
    raw = mne.io.read_raw_edf(path, preload=True, verbose="error").drop_channels("Status").set_eeg_reference("average", verbose="error")
    n = int(4 * raw.info["sfreq"])
    p, f = mne.time_frequency.psd_array_welch(raw.get_data(SITES) * 1e6, raw.info["sfreq"], n_fft=n, n_overlap=n // 2, window="hamming", verbose="error")
    return centre(f, p.mean(0))

if __name__ == "__main__":
    ages = {r["participant_id"]: int(r["age"]) for r in rows(f"{sys.argv[1]}/ds005385/participants.tsv")}
    paths = sorted(glob.glob(f"{sys.argv[1]}/ds005385/*/ses-1/eeg/*.edf"))
    age, hz = np.array([ages[p.split("/")[-4]] for p in paths]), np.array(everyone(person, paths))
    for low in range(20, 70, 10):
        w = (age >= low) & (age < low + 10 + (low == 60))
        print(f"{low} to {low + 9 + (low == 60)}: {w.sum()} people, {hz[w].mean():.2f} Hz")
    r, fit = stats.pearsonr(age, hz), stats.linregress(age, hz)
    ci = r.confidence_interval()
    print(f"r = {r.statistic:.2f} (95 % interval {ci.low:.2f} to {ci.high:.2f}), p = {r.pvalue:.2g}, {fit.slope * 10:.3f} Hz per ten years")
    agree(list(zip(hz[::10], everyone(by_mne, paths[::10]))), 1e-6)
    fig, ax = figure()
    ax.scatter(age, hz, s=26, color=BLUE, edgecolor="white", linewidth=.8)
    x = np.array([20, 70])
    ax.plot(x, fit.intercept + fit.slope * x, color=INK)
    ax.set(xlabel="Age in years", ylabel="Alpha frequency, Hz", title=f"Each dot is a person; r = {r.statistic:.2f}")
    save(fig, "ageing")
