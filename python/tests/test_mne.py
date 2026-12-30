"""The bridge to MNE, and the numbers against it:

    pytest python/tests --recording S001R04.edf     from https://physionet.org/content/eegmmidb/1.0.0/
"""
from datetime import datetime, timezone

import numpy as np
import pytest

import bleeg

mne = pytest.importorskip("mne")
mne.set_log_level("ERROR")


def test_types_units_and_annotations(rec):
    raw = rec.to_mne(start=20, stop=80)
    assert raw.info["sfreq"] == 256 and raw.n_times == 60 * 256
    assert raw.ch_names[:2] == ["Fp1", "F7"] or raw.ch_names[0] == "Fp1"
    assert raw.get_channel_types()[:19] == ["eeg"] * 19 and raw.get_channel_types()[19] == "ecg"
    assert np.allclose(raw.get_data() * 1e6, rec.samples(start=20, stop=80).data, rtol=1e-12)
    assert [(a["onset"], round(a["duration"], 9), a["description"]) for a in raw.annotations] == [(10, 0, "Eyes closed"), (55, 0, "Eyes open")]
    d, m, y = (int(x) for x in rec.date.split("."))
    h, mi, s = (int(x) for x in rec.time.split("."))
    began = datetime(y + (1900 if y >= 85 else 2000), m, d, h, mi, s, tzinfo=timezone.utc)
    assert (raw.info["meas_date"] - began).total_seconds() == 20
    raw.copy().pick("eeg").set_montage("standard_1020")


def test_names_that_come_twice(rec):
    raw = rec.to_mne(["O1", "O1", "F7-T3"], stop=2, reference=None)
    assert raw.ch_names == ["O1-0", "O1-1", "F7-T3"]


def test_annotations_across_the_edges(rec):
    rec._notes = [bleeg.Note(1, 5, "early"), bleeg.Note(9, 5, "late"), bleeg.Note(0, 1, "before"), bleeg.Note(12, 1, "after")]
    raw = rec.to_mne("O1", 4, 10)
    assert [(a["onset"], a["duration"], a["description"]) for a in raw.annotations] == [(0, 2, "early"), (5, 1, "late")]


def test_spectrum_of_an_mne_array(rec):
    raw = rec.to_mne()
    ours = bleeg.spectrum(raw.get_data() * 1e6, raw.info["sfreq"], labels=raw.ch_names)
    theirs = raw.compute_psd(method="welch", n_fft=1024, n_per_seg=1024, n_overlap=512, window="hamming", picks="all")
    assert np.allclose(ours.hz, theirs.freqs)
    assert np.abs(ours.power[:, 1:] / (theirs.get_data(picks="all")[:, 1:] * 1e12) - 1).max() < 1e-6


@pytest.fixture
def path(request):
    p = request.config.getoption("--recording")
    return p or pytest.skip("give one with --recording")


def test_a_real_recording(path):
    theirs, ours = mne.io.read_raw_edf(path, preload=True, stim_channel=False), bleeg.open(path).to_mne()
    assert ours.info["sfreq"] == theirs.info["sfreq"] and len(ours.ch_names) == len(theirs.ch_names)
    assert np.abs(ours.get_data() - theirs.get_data()).max() < 1e-12  # a millionth of a microvolt
    assert ours.info["meas_date"] == theirs.info["meas_date"]
    assert np.allclose(ours.annotations.onset, theirs.annotations.onset, atol=1e-6)
    assert np.allclose(ours.annotations.duration, theirs.annotations.duration, atol=1e-6)
    assert list(ours.annotations.description) == list(theirs.annotations.description)


def test_a_real_spectrum(path):
    rec, raw = bleeg.open(path), mne.io.read_raw_edf(path, preload=True, stim_channel=False)
    ours = rec.spectrum(rec.signals)
    n = 2 * (len(ours.hz) - 1)
    theirs = raw.compute_psd(method="welch", n_fft=n, n_per_seg=n, n_overlap=n // 2, window="hamming", picks="all").get_data(picks="all")
    # Not 0 Hz: a mean taken away leaves only rounding there. Nor a line that is always 0.
    alive = theirs[:, 1:].max(1) > 0
    assert np.abs(ours.power[alive, 1:] / (theirs[alive, 1:] * 1e12) - 1).max() < 1e-6
