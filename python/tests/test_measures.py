"""Many measures of a long recording at once, and going on after a stop."""
import numpy as np
import pytest

import bleeg
from bleeg import EegError
from conftest import interrupted


def noise(lines=4, seconds=20, rate=256):
    x = np.random.default_rng(1).standard_normal((lines, seconds * rate)).cumsum(1)
    return x - np.linspace(0, 1, x.shape[1]) * x[:, -1:]


def same(a, b):
    return a.names == b.names and all(np.array_equal(getattr(a, f), getattr(b, f), equal_nan=True) for f in ("times", "seconds", "each", "shared", "pairs"))


def test_what_goes_in_comes_out():
    x = noise()
    t = np.arange(x.shape[1]) / 256
    x[1] += 30 * np.sin(2 * np.pi * 10 * t)
    x[2] = 5
    x[3] = x[0] + 0.01 * noise(1)[0]
    m = bleeg.measures(x, 256, average=False, labels=list("abcd"))
    assert m.each.shape == (1, 4, len(m.names)) and m.shared.shape == (1, len(m.shared_names)) and m.pairs.shape == (1, len(m.pair_names), 6)
    assert m.used.tolist() == [[True, True, False, True]] and np.isnan(m.each[0, 2]).all()
    alpha = m["alpha_db"][0]
    # A sine of 30 µV has 450 µV², spread by the window over the 10 bins of the band.
    assert alpha[1] > alpha[0] + 6
    pairs = dict(zip(zip(*np.triu_indices(4, 1)), m.pairs[0, m.pair_names.index("correlation")]))
    assert pairs[0, 3] > 0.999 and np.isnan(pairs[1, 2])
    r = np.corrcoef(x[0], x[1])[0, 1]
    assert abs(pairs[0, 1] - r) < 1e-4
    # Sizes don't change shapes.
    twice = bleeg.measures(2 * x, 256, average=False)
    assert np.allclose(twice["alpha_db"][0, m.used[0]] - alpha[m.used[0]], 20 * np.log10(2), atol=1e-3)
    assert np.allclose(twice["slope"], m["slope"], atol=1e-4, equal_nan=True)
    with pytest.raises(KeyError):
        m["mood"]


def test_a_recording_is_measured_piece_by_piece():
    r = bleeg.open_sample()
    m = r.measures(["O1", "O2", "Fp1"], length=20, every=30, pairs=True, workers=3)
    assert m.times.tolist() == [0, 30, 60, 90] and m.labels == ["EEG O1-Ref", "EEG O2-Ref", "EEG Fp1-Ref"]
    for i, start in enumerate(m.times):
        one = bleeg.measures(r.samples(m.labels, start=start, stop=start + 20).data, 256)
        assert np.allclose(m.each[i], one.each[0], equal_nan=True) and np.allclose(m.pairs[i], one.pairs[0], equal_nan=True)
    assert r.measures("O1", length=60).pairs is None


def test_a_stopped_run_goes_on(tmp_path, monkeypatch):
    r, file = bleeg.open_sample(), tmp_path / "night.measures"
    how = dict(channels=["O1", "O2"], length=10, pairs=True)
    whole = r.measures(**how)
    assert len(r.measures(**how, stop=50, saved=file).times) == 5
    five = file.read_bytes()
    row = (len(five) - five.index(b"\n", 20) - 1) // 5
    # Stopped while the last row was being written, and one with a wrong number in it.
    file.write_bytes(five[:-7])
    measured = []
    engine = type(r._engine)
    call = engine.call
    monkeypatch.setattr(engine, "call", lambda self, name, *a: (measured.append(name) if name == "eeg_measure" else None, call(self, name, *a))[1])
    assert same(r.measures(**how, saved=file), whole) and len(measured) == 8
    full = file.read_bytes()
    assert len(full) == len(five) + 7 * row and full.startswith(five)
    assert same(r.measures(**how, saved=file), whole) and len(measured) == 8
    file.write_bytes(full[: -3 * row] + b"?" + full[1 - 3 * row :])
    assert same(r.measures(**how, saved=file), whole) and len(measured) == 11 and file.read_bytes() == full
    # A stop inside the first line.
    file.write_bytes(full[:30])
    assert same(r.measures(**how, saved=file), whole) and file.read_bytes() == full
    # Other options, and files that are something else, stay as they are.
    other = tmp_path / "diary.txt"
    other.write_text("Dear diary")
    for path, options in ((file, {**how, "hum": 60}), (other, how)):
        before = path.read_bytes()
        with pytest.raises(EegError) as e:
            r.measures(**options, saved=path)
        assert e.value.code == "other-measures" and path.read_bytes() == before


def test_no_piece_runs_across_a_pause(example):
    r = bleeg.open(interrupted(example.read_bytes(), [f"+{t}" for t in [*range(12), *range(200, 211)]]))
    assert r.runs() == [(0, 12), (12, 23)]
    assert r.measures(length=10, every=1).times.tolist() == [0, 1, 2, 12, 13]


def test_senseless():
    r = bleeg.open_sample()
    for how in (dict(length=5), dict(every=0), dict(hum=0), dict(length=float("nan"))):
        with pytest.raises(ValueError):
            r.measures(**how)
    for x, rate, code in ((noise(seconds=9), 256, "too-short"), (noise(), 60, "too-slow")):
        with pytest.raises(EegError) as e:
            bleeg.measures(x, rate)
        assert e.value.code == code
    with pytest.raises(EegError) as e:
        r.measures(length=1000)
    assert e.value.code == "too-short"
    assert not bleeg.measures(np.full((2, 4000), np.nan), 256).used.any()


def test_tangents(tmp_path):
    x = noise(3, 60, 512)
    m = bleeg.measures(x, 512, tangents=True)
    assert m.tangents.shape == (1, 3, 3, len(m.tangent_names)) and np.isfinite(m.tangents).all()
    # What only makes a line larger changes nothing here.
    assert np.allclose(bleeg.measures(3 * x, 512, tangents=True).tangents, m.tangents, atol=2e-3)
    r, file = bleeg.open_sample(), tmp_path / "t.measures"
    how = dict(channels=["O1", "O2"], length=40, tangents=True, saved=file)
    first = r.measures(**how, stop=80)
    whole = r.measures(**how)
    assert whole.tangents.shape[:3] == (3, 2, 2) and np.array_equal(first.tangents, whole.tangents[:2], equal_nan=True)
    assert np.isfinite(whole.tangents[..., [n.startswith("past") for n in whole.tangent_names]]).all()
    assert bleeg.measures(x, 512).tangents is None
