"""The same stretch of time around every event, and the mean of these. Loads what lies around the events, not the whole recording."""
from __future__ import annotations

import math
import os
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Literal

import numpy as np
from numpy.typing import NDArray

from ._engine import Out, boot
from ._errors import EegError

if TYPE_CHECKING:
    from ._recording import Channel, Difference, Note, Recording

Baseline = tuple[float, float] | Literal["before"] | None
WHY = ["", "outside", "pause", "too-large", "marked-bad"]


@dataclass(frozen=True)
class Event:
    """An annotation that an epoch was cut around."""

    at: float
    text: str


@dataclass(frozen=True)
class Dropped(Event):
    """An event without an epoch. ``why`` is "outside" (past the recording's start or end), "pause", "too-large" or
    "marked-bad" (it touches a stretch that an annotation marks as bad)."""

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


#: The largest peak to peak: one number in µV for every voltage, or one for each kind of sensor.
Reject = float | Mapping[str, float]


def _limits(reject: Reject, lines: Sequence[Channel | Difference]) -> NDArray[np.float64]:
    """The limit of every line, 0 for none."""
    most = dict(reject) if isinstance(reject, Mapping) else {"eeg": reject}
    if set(most) - {"eeg", "mag", "grad"}:
        raise EegError("bad-epoch", "reject knows eeg (every voltage), mag and grad.")
    if not all(v >= 0 for v in most.values()):
        raise EegError("bad-epoch", "The largest peak to peak has to be 0 or more.")
    kinds = ["" if l.kind == "other" else l.kind if l.kind in ("mag", "grad") else "eeg" for l in lines]
    if any(v and k not in kinds for k, v in most.items()):
        raise EegError("bad-epoch", "reject has a limit for a kind of channel that isn't among the chosen ones. For MEG give {\"mag\": 4000, \"grad\": 3000}.")
    return np.array([most.get(k, 0) for k in kinds], np.float64)


@dataclass
class Cut:
    """What to cut, as the caller asked."""

    events: str | Sequence[str]
    before: float
    after: float
    baseline: Baseline
    reject: Reject
    notes: Sequence[Note] | None
    skip_bad: bool
    #: Reference electrodes and look, as the engine takes them.
    refs: NDArray[np.uint32]
    look: NDArray[np.float64]
    @property
    def power(self) -> bool:
        return bool(self.look[12] > 0)

    #: What `each` found: every event in order of time, and the number in WHY of its fate.
    found: list[Event] = field(default_factory=list)
    why: list[int] = field(default_factory=list)

    def each(self, rec: Recording, lines: list[Channel | Difference], take: Callable[[NDArray[np.float64]], None]) -> tuple[float, NDArray[np.float64], list[Event], list[Dropped]]:
        """Hand epochs to ``take``, one load at a time. Returns the rate, the times, and which events were kept and dropped."""
        engine, rate = boot(), rec._one_rate(lines)
        texts = [self.events] if isinstance(self.events, str) else list(self.events)
        limits = _limits(self.reject, lines)
        notes = rec.notes() if self.notes is None else self.notes
        for t in texts:
            if all(n.text != t for n in notes):
                raise EegError("not-found", f"No annotation says {t}.")
        if not texts:
            raise EegError("not-found", "Say which annotations to cut epochs around.")
        if limits.any() and self.power:
            raise EegError("bad-epoch", "reject looks at voltages, so it can't be used with power.")
        found = [Event(n.at, n.text) for n in sorted(notes, key=lambda n: n.at) if n.text in texts]

        # Without a time before the event there is nothing to take as the baseline by default.
        base = ((-self.before, 0) if self.before > 0 else None) if self.baseline == "before" else self.baseline
        how = np.array([rate, self.before, self.after, base is not None, *(base or (0, 0))], np.float64)
        runs = np.round(np.array(rec.runs(), np.float64) * rate)
        at = np.array([e.at for e in found], np.float64)
        plan = engine.sized(np.float64, 1 << 12, "eeg_epochs_plan", at, how, runs, len(lines), self.look[:13], rec._bad(notes, texts) if self.skip_bad else np.zeros(0))
        first, size, loads = (int(v) for v in plan[:3])
        events, why = plan[3 : 3 + 2 * len(found)].reshape(-1, 2).T.copy()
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
        self.found, self.why = found, [int(w) for w in why]
        return rate, times, [e for e, w in zip(found, why) if not w], [Dropped(e.at, e.text, WHY[int(w)]) for e, w in zip(found, why) if w]


def units_of(lines: Sequence[Channel | Difference], power: bool) -> list[str]:
    """The units of lines, which are others once they show power."""
    return ["dB" if power and l.kind != "other" else l.unit for l in lines]


def cut_epochs(rec: Recording, lines: list[Channel | Difference], cut: Cut) -> Epochs:
    parts: list[NDArray[np.float64]] = []
    rate, times, kept, dropped = cut.each(rec, lines, parts.append)
    data = np.concatenate(parts) if parts else np.empty((0, len(lines), len(times)))
    return Epochs(data, [l.label for l in lines], units_of(lines, cut.power), rate, times, kept, dropped)


def _field(s: str) -> str:
    """A field of a table: quoted when it has to be, and never read as a formula by a spreadsheet."""
    s = "'" + s if s.strip()[:1] in ("=", "+", "-", "@") and s.strip() else s
    return '"' + s.replace('"', '""') + '"' if any(c in s for c in '",\r\n') else s


@dataclass(frozen=True)
class Trials:
    """One row per event with the mean of every line over windows of time. An event without an epoch keeps its row, with
    NaN, so that the rows fit a list of trials from elsewhere."""

    #: Events × columns.
    data: NDArray[np.float64]
    #: The line, with several windows followed by the window, as in ``Cz_0.3_0.5``.
    columns: list[str]
    events: list[Event]
    #: For every event "" or why it has no epoch.
    dropped: list[str]

    def rows(self, recording: str = "") -> list[dict[str, str | int | float]]:
        """A dictionary per event: ``pandas.DataFrame(trials.rows("person 1"))``."""
        return [
            {"recording": recording, "trial": i + 1, "event": e.text, "at": e.at, "dropped": why, **dict(zip(self.columns, values, strict=True))}
            for i, (e, why, values) in enumerate(zip(self.events, self.dropped, self.data.tolist(), strict=True))
        ]

    def to_csv(self, path: str | os.PathLike[str], recording: str = "") -> None:
        """Write the table for R: ``read.csv(path)``. ``recording`` fills the first column, to tell persons apart when
        tables are joined."""
        lines = [",".join(["recording", "trial", "event", "at", "dropped", *map(_field, self.columns)])]
        for i, (e, why, values) in enumerate(zip(self.events, self.dropped, self.data.tolist(), strict=True)):
            lines.append(",".join([_field(recording), str(i + 1), _field(e.text), repr(e.at), why, *("" if math.isnan(v) else repr(v) for v in values)]))
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write("\n".join(lines) + "\n")


def trials_of(rec: Recording, lines: list[Channel | Difference], cut: Cut, windows: Sequence[tuple[float, float]] | tuple[float, float]) -> Trials:
    spans = np.asarray(windows, np.float64)
    if spans.ndim == 1:
        spans = spans[None]
    if spans.ndim != 2 or spans.shape[1] != 2 or not len(spans):
        raise ValueError("windows are pairs of seconds from the event, such as [(0.3, 0.5)]")
    how = np.array([rec._one_rate(lines), cut.before, cut.after, 0, 0, 0], np.float64)
    parts: list[NDArray[np.float64]] = []

    def take(part: NDArray[np.float64]) -> None:
        out = np.zeros((len(part), len(lines) * len(spans)))
        boot().call("eeg_epochs_windows", part, how, spans, Out(out))
        parts.append(out)

    # Windows that don't fit are an error even when no epoch is left.
    take(np.zeros((0, len(lines), 1)))
    cut.each(rec, lines, take)
    data = np.full((len(cut.found), len(lines) * len(spans)), math.nan)
    data[np.array(cut.why, np.int64) == 0] = np.concatenate(parts)
    names = [l.label if len(spans) == 1 else f"{l.label}_{a:g}_{b:g}" for l in lines for a, b in spans.tolist()]
    return Trials(data, names, cut.found, [WHY[k] for k in cut.why])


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
    return Average(mean, error, [l.label for l in lines], units_of(lines, cut.power), rate, times, count, dropped)
