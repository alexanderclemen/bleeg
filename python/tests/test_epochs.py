import numpy as np
import pytest

import bleeg
from bleeg import EegError, Note


def test_epochs_are_the_samples_around_events(rec):
    e = rec.epochs(["Eyes closed", "Eyes open"], ["O1", "Cz"], before=0.5, after=1, baseline=None)
    assert e.data.shape == (3, 2, 385) and e.count == 3
    assert [k.text for k in e.kept] == ["Eyes open", "Eyes closed", "Eyes open"]
    assert e.times[0] == -0.5 and e.times[-1] == 1
    for one, event in zip(e.data, e.kept):
        s = rec.samples(["O1", "Cz"], event.at - 0.5, event.at + 1 + 1 / 256)
        assert (one == s.data).all()
    based = rec.epochs(["Eyes closed", "Eyes open"], ["O1", "Cz"], before=0.5, after=1)
    assert np.abs(based.data[:, :, :129].mean(2)).max() < 1e-9


def test_average(rec):
    notes = [Note(float(t), 0, "x") for t in np.arange(0.1, 119, 0.7)]
    how = dict(notes=notes, low=1, high=40, reference="average", reject=100)
    e, a = rec.epochs("x", rec.channels[:19], **how), rec.average("x", rec.channels[:19], **how)
    assert a.count == e.count > 10 and a.dropped == e.dropped and a.dropped[0].why == "outside"
    assert a.mean.shape == (19, 257) and a.labels == e.labels
    assert np.allclose(a.mean, e.data.mean(0), atol=1e-10)
    assert np.allclose(a.error, e.data.std(0, ddof=1) / np.sqrt(e.count), atol=1e-10)


def test_nothing_left(rec):
    a, e = rec.average("Eyes closed", "O1", reject=0.001), rec.epochs("Eyes closed", "O1", reject=0.001)
    assert a.count == e.count == 0 and np.isnan(a.mean).all() and e.data.shape == (0, 1, 257)
    assert [d.why for d in a.dropped] == ["too-large"]


@pytest.mark.parametrize("how, code", [
    (dict(events="Asleep"), "not-found"), (dict(events=[]), "not-found"), (dict(events="Eyes closed", reject=-1), "bad-epoch"),
    (dict(events="Eyes closed", before=-1, after=0.5), "bad-epoch"), (dict(events="Eyes closed", baseline=(3, 4)), "bad-epoch"),
])
def test_wrong_questions(rec, how, code):
    with pytest.raises(EegError) as e:
        rec.epochs(**how)
    assert e.value.code == code


def test_against_mne(request):
    path = request.config.getoption("--recording")
    if not path:
        pytest.skip("give one with --recording")
    mne = pytest.importorskip("mne")
    mne.set_log_level("ERROR")
    rec, raw = bleeg.open(path), mne.io.read_raw_edf(path, preload=True, stim_channel=False)
    if not rec.notes():
        pytest.skip("no annotations")
    text = rec.notes()[-1].text
    events, _ = mne.events_from_annotations(raw, {text: 1})
    theirs = mne.Epochs(raw, events, tmin=-0.2, tmax=0.8, baseline=(None, 0), picks="all", preload=True)
    ours = rec.epochs(text)
    assert ours.data.shape == theirs.get_data(copy=False).shape
    assert np.abs(ours.data - theirs.get_data(copy=False) * 1e6).max() < 1e-9
