"""How the brain follows something that goes on, such as the loudness of speech (temporal response functions)."""
from __future__ import annotations

import math
import os
from collections.abc import Sequence
from dataclasses import dataclass
from typing import BinaryIO

import numpy as np
from numpy.typing import ArrayLike, NDArray

from ._engine import Out, boot, sample_at
from ._files import Source


@dataclass(frozen=True)
class Follow:
    """What ``follow`` finds."""

    #: Lines × signals × delays: what one standard deviation of a signal adds, in the unit of the line.
    weights: NDArray[np.float64]
    #: The delays in seconds, below 0 before the signal.
    times: NDArray[np.float64]
    #: For every line the correlation of the prediction with parts that it wasn't learned from, the mean over these parts.
    fit: NDArray[np.float64]
    #: How often luck predicts any of the lines as well; NaN without permutations.
    p: NDArray[np.float64]
    #: How strongly the weights were held back, per sample.
    ridge: float
    #: Into how many parts the recording was cut.
    parts: int


def _rows(x: ArrayLike) -> NDArray[np.float64]:
    a = np.asarray(x, np.float64)
    if a.ndim not in (1, 2) or not a.size:
        raise ValueError(f"expected lines × samples, but got {a.shape}")
    return np.ascontiguousarray(a[None] if a.ndim == 1 else a)


def follow(
    signals: ArrayLike, lines: ArrayLike, rate: float, *, before: float = 0.1, after: float = 0.5, spans: Sequence[tuple[int, int]] | None = None,
    ridge: float | None = None, permutations: int = 200, seed: int = 1,
) -> Follow:
    """How ``lines`` (lines × samples) follow ``signals`` (one, or signals × samples), such as the ``loudness`` of a story: a ridge regression on the
    signals at every delay from ``before`` seconds ahead of them to ``after`` seconds behind.

    Each tenth of the time is predicted from the others. These predictions choose the ``ridge`` unless you give one, and ``fit`` tells how good
    they are. ``p`` compares that with recordings turned around in time. ``spans`` are the stretches to use, as first sample and the one after the last.
    Filter both sides alike, with ``smooth``; 100 samples per second are plenty for the usual 1 to 15 Hz.
    """
    x, y = _rows(signals), _rows(lines)
    if x.shape[1] != y.shape[1]:
        raise ValueError(f"signals and lines need the same samples, but there are {x.shape[1]} and {y.shape[1]}")
    if not rate > 0 or before + after <= 0 or not math.isfinite(before + after) or ridge is not None and not ridge > 0:
        raise ValueError("rate and ridge have to be above 0, and after has to come later than before")
    first, last = -math.floor(before * rate + 1e-6), math.floor(after * rate + 1e-6)
    lags = last - first + 1
    out = np.zeros(2 + 2 * len(y) + len(y) * len(x) * lags)
    pieces = np.array([[0, x.shape[1]]] if spans is None else spans, np.uint32).ravel()
    boot().call("eeg_follow", x, len(x), y, len(y), pieces, np.array([first, lags, ridge or 0, permutations, seed], np.float64), Out(out))
    n = 2 + len(y)
    return Follow(out[n + len(y) :].reshape(len(y), len(x), lags), np.arange(first, last + 1) / rate, out[2:n].copy(), out[n : n + len(y)].copy(), float(out[0]), int(out[1]))


def loudness(sound: str | os.PathLike[str] | BinaryIO | bytes, rate: float, *, start: float = 0, seconds: float | None = None) -> NDArray[np.float64]:
    """How loud a WAV file is, ``rate`` times in a second from ``start`` on, as the root mean square over 10 ms to the power of 0.6, much as the ear
    hears it. Take the rate of the recording, then ``smooth``, and then every n-th sample of both."""
    engine, source = boot(), Source(sound)
    head, facts = source.read(0, 1 << 20), np.zeros(5)
    engine.call("eeg_sound", head, source.size, Out(facts))
    at, frame, frames, _, own = facts.tolist()
    if not rate > 0 or start < 0:
        raise ValueError("rate has to be above 0, and start can't be before 0")
    n = max(0, sample_at(frames / own - start if seconds is None else seconds, rate))
    out, step = np.zeros(n), max(1, int(30 * rate))
    for k in range(0, n, step):
        part = np.zeros(min(step, n - k))
        first = min(max(0, math.floor((start + (k - 1) / rate - 0.01) * own)), int(frames))
        last = min(math.ceil((start + (k + len(part)) / rate + 0.01) * own), int(frames))
        if last > first:
            engine.call("eeg_loudness", head, source.size, source.read(int(at + first * frame), int((last - first) * frame)), first, start + k / rate, rate, Out(part))
        out[k : k + len(part)] = part
    return out


def smooth(x: ArrayLike, rate: float, *, low: float = 0, high: float = 0, notch: float = 0) -> NDArray[np.float64]:
    """Filter arrays of samples (the last axis) as ``Recording.samples`` filters a recording."""
    out = np.array(x, np.float64)
    look = np.zeros(13)
    look[:3] = low, high, notch
    for i in np.ndindex(out.shape[:-1]):
        line = out[i].copy()
        boot().call("eeg_smooth", rate, look, Out(line))
        out[i] = line
    return out
