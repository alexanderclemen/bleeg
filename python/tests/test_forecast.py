"""Scoring a forecast, and learning one from the past only."""
import numpy as np
import pytest

import bleeg
from bleeg import EegError

HOUR = 3600


def week(signal, seed=0):
    """A week in pieces of a minute, one every ten, with 8 seizures and four measures that rise ahead of them."""
    rng = np.random.default_rng(seed)
    t = np.arange(7 * 24 * 6) * 600.0
    x = rng.standard_normal((len(t), 4))
    seizures = [(at, at + 60) for at in np.arange(1, 9) * 19.0 * HOUR + rng.uniform(0, HOUR, 8)]
    for at, _ in seizures:
        x[(t < at) & (t > at - HOUR)] += signal
    return x, t, seizures


def test_a_sign_is_found():
    x, t, s = week(1.5)
    f = bleeg.foretell_seizures(x, t, s, clock=8, draws=19)
    assert f.auc > 0.9 and f.warned > 0.8 and f.p == 0.05 and f.seizures == 7
    assert len(f.chance) == 19 and 0.35 < f.chance.mean() < 0.65
    assert set(f.rivals) == {"recent", "clock"} and f.auc > max(f.rivals.values())
    assert set(bleeg.foretell_seizures(x, t, s, draws=0).rivals) == {"recent"}
    # Nothing is told before the first seizure.
    assert np.isnan(f.risk[t < s[0][0]]).all()


def test_no_sign_is_no_sign():
    p = [bleeg.foretell_seizures(*week(0, seed), draws=19, seed=seed).p for seed in range(20)]
    assert sum(v <= 0.05 for v in p) <= 4 and np.mean(p) > 0.3


def test_the_future_changes_nothing():
    x, t, s = week(1)
    f = bleeg.foretell_seizures(x, t, s, draws=0)
    y = x.copy()
    cut = t > s[4][0]
    y[cut] = 100 * np.random.default_rng(5).standard_normal(y[cut].shape)
    g = bleeg.foretell_seizures(y, t, s, draws=0)
    assert np.array_equal(f.risk[~cut], g.risk[~cut], equal_nan=True)


def test_missing_values_and_windows():
    x, t, s = week(1.5)
    x[::50] = np.nan
    x[7, 2] = np.inf
    x = np.c_[x, np.full(len(x), np.nan), np.full(len(x), 3.0)]
    assert bleeg.foretell_seizures(x, t, s, draws=0).auc > 0.9
    # One loud window out of three is enough.
    three = np.random.default_rng(1).standard_normal((len(t), 3, 4))
    three[:, 1] += np.nan_to_num(x[:, :4], posinf=0) * 2
    assert bleeg.foretell_seizures(three, t, s, draws=0).auc > 0.8


def test_a_forecast_of_days():
    rng = np.random.default_rng(2)
    day = np.arange(400)
    # A cycle of about three weeks that wanders, as those in people do.
    risk = np.cos(2 * np.pi * day / 21 + np.cumsum(rng.standard_normal(400)) * 0.25)
    happened = rng.random(400) < 0.1 * (1 + risk)
    good = bleeg.score_forecast(risk, happened)
    assert good.auc > 0.65 and good.p < 0.05 and good.caught > 0.3 and abs(good.chance - 0.5) < 0.05
    assert good.events == happened.sum() and good.count == 400
    # Equal risks everywhere are a coin flip.
    assert bleeg.score_forecast(np.ones(400), happened).auc == 0.5
    hidden = np.where(day % 9 == 0, np.nan, risk)
    assert bleeg.score_forecast(hidden, happened).count == np.isfinite(hidden).sum()
    luck = [bleeg.score_forecast(rng.standard_normal(200), rng.random(200) < 0.1, shifts=100, seed=k).p for k in range(200)]
    assert np.mean(np.array(luck) <= 0.05) < 0.1


def test_wrong_questions():
    x, t, s = week(1)
    for bad in (dict(before=(5, 60)), dict(quiet=0.5), dict(length=0)):
        with pytest.raises(ValueError):
            bleeg.foretell_seizures(x, t, s, **bad)
    with pytest.raises(ValueError):
        bleeg.foretell_seizures(x, t[::-1], s)
    with pytest.raises(ValueError):
        bleeg.foretell_seizures(x, t[1:], s)
    for few in ([], s[:1]):
        with pytest.raises(EegError) as e:
            bleeg.foretell_seizures(x, t, few)
        assert e.value.code == "too-few"
    with pytest.raises(EegError):
        bleeg.score_forecast(np.arange(50.0), np.zeros(50))
    with pytest.raises(ValueError):
        bleeg.score_forecast(np.arange(50.0), np.zeros(49))
