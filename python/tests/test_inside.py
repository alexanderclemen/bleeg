"""Contacts inside the skull, and power in a band."""
import numpy as np
import pytest

import bleeg
from bleeg import EegError
from conftest import INSIDE


def test_contacts(inside):
    r = bleeg.open(inside)
    assert [c.kind for c in r.signals] == ["contact"] * 9 + ["volts"]
    assert [c.shaft for c in r.signals] == ["LAH"] * 5 + ["F'"] * 4 + [""]
    assert [l.label for l in r.montages["shafts"]] == [f"{a}-{b}" for a, b in zip(INSIDE, INSIDE[1:9]) if a[:-1] == b[:-1]]
    raw = r.samples().data
    got = r.samples(reference="average", bad=["LAH2", "F'4"])
    keep = [0, 2, 3, 4, 5, 6, 7]
    assert got.labels == [INSIDE[i] for i in (*keep, 9)]
    assert np.allclose(got.data[:7], raw[keep] - raw[keep].mean(0), rtol=0, atol=1e-9)
    assert (got.data[7] == raw[9]).all()
    # Named channels are given even when they are bad.
    assert r.samples("LAH2", reference="average", bad="LAH2").data.shape == (1, 10000)
    with pytest.raises(EegError) as e:
        r.samples(reference="average", bad=INSIDE[1:])
    assert e.value.code == "no-such-channel"


def test_groups_make_the_whole(inside, monkeypatch):
    r = bleeg.open(inside)
    whole = r.samples(reference="average", power=(70, 150)).data
    monkeypatch.setattr("bleeg._recording.ROOM", 1)
    assert (r.samples(reference="average", power=(70, 150)).data == whole).all()


def test_power_is_what_the_steps_say(inside):
    signal = pytest.importorskip("scipy.signal")
    r = bleeg.open(inside)
    x, total = r.samples("LAH3").data[0], 0
    sos = signal.butter(4, 5, fs=500, output="sos")
    for middle in (75, 85, 95):
        z = (x - x.mean()) * np.exp(2j * np.pi * middle * np.arange(len(x)) / 500)
        z = signal.sosfiltfilt(sos, z.real, padlen=500) + 1j * signal.sosfiltfilt(sos, z.imag, padlen=500)
        total = total + 10 * np.log10(2 * abs(z) ** 2) / 3
    s = r.samples("LAH3", power=(70, 100))
    assert s.units == ["dB"] and np.allclose(s.data[0], total, rtol=0, atol=1e-6)


def test_power_of_a_rhythm(rec):
    awake, closed = (rec.samples("O1", a, a + 10, power=(8, 12)).data.mean() for a in (10, 40))
    assert closed > awake + 6
    for power in ((8, 200), (12, 8), (0, 4)):
        with pytest.raises(EegError) as e:
            rec.samples("O1", power=power)
        assert e.value.code == "bad-band"
    mean = rec.average("Eyes closed", "O1", before=2, after=5, power=(8, 12))
    assert mean.units == ["dB"]
    with pytest.raises(EegError):
        rec.average("Eyes closed", "O1", power=(8, 12), reject=100)


def test_notches(rec):
    one = rec.samples("O1", 20, 40, notch=50).data
    assert (rec.samples("O1", 20, 40, notch=[50]).data == one).all()
    assert (rec.samples("O1", 20, 40, notch=(50, 100)).data != one).any()
    with pytest.raises(EegError):
        rec.samples("O1", notch=[50] * 9)


def test_own_band(rec):
    s = rec.spectrum("O1")
    assert np.allclose(s.band(8, 13), s.bands["alpha"])
