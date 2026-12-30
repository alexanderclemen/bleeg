import numpy as np
import pytest

import bleeg


def test_places_and_neighbours():
    x, y, z = bleeg.place("Cz")
    assert abs(x) < 0.01 and z > 0.08
    assert bleeg.place("Fp1")[0] < 0 < bleeg.place("Fp1")[1]
    assert bleeg.place("ECG") is None
    pairs = bleeg.neighbours(["C3", "Cz", "C4", "Fz", "Pz", "ECG"])
    assert (0, 1) in pairs and all(5 not in p for p in pairs)


def test_topography(rec):
    s = rec.spectrum(rec.channels[:19], during="Eyes closed")
    names = [c.name for c in rec.channels[:19]]
    svg = bleeg.topography(s.bands["alpha"], names, kind="power", unit="µV²", title="Alpha & co")
    assert svg.startswith("<svg ") and "Alpha &amp; co" in svg
    assert bleeg.topography(np.arange(19), names, limit=5) != bleeg.topography(np.arange(19), names, limit=(-9.0, 9.0))
    with pytest.raises(ValueError):
        bleeg.topography([1, 2], names)
    for wrong in (dict(limit=-1), dict(size=1)):
        with pytest.raises(bleeg.EegError) as e:
            bleeg.topography(np.arange(19), names, **wrong)
        assert e.value.code == "bad-map"
    with pytest.raises(bleeg.EegError) as e:
        bleeg.topography([1, 2, 3], ["a", "b", "c"])
    assert e.value.code == "no-places"
