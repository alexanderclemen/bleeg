"""Recordings by Nihon Kohden, Persyst and EGI, made by tests/clinic/make.py."""
import shutil
from pathlib import Path

import numpy as np
import pytest

import bleeg
from bleeg import EegError

HERE = Path(__file__).parents[2] / "tests" / "clinic"
CASES = {
    "ward.EEG": ("Nihon Kohden", ["Fp1", "Cz", "Input 9", "DC01"], 10, "23.59.58", ["REC START", "eyes open, and a long text", "REC START", "Müde"]),
    "many.EEG": ("Nihon Kohden", ["Fp1", "Fz", "Pz"], 10, "23.59.58", ["REC START", "eyes open, and a long text", "REC START", "Müde"]),
    "night.lay": ("Persyst", ["Fp1-Ref", "Cz-Ref", "ECG-Ref"], 10, "23.59.58", ["seizure, left", "over"]),
    "net.mff": ("EGI", ["E1", "E2", "E3", "E4", "Vertex Reference"], 10, "23.59.58", ["DIN1", "a&b"]),
}


@pytest.mark.parametrize("name", CASES)
def test_reads(name):
    kind, labels, lasts, time, texts = CASES[name]
    for source in (HERE / name, str(HERE / name)):
        r = bleeg.open(source)
        assert (r.format, r.date, r.time, r.seconds, r.cut_short) == (kind, "29.02.24", time, 3, False)
        assert [c.label for c in r.channels] == labels and [(p.at, p.lasts) for p in r.pauses] == [(2, lasts)]
        assert [n.text for n in r.notes()] == texts
    # Across the pause and across blocks; DC01 has another scale.
    x = r.samples([0, 1, 2], 1.5, 2.8).data
    assert np.allclose(x, [[100 * i + k % 50 for k in range(150, 280)] for i in range(3)], atol=0.05)


def test_events_and_places():
    r = bleeg.open(HERE / "net.mff")
    assert [(n.at, n.lasts) for n in r.notes()] == [(1, 0), (2.5, 0.5)]
    a, b = r.channels[0].place, r.channels[1].place
    # The middle of the head lies a millimetre to the side.
    assert np.isclose(a[0], -b[0], atol=0.003) and a[0] < 0 < a[1] == pytest.approx(b[1])


def test_what_is_missing(tmp_path):
    shutil.copy(HERE / "night.lay", tmp_path / "a.lay")
    with pytest.raises(EegError, match=r"\.dat") as e:
        bleeg.open(tmp_path / "a.lay")
    assert e.value.code == "no-samples"
    # Renaming both leaves the old name inside, and names and events of the other are optional.
    shutil.copy(HERE / "night.dat", tmp_path / "a.dat")
    assert bleeg.open(tmp_path / "a.lay").seconds == 3
    shutil.copy(HERE / "ward.EEG", tmp_path / "a.EEG")
    r = bleeg.open(tmp_path / "a.EEG")
    assert [c.label for c in r.channels] == ["Fp1", "Cz", "O1", "DC01"] and not r.notes()
    assert bleeg.open((HERE / "ward.EEG").read_bytes()).seconds == 3


def test_a_copy_that_broke_off(tmp_path):
    d = (HERE / "ward.EEG").read_bytes()
    (tmp_path / "a.EEG").write_bytes(d[:-205])
    r = bleeg.open(tmp_path / "a.EEG")
    assert r.cut_short and r.seconds == 2.79


def test_a_copy_can_be_saved(tmp_path):
    bleeg.open(HERE / "net.mff").save(tmp_path / "a.vhdr")
    r = bleeg.open(tmp_path / "a.vhdr")
    assert r.seconds == 3 and np.allclose(r.samples([1]).data[0, :3], [100, 101, 102])
    with pytest.raises((ValueError, EegError)):
        shutil.copy(HERE / "ward.EEG", tmp_path / "b.EEG")
        (tmp_path / "b.EEG").rename(tmp_path / "b.eeg")
        bleeg.open(tmp_path / "b.eeg").save(tmp_path / "b.vhdr")
