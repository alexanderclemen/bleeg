"""Finding the blinks by independent component analysis and taking them out. One BrainVision and one EDF+ file.

    python3 demos/blinks.py FOLDER [build/bleeg]

Data and citations as in oddball.py (ds006018) and speller.py (erpbci). The eye electrodes only judge the result.
"""
import os, subprocess, sys, tempfile
import mne, numpy as np
from scipy import signal

mne.set_log_level("ERROR")
CASES = [("ds006018/sub-001_task-auditoryoddball_eeg.vhdr", mne.io.read_raw_brainvision, None, ["LM", "RM", "HEL", "HER", "VER"], ("Fp2", "VER"), "Fp1", "Oz"),
         ("erpbci/s06rc01.edf", mne.io.read_raw_edf, ["EARL", "EARR"], ["EARL", "EARR", "VEOGL", "VEOGR", "HEOGL", "HEOGR"], ("Fp1", "VEOGL"), "Fp1", "Oz")]
bad = False
for name, read, ref, other, (over, under), front, back in CASES:
    raw = read(f"{sys.argv[1]}/{name}", preload=True)
    if ref: raw.set_eeg_reference(ref)
    raw.filter(1, None, picks="all", method="iir", iir_params=dict(order=2, ftype="butter", output="sos"))
    fs = raw.info["sfreq"]
    eye = np.diff(raw.get_data([under, over]), axis=0)[0] * 1e6
    y = signal.sosfiltfilt(signal.butter(2, [1, 10], "band", fs=fs, output="sos"), eye)
    at, _ = signal.find_peaks(y, height=100, distance=int(0.3 * fs))
    at = at[(at > 0.6 * fs) & (at < raw.n_times - 0.6 * fs)]
    head = raw.copy().drop_channels(other)
    ica = mne.preprocessing.ICA(20, method="infomax", fit_params=dict(extended=True), random_state=1, max_iter=500).fit(head, decim=round(fs / 500))
    s = ica.get_sources(head).get_data()
    r = np.array([np.corrcoef(c, eye)[0, 1] for c in s])
    k = int(np.argmax(np.abs(r)))
    clean = ica.apply(head.copy(), exclude=[k])
    def height(x, ch):
        v = x.get_data([ch])[0] * 1e6
        return np.mean([v[i - int(.03 * fs):i + int(.03 * fs)].mean() - v[i - int(.5 * fs):i - int(.3 * fs)].mean() for i in at])
    second = np.sort(np.abs(r))[-2]
    print(f"{name}: {len(head.ch_names)} electrodes, {raw.times[-1]:.0f} s, {len(at)} blinks")
    print(f"  one of 20 components follows the eye channel with r = {abs(r[k]):.3f} (the next one {second:.3f}) and holds {100 * ica.get_explained_variance_ratio(head, components=[k])['eeg']:.0f} % of the variance")
    for ch in (front, back): print(f"  mean blink at {ch}: {height(head, ch):7.2f} µV, without that component {height(clean, ch):6.2f} µV")
    if len(sys.argv) > 2 and name.endswith(".edf"):
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "clean.edf")
            r = subprocess.run([sys.argv[2], "ica", f"{sys.argv[1]}/{name}", out, "--remove", "blinks", "--components", "20", "--reference", "+".join(ref)], capture_output=True, text=True)
            if r.returncode: sys.exit(r.stderr)
            print("  bleeg:", r.stderr.strip().replace("\n", "\n         "))
            his = read(out, preload=True).set_eeg_reference(ref).filter(1, None, picks="all", method="iir", iir_params=dict(order=2, ftype="butter", output="sos"))
        for ch in (front, back):
            left = height(his, ch)
            ok = abs(left) < 0.05 * height(head, front)
            bad = bad or not ok
            print(f"  {'ok ' if ok else 'BAD'} mean blink at {ch} in bleeg's cleaned file: {left:6.2f} µV")
        a, b = (x.copy().filter(None, 40, picks="all", method="iir", iir_params=dict(order=2, ftype="butter", output="sos")).get_data([back])[0] for x in (clean, his))
        far = np.ones(len(a), bool)
        for i in at: far[max(0, i - int(.5 * fs)):i + int(.5 * fs)] = False
        print(f"  between blinks both cleaned signals at {back} correlate with r = {np.corrcoef(a[far], b[far])[0, 1]:.4f}")
sys.exit(int(bad))
