"""The same stretch of time around every event, and the mean of these. Loads what lies around the events, not the whole recording."""
from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Literal

import numpy as np
from numpy.typing import NDArray

from ._engine import Out, boot
from ._errors import EegError

if TYPE_CHECKING:
    from ._recording import Channel, Difference, Note, Recording

Baseline = tuple[float, float] | Literal["before"] | None
WHY = ["", "outside", "pause", "too-large"]


@dataclass(frozen=True)
class Event:
    """An annotation that an epoch was cut around."""

    at: float
    text: str


@dataclass(frozen=True)
class Dropped(Event):
    """An event without an epoch. ``why`` is "outside" (past the recording's start or end), "pause" or "too-large"."""

    why: str


@dataclass(frozen=True)
class Epochs:
    """The time around each event."""

    #: Epochs × lines × samples.
    data: NDArray[np.float64]
    labels: list[str]
    units: list[str]
    rate: float
    #: Seconds from the event.
    times: NDArray[np.float64]
    kept: list[Event]
    dropped: list[Dropped]

    @property
    def count(self) -> int:
        return len(self.kept)


@dataclass(frozen=True)
class Average:
    """The mean of epochs (ERP)."""

    #: Lines × samples; NaN when no epoch was left.
    mean: NDArray[np.float64]
    #: Standard error (n - 1), lines × samples; NaN with fewer than two epochs.
    error: NDArray[np.float64]
    labels: list[str]
    units: list[str]
    rate: float
    #: Seconds from the event.
    times: NDArray[np.float64]
    #: How many epochs went in.
    count: int
    dropped: list[Dropped]


@dataclass
class Cut:
    """What to cut, as the caller asked."""

    events: str | Sequence[str]
    before: float
    after: float
    baseline: Baseline
    reject: float
    notes: Sequence[Note] | None
    #: Reference electrodes and look, as the engine takes them.
    refs: NDArray[np.uint32]
    look: NDArray[np.float64]

    def each(self, rec: Recording, lines: list[Channel | Difference], take: Callable[[NDArray[np.float64]], None]) -> tuple[float, NDArray[np.float64], list[Event], list[Dropped]]:
        """Hand epochs to ``take``, one load at a time. Returns the rate, the times, and which events were kept and dropped."""
        engine, rate = boot(), rec._one_rate(lines)
        texts = [self.events] if isinstance(self.events, str) else list(self.events)
        if not self.reject >= 0:
            raise EegError("bad-epoch", "The largest peak to peak has to be 0 or more.")
        notes = rec.notes() if self.notes is None else self.notes
        for t in texts:
            if all(n.text != t for n in notes):
                raise EegError("not-found", f"No annotation says {t}.")
        if not texts:
            raise EegError("not-found", "Say which annotations to cut epochs around.")
        found = [Event(n.at, n.text) for n in sorted(notes, key=lambda n: n.at) if n.text in texts]

        # Without a time before the event there is nothing to take as the baseline by default.
        base = ((-self.before, 0) if self.before > 0 else None) if self.baseline == "before" else self.baseline
        how = np.array([rate, self.before, self.after, base is not None, *(base or (0, 0))], np.float64)
        runs = np.round(np.array(rec.runs(), np.float64) * rate)
        at = np.array([e.at for e in found], np.float64)
        plan = engine.sized(np.float64, 1 << 12, "eeg_epochs_plan", at, how, runs, len(lines), np.array([*self.look[:3], 0], np.float64))
        first, size, loads = (int(v) for v in plan[:3])
        events, why = plan[3 : 3 + 2 * len(found)].reshape(-1, 2).T.copy()
        # The limit is in microvolts, so it can't say anything about other units.
        limits = np.array([self.reject if l.unit == "µV" else 0 for l in lines], np.float64)
        left, done = np.flatnonzero(why == 0), 0
        for a, b, count in plan[3 + 2 * len(found) :].reshape(loads, 3):
            mine = left[done : done + int(count)]
            done += len(mine)
            x = rec._values(lines, self.refs, a / rate, b / rate, self.look)
            dropped, out = np.zeros(len(mine)), np.empty((len(mine), len(lines), size))
            n = engine.call("eeg_epochs", x, a, events[mine], how, runs, limits, Out(dropped), Out(out, blank=True))
            why[mine] = dropped
            if n:
                take(out[:n])
        times = (first + np.arange(size)) / rate
        return rate, times, [e for e, w in zip(found, why) if not w], [Dropped(e.at, e.text, WHY[int(w)]) for e, w in zip(found, why) if w]


def cut_epochs(rec: Recording, lines: list[Channel | Difference], cut: Cut) -> Epochs:
    parts: list[NDArray[np.float64]] = []
    rate, times, kept, dropped = cut.each(rec, lines, parts.append)
    data = np.concatenate(parts) if parts else np.empty((0, len(lines), len(times)))
    return Epochs(data, [l.label for l in lines], [l.unit for l in lines], rate, times, kept, dropped)


def average_epochs(rec: Recording, lines: list[Channel | Difference], cut: Cut) -> Average:
    count = 0
    sums: list[NDArray[np.float64]] = []

    def take(part: NDArray[np.float64]) -> None:
        nonlocal count
        if not sums:
            sums.extend(np.zeros((2, *part.shape[1:])))
        count = boot().call("eeg_epochs_mean", part, count, 0, Out(sums[0]), Out(sums[1]))

    rate, times, _, dropped = cut.each(rec, lines, take)
    if count:
        boot().call("eeg_epochs_mean", np.zeros(0), count, 1, Out(sums[0]), Out(sums[1]))
    mean, error = sums or np.full((2, len(lines), len(times)), math.nan)
    return Average(mean, error, [l.label for l in lines], [l.unit for l in lines], rate, times, count, dropped)
