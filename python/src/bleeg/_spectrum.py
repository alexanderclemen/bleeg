from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from numpy.typing import ArrayLike, NDArray

from ._engine import Out, boot
from ._errors import EegError

#: The usual bands with their edges in Hz. A band holds its lower edge and not its upper one.
BANDS = {"delta": (1.0, 4.0), "theta": (4.0, 8.0), "alpha": (8.0, 13.0), "beta": (13.0, 30.0), "gamma": (30.0, 45.0)}


@dataclass(frozen=True)
class Spectrum:
    """Power per frequency of some lines."""

    labels: list[str]
    #: Frequencies in Hz.
    hz: NDArray[np.float64]
    #: Lines × frequencies, in µV²/Hz; for MEG in the square of fT or fT/cm.
    power: NDArray[np.float64]
    #: For each of ``BANDS`` the power of every line, in µV²; NaN for a band above half the sample rate.
    bands: dict[str, NDArray[np.float64]]
    #: Samples per second.
    rate: float
    #: How many segments were averaged.
    segments: int

    def band(self, low: float, high: float) -> NDArray[np.float64]:
        """The power of every line from one frequency up to, not including, another, in µV²: ``band(70, 150)`` for high
        gamma. NaN when the spectrum doesn't reach that far."""
        if not low < high <= self.hz[-1] + 1e-6:
            return np.full(len(self.power), np.nan)
        return self.power[:, (self.hz >= low - 1e-6) & (self.hz < high - 1e-6)].sum(axis=1) * self.hz[1]


class Welch:
    """Adds up the spectra of one stretch of time after another."""

    def __init__(self, labels: list[str], rate: float, segment: float) -> None:
        self.n = boot().call("eeg_segment", rate, segment)
        self.labels, self.rate, self.segments = labels, rate, 0
        self.sum = np.zeros((len(labels), self.n // 2 + 1 + len(BANDS)))

    def add(self, data: NDArray[np.float64]) -> None:
        got, used = np.zeros(self.sum.shape[1]), 0
        for total, line in zip(self.sum, data, strict=True):
            used = boot().call("eeg_welch", line, 1, self.rate, self.n, Out(got))
            if used:
                total += used * got
        self.segments += used

    def result(self) -> Spectrum:
        if not self.segments:
            raise EegError("too-short", "No stretch of time is as long as one segment.")
        bins, mean = self.n // 2 + 1, self.sum / self.segments
        bands = {name: mean[:, bins + i].copy() if low < self.rate / 2 else np.full(len(mean), np.nan) for i, (name, (low, _)) in enumerate(BANDS.items())}
        return Spectrum(self.labels, np.arange(bins) * self.rate / self.n, mean[:, :bins].copy(), bands, self.rate, self.segments)


def matrix(data: ArrayLike) -> NDArray[np.float64]:
    """An array as lines × samples; a single line may come without its first dimension."""
    a = np.atleast_2d(np.asarray(data, np.float64))
    if a.ndim != 2:
        raise ValueError(f"expected lines × samples, but this array has {a.ndim} dimensions")
    return a


def spectrum(data: ArrayLike, rate: float, *, segment: float = 4, labels: Sequence[str] | None = None) -> Spectrum:
    """Power per frequency of an array (Welch, Hamming window, half overlap).

    ``data`` is lines × samples in microvolts, ``rate`` in samples per second and ``segment`` in seconds. From MNE:
    ``bleeg.spectrum(raw.get_data() * 1e6, raw.info["sfreq"], labels=raw.ch_names)``.
    """
    lines = matrix(data)
    names = [str(i) for i in range(len(lines))] if labels is None else list(labels)
    if len(names) != len(lines):
        raise ValueError(f"{len(names)} labels for {len(lines)} lines")
    if not (0 < rate < np.inf and 0 < segment < np.inf):
        raise ValueError("rate and segment have to be above 0")
    w = Welch(names, float(rate), float(segment))
    w.add(lines)
    return w.result()
