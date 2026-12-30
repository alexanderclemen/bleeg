"""Interrupted recordings (EDF+D) count recorded time and keep their runs apart."""
from datetime import timedelta

import numpy as np
import pytest

import bleeg
from conftest import interrupted


@pytest.fixture
def paused(example):
    late = [f"+{t}" for t in range(200, 210)]
    late[3] += "|+203.5=Eyes closed|+100=in between"
    return bleeg.open(interrupted(example.read_bytes(), [f"+{t}" for t in range(10)] + late))


def test_times(paused):
    assert paused.seconds == 20 and paused.pauses == [bleeg.Pause(10, 190)]
    assert paused.runs() == [(0, 10), (10, 20)]
    assert [paused.elapsed(t) for t in (0, 9.5, 10, 12)] == [0, 9.5, 200, 202]
    assert [(n.at, n.text) for n in paused.notes()] == [(10, "in between"), (13.5, "Eyes closed")]


def test_samples_and_spectrum(paused, rec, example):
    assert (paused.samples().data == rec.samples(stop=20).data).all()
    # Up to the pause filters see nothing behind it.
    first = bleeg.open(interrupted(example.read_bytes(), [f"+{t}" for t in range(10)]))
    assert (paused.samples("O1", stop=10, low=1).data == first.samples("O1", low=1).data).all()
    assert paused.spectrum("O1").segments == 8  # 20 s in one piece would hold nine
    assert "Pause of 0:03:10" in paused.svg(start=5, stop=15)


def test_no_epoch_across_a_pause(paused):
    notes = [bleeg.Note(9.5, 0, "x"), bleeg.Note(10.1, 0, "x"), bleeg.Note(12, 0, "x")]
    e = paused.epochs("x", "O1", notes=notes)
    assert [(d.at, d.why) for d in e.dropped] == [(9.5, "pause"), (10.1, "pause")] and e.count == 1


def test_a_clean_copy_keeps_the_pauses(paused, tmp_path):
    paused.deidentify(tmp_path / "c.edf", remove_notes=True)
    c = bleeg.open(tmp_path / "c.edf")
    assert c.pauses == paused.pauses and c.notes() == []


def test_marked_but_without_a_pause(rec, example):
    d = example.read_bytes()
    r = bleeg.open(d[:192] + b"EDF+D" + d[197:])
    assert r.pauses == [] and r.runs() == [(0, 120)] and r.notes() == rec.notes()
    assert (r.samples(low=1).data == rec.samples(low=1).data).all()


def test_to_mne(paused):
    mne = pytest.importorskip("mne")
    raw = paused.to_mne()
    assert [(a["onset"], a["description"]) for a in raw.annotations if "boundary" in a["description"]] == [(10, "BAD boundary"), (10, "EDGE boundary")]
    assert paused.to_mne(start=12).info["meas_date"] - raw.info["meas_date"] == timedelta(seconds=202)
    # MNE's filter treats the runs apart too.
    ours = mne.filter.filter_data(raw.get_data()[:, : 10 * 256], 256, 1, 40, method="iir", verbose="error")
    assert np.allclose(raw.filter(1, 40, method="iir", picks="all", verbose="error").get_data()[:, : 10 * 256], ours, atol=1e-15)


def test_a_late_first_record_leaves_no_rounding_error(example):
    late = bytearray(interrupted(example.read_bytes(), ["+0.25", *[f"+{t}.25" for t in range(1, 8)], "+8.25|+8.204=x"]))
    late[192:197] = b"EDF+C"
    # 8.204 - 0.25 is 7.954000000000001 in floating point.
    assert [n.at for n in bleeg.open(bytes(late)).notes()] == [7.954]
