"""The made-up example through every function: pytest python/tests"""
import io
import pickle
import re
from pathlib import Path

import numpy as np
import pytest

import bleeg
from conftest import interrupted
from bleeg import EegError, Note


def test_opens_from_everywhere(example):
    data = example.read_bytes()
    with open(example, "rb") as f:
        for source in (example, str(example), f, io.BytesIO(data), data, bytearray(data), memoryview(data)):
            r = bleeg.open(source)
            assert (r.format, r.seconds, len(r.signals), r.cut_short) == ("EDF", 120, 20, False)
            assert r.samples("O1", 31, 32).data.shape == (1, 256)
    assert r.channels[0].label == "EEG Fp1-Ref" and r.channels[0].name == "Fp1"
    assert r.channels[19].kind == "volts"
    assert [(n.at, n.text) for n in r.notes()] == [(0.5, "Eyes open"), (30, "Eyes closed"), (75, "Eyes open")]


def test_reads_only_what_is_needed(example):
    class Counting(io.BytesIO):
        total = 0

        def read(self, n=-1):
            Counting.total += n
            return super().read(n)

    r = bleeg.open(Counting(example.read_bytes() + bytes(20 << 20)))
    Counting.total = 0
    r.samples(["O1"], 60, 61, low=1)
    assert 0 < Counting.total < 12 * r._size


def test_samples(rec):
    s = rec.samples(["O1", 17, rec.channels[17]], start=31, stop=32.5)
    assert s.data.shape == (3, 384) and s.rate == 256 and s.start == 31
    assert s.times[0] == 31 and s.times[-1] == 32.5 - 1 / 256
    assert s.labels == ["EEG O1-Ref"] * 3 and s.units == ["µV"] * 3
    assert (s.data == s.data[0]).all() and s.data.std() > 1
    assert rec.samples().data.shape == (20, 120 * 256)
    assert rec.samples("O1", 100, 1e9).data.shape == (1, 20 * 256)


def test_pieces_make_the_whole(rec, monkeypatch):
    whole = rec.samples(start=3.3, stop=99.7).data
    filtered = rec.samples(start=3.3, stop=99.7, low=1, high=40).data
    monkeypatch.setattr("bleeg._recording.PIECE_SAMPLES", 7777)
    monkeypatch.setattr("bleeg._recording.ROOM", 1)
    assert (rec.samples(start=3.3, stop=99.7).data == whole).all()
    assert (rec.samples(start=3.3, stop=99.7, low=1, high=40).data == filtered).all()
    monkeypatch.setattr("bleeg._recording.MOST_ROOM", 1)
    with pytest.raises(EegError) as e:
        rec.samples(low=1)
    assert e.value.code == "no-memory"


def test_filters_and_references(rec):
    window = dict(start=40, stop=42)
    raw = rec.samples("O1", low=5, **window).data
    assert rec.samples("O1", low=5, high=5, **window).data.std() < raw.std() / 2
    head = rec.channels[:19]
    assert np.abs(rec.samples(head, reference="average", **window).data.sum(0)).max() < 1e-9
    f7, t3, cz = rec.samples(["F7", "T3", "Cz"], **window).data
    assert (rec.samples("F7-T3", **window).data == f7 - t3).all()
    assert len(rec.montages["longitudinal"]) == 18 and rec.montages["longitudinal"][1].label == "F7-T3"
    assert (rec.samples(rec.montages["longitudinal"][1], **window).data == f7 - t3).all()
    assert (rec.samples("F7", reference="Cz", **window).data == f7 - cz).all()
    assert np.allclose(rec.samples("F7", reference=["T3", 9], **window).data, f7 - (t3 + cz) / 2, atol=1e-12)


@pytest.mark.parametrize("call, code", [
    (lambda r: r.samples("Nose"), "no-such-channel"),
    (lambda r: r.samples(99), "no-such-channel"),
    (lambda r: r.samples(-1), "no-such-channel"),
    (lambda r: r.samples(len(r.channels) - 1), "no-such-channel"),
    (lambda r: r.samples([]), "no-signals"),
    (lambda r: r.samples("F7", reference="ears"), "no-such-channel"),
    (lambda r: r.samples("F7", reference="T3-Cz"), "no-such-channel"),
    (lambda r: r.samples("F7", 5, 5), "bad-window"),
    (lambda r: r.samples("F7", -1), "bad-window"),
    (lambda r: r.samples("F7", float("nan")), "bad-window"),
    (lambda r: r.samples("F7", 500), "bad-window"),
    (lambda r: r.spectrum("F7", 0, 2), "too-short"),
    (lambda r: r.spectrum("F7", during="Asleep"), "too-short"),
])
def test_wrong_questions(rec, call, code):
    with pytest.raises(EegError) as e:
        call(rec)
    assert e.value.code == code and len(str(e.value)) > 20
    assert pickle.loads(pickle.dumps(e.value)).code == code


def test_files_that_cannot_be_read(example):
    d = example.read_bytes()
    timeless, mixed = interrupted(d, ["+0", "+1", "", "+30"]), interrupted(d, ["+0", "+30", "+1"])
    for bad, code in ((bytes(10), "not-edf"), (b"", "not-edf"), (d[:1000], "cut-short"), (d[:5632], "no-data"), (timeless, "interrupted"), (mixed, "overlap")):
        with pytest.raises(EegError) as e:
            bleeg.open(bad)
        assert e.value.code == code
    assert bleeg.open(d[: 5632 + 10304 * 3 + 50]).cut_short
    with pytest.raises(FileNotFoundError):
        bleeg.open("nothing-here.edf")


def test_damaged_files_never_crash(example):
    d, random = np.frombuffer(example.read_bytes(), np.uint8), np.random.default_rng(1)
    for _ in range(300):
        bad = d.copy()
        bad[random.integers(0, 5632, 3)] = random.integers(0, 256, 3)
        bad[random.integers(0, len(d), 50)] = random.integers(0, 256, 50)
        try:
            r = bleeg.open(bad[: random.integers(5000, len(d))])
            r.notes()
            r.samples(r.signals[0], 0, 1, low=1)
        except EegError as e:
            assert e.code != "engine"


def test_sample_rates_that_differ(example):
    # The last signal with half its samples, the rest of the record going to the annotations.
    d = bytearray(example.read_bytes())
    n = int(d[252:256])
    at = 256 + 216 * n
    counts = [int(d[at + 8 * i : at + 8 * i + 8]) for i in range(n)]
    d[at + 8 * 19 : at + 8 * 21] = f"{counts[19] // 2:<8}{counts[20] + counts[19] // 2:<8}".encode()
    r = bleeg.open(bytes(d))
    with pytest.raises(EegError) as e:
        r.samples()
    assert e.value.code == "mixed-rates"
    got = {rate: r.samples(lines, 0, 2).data.shape for rate, lines in r.by_rate().items()}
    assert got == {256: (19, 512), 128: (1, 256)}


def test_spectrum(rec):
    o1 = rec.spectrum("O1")
    assert o1.segments == 59 and o1.hz[40] == 10 and o1.power.shape == (1, 513)
    assert list(o1.bands) == list(bleeg.BANDS)
    assert rec.stretches("Eyes closed") == [(30, 75)]
    assert rec.stretches("Eyes open") == [(0.5, 30), (75, 120)]
    assert rec.stretches("N2", [Note(5, 10, "N2")]) == [(5, 15)]
    closed, opened = rec.spectrum("O1", during="Eyes closed"), rec.spectrum("O1", during="Eyes open")
    assert closed.bands["alpha"][0] > 10 * opened.bands["alpha"][0]
    assert closed.power[0].argmax() == 40
    assert len(rec.spectrum().labels) == 20
    # The same from an array.
    s = rec.samples("O1")
    again = bleeg.spectrum(s.data[0], s.rate, labels=s.labels)
    assert np.allclose(again.power, o1.power, rtol=1e-12) and again.labels == o1.labels


def test_arrays_of_any_kind():
    x = np.random.default_rng(2).normal(size=(2000, 3))
    want = bleeg.spectrum(np.ascontiguousarray(x.T), 200)
    assert (bleeg.spectrum(x.T, 200).power == want.power).all()  # not contiguous
    assert np.allclose(bleeg.spectrum(x.T.astype(np.float32), 200).power, want.power, rtol=1e-5)
    for bad in (dict(data=np.zeros((2, 2, 2)), rate=1), dict(data=x, rate=0), dict(data=x, rate=9, segment=-1), dict(data=x, rate=9, labels=["a"])):
        with pytest.raises(ValueError):
            bleeg.spectrum(**bad)


def test_svg(rec):
    s = rec.svg(start=28, stop=38, low=0.5, high=70, notch=50)
    assert re.match(r"^<svg [\s\S]*Eyes closed[\s\S]*</svg>\n$", s) and s.count("stroke-linejoin") == 20
    assert "Eyes open" in rec.svg()


def test_deidentify(rec, example, tmp_path):
    out = tmp_path / "clean.edf"
    rec.deidentify(out, remove_notes=True)
    d, c = out.read_bytes(), bleeg.open(out)
    assert d[8:88].strip() == b"X X X X" and d[88:168].strip() == b"Startdate X X X X"
    assert (c.date, c.time, c.notes()) == ("01.01.85", rec.time, [])
    assert (c.samples().data == rec.samples().data).all()
    rec.deidentify(out, keep_date=True)
    assert bleeg.open(out).date == rec.date and len(bleeg.open(out).notes()) == 3
    before = example.read_bytes()
    with open(example, "rb") as f:
        for r in (bleeg.open(example), bleeg.open(f)):
            with pytest.raises(ValueError):
                r.deidentify(example)
    assert example.read_bytes() == before


def test_codes_match_the_javascript():
    js = Path(__file__).parents[2] / "js/src/engine.js"
    if not js.exists():
        pytest.skip("not in the repository")
    from bleeg._engine import NAMES

    assert re.findall(r"'([^']+)'", re.search(r"const NAMES = \[(.*?)\]", js.read_text(), re.DOTALL)[1]) == NAMES
