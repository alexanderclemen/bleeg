"""Independent components, and recordings without some of them."""
import numpy as np
import pytest

import bleeg
from bleeg import EegError
from conftest import night

rec = bleeg.open_sample()
HEADS = rec.channels[:19]


@pytest.fixture(scope="module")
def taken():
    return rec.ica()


def test_the_blinks_are_one_component(taken):
    assert taken.labels == [c.label for c in HEADS] and taken.components == 19
    assert taken.blinks.against == ["EEG Fp1-Ref", "EEG Fp2-Ref"] and len(taken.blinks.found) == 1
    assert taken.heartbeats.against == ["ECG"] and taken.heartbeats.found == []
    # How the example mixes them into its electrodes.
    blink = [1, 1, .45, .4, .4, .4, .45, .1, .12, .12, .12, .1, .03, .03, .03, .03, .03, 0, 0]
    assert np.corrcoef(taken.mixing[:, taken.blinks.found[0]], blink)[0, 1] > 0.995


def test_cleaning_is_what_the_matrices_say(taken):
    x, k = rec.samples(HEADS).data, taken.blinks.found
    want = x - taken.mixing[:, k] @ (taken.unmixing[k] @ (x - taken.mean[:, None]))
    how = dict(without=(taken, k))
    assert np.abs(rec.samples(HEADS, **how).data - want).max() < 1e-9
    assert np.abs(rec.samples("Fp1-F7", **how).data - (want[0] - want[[c.name for c in HEADS].index("F7")])).max() < 1e-9
    assert (rec.samples("ECG", **how).data == rec.samples("ECG").data).all()
    average = rec.samples("Fp1", reference="average", **how).data
    assert np.abs(average - (want[0] - want.mean(0))).max() < 1e-9
    # Nothing to leave out, and everything twice.
    assert (rec.samples(HEADS, without=(taken, [])).data == x).all()
    assert (rec.samples(HEADS, without=(taken, np.array(k * 2))).data == rec.samples(HEADS, **how).data).all()


def test_every_method_takes_it(taken, tmp_path):
    how = dict(without=(taken, taken.blinks.found))
    before, after = (rec.spectrum("Fp1", 0, 28, **h).bands["delta"][0] for h in ({}, how))
    assert after < 0.3 * before
    clean = rec.samples("Fp1", **how).data[0]
    e = rec.epochs("Eyes closed", "Fp1", baseline=None, **how)
    assert np.abs(e.data[0, 0] - clean[30 * 256 + np.round(e.times * 256).astype(int)]).max() < 1e-9
    assert np.allclose(rec.average("Eyes closed", "Fp1", baseline=None, **how).mean, e.data[0])
    assert rec.svg(**how) != rec.svg()


def test_to_mne(taken):
    pytest.importorskip("mne")
    how = dict(without=(taken, taken.blinks.found))
    assert np.allclose(rec.to_mne(**how).get_data() * 1e6, rec.samples(**how).data, rtol=1e-12)


def test_filtering_in_groups_gives_the_same(taken, monkeypatch):
    how = dict(low=1, high=40, reference="average", without=(taken, [0, 3]))
    whole = rec.samples(**how).data
    monkeypatch.setattr("bleeg._recording.ROOM", 1)
    assert (rec.samples(**how).data == whole).all()


def test_an_average_reference_takes_one_away():
    got = rec.ica(stop=60, reference="average")
    assert got.components == 18
    page = rec.samples(HEADS, 0, 10, reference="average", without=(got, got.blinks.found)).data
    assert np.abs(page.mean(0)).max() < 1e-9


@pytest.mark.parametrize("call, code", [
    (lambda i: rec.samples(without=(i, [19])), "no-such-component"),
    (lambda i: rec.samples(without=(i, [-1])), "no-such-component"),
    (lambda i: rec.ica("F7-T3"), "no-such-channel"),
    (lambda i: rec.ica([]), "no-signals"),
    (lambda i: rec.ica(stop=0.1), "too-few"),
])
def test_wrong_questions(taken, call, code):
    with pytest.raises(EegError) as e:
        call(taken)
    assert e.value.code == code


def test_components_and_channels_of_another_recording(taken, tmp_path):
    other = bleeg.open(night(tmp_path))
    for call in (lambda: other.samples(without=(taken, [0])), lambda: other.samples(rec.channels[0]), lambda: other.samples(rec.montages["longitudinal"])):
        with pytest.raises(EegError) as e:
            call()
        assert e.value.code == "no-such-channel"


def test_too_much_is_refused_before_it_is_loaded(monkeypatch):
    monkeypatch.setattr("bleeg._ica.MOST", 1000)
    with pytest.raises(EegError) as e:
        rec.ica()
    assert e.value.code == "no-memory"


def test_numbers_that_are_none(tmp_path):
    path = night(tmp_path, kind="IEEE_FLOAT_32")
    x = np.random.default_rng(1).normal(size=(1000, 2)).astype("<f4")
    x[500] = np.nan
    (tmp_path / "night.eeg").write_bytes(x.tobytes())
    try:
        got = bleeg.open(path).ica()
        assert np.isfinite(got.unmixing).all() and np.isfinite(got.mean).all()
    except EegError as e:
        assert e.code != "engine"
