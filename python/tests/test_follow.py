"""Following a sound."""
import io
import struct

import numpy as np
import pytest

import bleeg
from bleeg import EegError


def wav(x, rate, sort, bits):
    """Frames × channels between -1 and 1 as a WAV file."""
    if sort == 3:
        data = x.astype("<f4").tobytes()
    elif bits == 8:
        data = np.round(x * 127 + 128).astype(np.uint8).tobytes()
    else:
        whole = np.round(x * (2 ** (bits - 1) - 1)).astype("<i4")
        data = whole.tobytes() if bits == 32 else whole.view(np.uint8).reshape(-1, 4)[:, : bits // 8].tobytes()
    frame = x.shape[1] * bits // 8
    head = struct.pack("<HHIIHH", sort, x.shape[1], rate, rate * frame, frame, bits)
    return b"RIFF" + struct.pack("<I", 0) + b"WAVELIST" + struct.pack("<I", 3) + b"abc\0fmt " + struct.pack("<I", 16) + head + b"data" + struct.pack("<I", len(data)) + data


@pytest.mark.parametrize(("sort", "bits", "most"), [(1, 8, 0.02), (1, 16, 1e-4), (1, 24, 1e-6), (1, 32, 1e-6), (3, 32, 1e-6)])
def test_loudness_of_every_kind_of_file(tmp_path, sort, bits, most):
    t = np.arange(8000) / 8000
    x = np.stack([np.sin(2 * np.pi * 400 * t) * (t < 0.5), np.zeros(8000)], axis=1)
    got = bleeg.loudness(io.BytesIO(wav(x, 8000, sort, bits)), 100)
    # 10 ms hold four whole waves, whose mean square is a half, on one of two channels.
    want = np.where(np.arange(100) < 50, 0.25**0.3, 0)
    assert np.abs(got - want)[np.r_[1:50, 51:100]].max() < (0.06 if bits == 8 else most)
    (tmp_path / "a.wav").write_bytes(wav(x, 8000, sort, bits))
    np.testing.assert_allclose(bleeg.loudness(tmp_path / "a.wav", 100, start=0.2, seconds=0.5), got[20:70], atol=1e-9)


def test_not_a_sound():
    for data in (b"", b"RIFF0000WAVE", b"ID3" + bytes(100), wav(np.zeros((10, 1)), 8000, 7, 16), wav(np.zeros((10, 1)), 8000, 1, 16)[:40]):
        with pytest.raises(EegError):
            bleeg.loudness(io.BytesIO(data), 100)


def test_a_response_is_found():
    rng = np.random.default_rng(3)
    x = bleeg.smooth(rng.normal(size=(2, 12000)), 100, low=1, high=15)
    y = np.stack([3 * np.roll(x[0], 12), np.roll(x[1], -4), 0 * x[0]]) + rng.normal(size=(3, 12000))
    f = bleeg.follow(x, y, 100, permutations=99)
    assert f.weights.shape == (3, 2, 61) and f.times[0] == -0.1 and f.times[-1] == 0.5
    assert f.times[f.weights[0, 0].argmax()] == 0.12 and f.times[f.weights[1, 1].argmax()] == -0.04
    assert f.fit[0] > 0.5 and f.p[0] == 0.01 and f.p[2] > 0.05
    one = bleeg.follow(x[0], y[0], 100, permutations=0, ridge=0.5, spans=[(0, 5000), (6000, 12000)])
    assert one.weights.shape == (1, 1, 61) and one.ridge == 0.5 and np.isnan(one.p).all()


def test_what_makes_no_sense():
    x = np.random.default_rng(1).normal(size=3000)
    for call in (lambda: bleeg.follow(x, x[:-1], 100), lambda: bleeg.follow(x, x, 0), lambda: bleeg.follow(x, x, 100, before=0, after=0)):
        with pytest.raises(ValueError):
            call()
    for y, how in ((x[:300], {}), (x, {"spans": [(0, 4000)]}), (x, {"after": 40})):
        with pytest.raises(EegError):
            bleeg.follow(x[: len(y)], y, 100, **how)
    np.testing.assert_allclose(bleeg.smooth(bleeg.open_sample().samples("O1").data, 256, low=1, high=30), bleeg.open_sample().samples("O1", low=1, high=30).data, atol=1e-6)
