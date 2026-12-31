"""BrainVision recordings: a header, whose samples and markers lie beside it."""
import io
import math
import warnings

import numpy as np
import pytest

import bleeg
from bleeg import EegError, Note
from conftest import night

DATED, UNDATED = "Mk4=New Segment,,501,1,0,20240229101512000000\r\n", "Mk4=New Segment,,501,1,0\r\n"


@pytest.mark.parametrize("orientation", ["MULTIPLEXED", "VECTORIZED"])
@pytest.mark.parametrize("kind", ["INT_16", "INT_32", "IEEE_FLOAT_32"])
def test_every_layout(tmp_path, monkeypatch, orientation, kind):
    path = night(tmp_path, orientation, kind)
    for source in (path, str(path)):
        r = bleeg.open(source)
        assert (r.format, r.date, r.time, r.seconds, r.cut_short, r.missing) == ("BrainVision", "29.02.24", "10.15.00", 4, False, None)
    want = np.stack([0.5 * (np.arange(1000) % 100), 100 + np.arange(1000) % 100])
    assert np.allclose(r.samples().data, want, rtol=1e-15) and r.samples().units == ["µV", "µV"]
    assert np.allclose(r.samples("O1", 2, 3).data, want[1:, 500:750], rtol=1e-15)
    monkeypatch.setattr("bleeg._recording.PIECE_SAMPLES", 77)
    assert np.allclose(r.samples().data, want, rtol=1e-15)
    assert r.notes() == [Note(1, 0, "Stimulus/S  1"), Note(2, 0.5, "Comment/eyes, closed")]
    assert r.stretches("Comment/eyes, closed") == [(2, 2.5)]
    assert "eyes, closed" in r.svg(stop=4)
    with pytest.raises(EegError) as e:
        r.deidentify(tmp_path / "copy")
    assert e.value.code == "only-edf" and not (tmp_path / "copy").exists()


def test_breaks(tmp_path):
    r = bleeg.open(night(tmp_path, more=DATED))
    assert r.pauses == [bleeg.Pause(2, 10)] and r.runs() == [(0, 2), (2, 4)] and r.elapsed(3) == 13
    assert [d.why for d in r.epochs("Stimulus/S  1", before=0.5, after=1.5).dropped] == ["pause"]
    # A filter sees nothing of what lies behind the break.
    data = tmp_path / "night.eeg"
    before = r.samples(stop=2, low=1).data
    data.write_bytes(data.read_bytes()[:2000] + bytes(2000))
    assert (r.samples(stop=2, low=1).data == before).all()
    r = bleeg.open(night(tmp_path, more=UNDATED))
    assert r.pauses[0].at == 2 and math.isnan(r.pauses[0].lasts) and r.runs() == [(0, 2), (2, 4)]


def test_files_are_looked_for_beside_the_header_only(tmp_path):
    folder = tmp_path / "in"
    folder.mkdir()
    path = night(folder)
    head = path.read_bytes()
    for name in ("night.eeg", "night.vmrk"):
        (folder / name).rename(tmp_path / name)
    for name in (b"../night.eeg", str(tmp_path / "night.eeg").encode(), b"..\\night.eeg", b"..", b"", b"."):
        path.write_bytes(head.replace(b"DataFile=night.eeg", b"DataFile=" + name))
        with pytest.raises(EegError) as e:
            bleeg.open(path)
        assert e.value.code == "missing-file"


def test_what_is_missing(tmp_path):
    path = night(tmp_path)
    for wrong in (tmp_path / "night.vmrk", tmp_path / "night.eeg", path.read_bytes(), io.BytesIO(path.read_bytes())):
        with pytest.raises(EegError) as e:
            bleeg.open(wrong)
        assert e.value.code == "missing-file" and "header" in str(e.value)
    (tmp_path / "night.vmrk").write_text("nothing")
    with pytest.raises(EegError) as e:
        bleeg.open(path)
    assert e.value.code == "not-markers"
    (tmp_path / "night.vmrk").unlink()
    with pytest.warns(UserWarning, match="night.vmrk isn't beside") as w:
        r = bleeg.open(path)
    assert w[0].filename == __file__
    assert (r.missing, r.date, r.notes(), r.pauses) == ("night.vmrk", "", [], [])
    (tmp_path / "night.eeg").unlink()
    with pytest.raises(EegError, match="belongs to night.eeg"):
        bleeg.open(path)


def test_damaged_files_never_crash(tmp_path):
    path, random = night(tmp_path, more=DATED), np.random.default_rng(1)
    files = {f: f.read_bytes() for f in tmp_path.iterdir()}
    opened = 0
    for _ in range(300):
        for f, d in files.items():
            bad = np.frombuffer(d, np.uint8).copy()
            if f.suffix != ".eeg":
                bad[random.integers(0, len(bad))] = random.integers(0, 256)
            f.write_bytes(bad[: len(d) - random.choice([0, 0, 0, 0, 3, 17])].tobytes())
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                r = bleeg.open(path)
                r.svg(), r.notes(), r.samples(low=1)
            opened += 1
        except EegError as e:
            assert e.code != "engine"
    assert opened > 50


def test_against_mne(tmp_path):
    mne = pytest.importorskip("mne")
    for orientation in ("MULTIPLEXED", "VECTORIZED"):
        path = night(tmp_path, orientation, more=DATED)
        theirs, ours = mne.io.read_raw_brainvision(path, verbose="error"), bleeg.open(path).to_mne()
        assert ours.ch_names == theirs.ch_names and ours.info["sfreq"] == theirs.info["sfreq"]
        assert ours.info["meas_date"] == theirs.info["meas_date"]
        assert np.abs(ours.get_data() - theirs.get_data()).max() < 1e-15
        notes = [[(a["onset"], a["description"]) for a in raw.annotations if "boundary" not in a["description"]] for raw in (ours, theirs)]
        assert notes[0] == notes[1] and len(notes[0]) == 3


def test_a_copy_of_any_recording(rec, tmp_path):
    rec.save(tmp_path / "a.vhdr")
    back = bleeg.open(tmp_path / "a.vhdr")
    np.testing.assert_allclose(back.samples().data, rec.samples().data, rtol=1e-7)
    assert (back.date, back.time, back.seconds) == (rec.date, rec.time, rec.seconds)
    assert [n.at for n in back.notes()] == [n.at for n in rec.notes()]
    back.save(tmp_path / "b.vhdr", ["O1", "Cz-Pz"], 2, 5, low=1, dated=False, notes=[bleeg.Note(3, 1, "BAD, moved")])
    part = bleeg.open(tmp_path / "b.vhdr")
    assert (part.date, part.seconds, [c.name for c in part.channels]) == ("", 3, ["O1", "Cz-Pz"])
    assert part.notes() == [bleeg.Note(1, 1, "Bad Interval/BAD, moved")]
    np.testing.assert_allclose(part.samples().data, back.samples(["O1", "Cz-Pz"], 2, 5, low=1).data, rtol=1e-6, atol=1e-5)
    with pytest.raises(ValueError, match="place of the recording"):
        back.save(tmp_path / "a.vhdr")
    with pytest.raises(ValueError, match="vhdr"):
        rec.save(tmp_path / "a.edf")
