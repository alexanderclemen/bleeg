from __future__ import annotations

import json
import math
import os
import zlib
from collections import deque
from collections.abc import Iterator, Sequence
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

import numpy as np
from numpy.typing import ArrayLike, NDArray

from ._engine import Out, boot
from ._errors import EegError

if TYPE_CHECKING:
    from ._recording import Channel, Difference, Recording

#: What a file of saved measures begins with. The number changes when the numbers in it would.
MARK = b"bleeg measures 1\n"
#: What one piece may need at once, as lines × samples.
MOST_VALUES = 100_000_000


@dataclass(frozen=True)
class Measures:
    """What ``measures`` found in one piece of time after another. NaN where a line or a piece had nothing to tell."""

    labels: list[str]
    #: When each piece starts, in seconds from the start of the recording.
    times: NDArray[np.float64]
    #: How much of each piece was looked at, in seconds; 0 for one without any signal.
    seconds: NDArray[np.float64]
    #: What was measured of every line, of all of them together, and of every two of them.
    names: list[str]
    shared_names: list[str]
    pair_names: list[str]
    #: Pieces × lines × ``names``.
    each: NDArray[np.float32]
    #: Pieces × ``shared_names``.
    shared: NDArray[np.float32]
    #: Pieces × ``pair_names`` × pairs, in the order of ``numpy.triu_indices(lines, 1)``; None when they weren't kept.
    pairs: NDArray[np.float32] | None
    #: Pieces × lines: whether the line held a signal. The others stay out of the average and of what lines share.
    used: NDArray[np.bool_]
    #: Pieces × lines × windows of about 20 seconds × ``tangent_names``; None unless asked for.
    tangents: NDArray[np.float32] | None = None
    tangent_names: tuple[str, ...] = ()

    def __getitem__(self, name: str) -> NDArray[np.float32]:
        """One measure by its name: pieces × lines, or one number per piece for what all lines share."""
        if name in self.names:
            return self.each[:, :, self.names.index(name)]
        if name in self.shared_names:
            return self.shared[:, self.shared_names.index(name)]
        raise KeyError(name)


def _names() -> tuple[list[str], list[str], list[str]]:
    all_ = json.loads(boot().text("eeg_measure_names"))
    return all_["each"], all_["shared"], all_["pairs"]


class _Layout:
    """One piece as a row of numbers, which is also how it is saved."""

    def __init__(self, labels: list[str], pairs: bool, windows: int = 0) -> None:
        self.labels, self.names, self.kept, self.windows = labels, _names(), pairs, windows
        self.curved = tuple(json.loads(boot().text("eeg_tangent_names"))) if windows else ()
        n, (each, shared, kinds) = len(labels), self.names
        curved = [("tangents", "<f4", (n, windows, len(self.curved)))] if windows else []
        self.dtype = np.dtype([
            ("piece", "<i8"), ("start", "<f8"), ("seconds", "<f8"), ("used", "u1", (n,)), ("each", "<f4", (n, len(each))),
            ("shared", "<f4", (len(shared),)), ("pairs", "<f4", (len(kinds) if pairs else 0, n * (n - 1) // 2)), *curved, ("sum", "<u4"),
        ])

    def measure(self, piece: int, start: float, x: NDArray[np.float32], rate: float, hum: float, average: bool) -> np.ndarray:
        each, shared, kinds = self.names
        n = len(x)
        out: list[np.ndarray] = [np.zeros((n, len(each))), np.zeros(len(shared)), np.zeros((len(kinds), n * (n - 1) // 2)), np.zeros(n, np.uint8), np.zeros(1)]
        boot().call("eeg_measure", x, n, rate, hum, int(average), *(Out(a, blank=True) for a in out))
        row = np.zeros(1, self.dtype)
        row["piece"], row["start"], row["each"], row["shared"], row["used"] = piece, start, out[0], out[1], out[3]
        row["seconds"] = out[4][0] if out[3].any() else 0
        if self.kept:
            row["pairs"] = out[2]
        if self.windows:
            values = np.zeros((n, self.windows, len(self.curved)))
            boot().call("eeg_tangents", x, n, rate, int(average), Out(values, blank=True), Out(out[3], blank=True))
            row["tangents"] = values
        row["sum"] = _sum(row)
        return row

    def result(self, rows: np.ndarray) -> Measures:
        return Measures(self.labels, rows["start"].copy(), rows["seconds"].copy(), *self.names, rows["each"].copy(), rows["shared"].copy(), rows["pairs"].copy() if self.kept else None, rows["used"] > 0, *((rows["tangents"].copy(), self.curved) if self.windows else ()))


def _sum(row: np.ndarray) -> int:
    return zlib.crc32(row.tobytes()[:-4])


def _check(rate: float, hum: float) -> None:
    if not 0 < rate < 1e7:
        raise ValueError("rate has to be above 0")
    if rate < 80:
        raise EegError("too-slow", "Measures need 80 samples per second or more.")
    if not 40 <= hum <= 70:
        raise ValueError("hum is the frequency of the mains, 50 or 60 Hz")


def measures(data: ArrayLike, rate: float, *, hum: float = 50, average: bool = True, tangents: bool = False, labels: Sequence[str] | None = None) -> Measures:
    """Everything that ``Recording.measures`` tells, for one array: lines × samples in microvolts, 10 seconds or more."""
    x = np.atleast_2d(np.asarray(data, np.float32))
    if x.ndim != 2 or not x.size:
        raise ValueError(f"expected lines × samples, but this array has the shape {x.shape}")
    names = [str(i) for i in range(len(x))] if labels is None else list(labels)
    if len(names) != len(x):
        raise ValueError(f"{len(names)} labels for {len(x)} lines")
    _check(rate, hum)
    if x.shape[1] < 10 * rate - 1:
        raise EegError("too-short", "Measures need 10 seconds or more.")
    layout = _Layout(names, True, boot().call("eeg_tangent_windows", x.shape[1], rate) if tangents else 0)
    return layout.result(layout.measure(0, 0.0, x, float(rate), float(hum), average))


class _Saved:
    """A file that grows by one row per piece. What a stopped run left half written is cut off."""

    def __init__(self, path: str | os.PathLike[str], about: dict[str, Any], layout: _Layout) -> None:
        self.layout, head = layout, MARK + json.dumps(about, ensure_ascii=False).encode() + b"\n"
        self.rows = np.zeros(0, layout.dtype)
        # Never made shorter before it is known to be ours.
        self.file = open(path, "a+b")  # noqa: SIM115
        try:
            self.file.seek(0)
            found = self.file.read(len(head))
            if found != head and not (len(found) < len(head) and head.startswith(found)):
                raise EegError("other-measures", f"{os.fspath(path)} holds something else, or measures of another recording or with other options. Give another name.")
            if found != head:
                self.file.truncate(0)
                self.file.write(head)
                self.file.flush()
                return
            raw = self.file.read()
            size = layout.dtype.itemsize
            rows = np.frombuffer(raw[: len(raw) // size * size], layout.dtype)
            good = next((i for i in range(len(rows)) if _sum(rows[i : i + 1]) != rows["sum"][i]), len(rows))
            self.rows = rows[:good]
            self.file.truncate(len(head) + good * size)
        except BaseException:
            self.file.close()
            raise

    def add(self, row: np.ndarray) -> None:
        self.file.write(row.tobytes())
        self.file.flush()


def _pieces(rec: Recording, start: float, end: float, length: float, every: float) -> Iterator[tuple[int, float]]:
    """The pieces that fit, each with its number. None runs across a pause."""
    runs = rec.runs()
    for k in range(int((end - start - length) / every + 1e-6) + 1):
        a = start + k * every
        if any(c - 1e-6 <= a and a + length <= d + 1e-6 for c, d in runs):
            yield k, a


def measure_recording(rec: Recording, lines: list[Channel | Difference], rate: float, start: float, end: float, *, length: float, every: float, hum: float, average: bool, pairs: bool, tangents: bool, saved: str | os.PathLike[str] | None, workers: int | None) -> Measures:
    _check(rate, hum)
    if not (10 <= length < math.inf and 0 < every < math.inf):
        raise ValueError("a piece has to last 10 seconds or more, and every has to be above 0")
    if length > end - start + 1e-6:
        raise EegError("too-short", "This part of the recording is shorter than one piece.")
    if length * rate * len(lines) > MOST_VALUES:
        raise EegError("no-memory", "This is too much to measure at once. Take shorter pieces or fewer channels.")
    from ._recording import _chosen

    layout = _Layout([l.label for l in lines], pairs, boot().call("eeg_tangent_windows", round(length * rate), rate) if tangents else 0)
    todo = list(_pieces(rec, start, end, length, every))
    look, none = rec._look(0, 0, 0, False), np.zeros(0, np.uint32)
    file = None
    if saved is not None:
        # The numbers of channels too, since two may have the same name.
        about = {"recording": f"{rec._source.size} {zlib.crc32(rec._head.tobytes()):08x}", "lines": layout.labels, "channels": _chosen(lines).tolist(), "rate": rate, "start": start, "length": length, "every": every, "hum": hum, "average": average, "pairs": pairs, "names": layout.names}
        if tangents:
            about["tangents"] = layout.curved
        file = _Saved(saved, about, layout)
    try:
        rows = {} if file is None else {int(r["piece"][0]): r for r in (file.rows[i : i + 1] for i in range(len(file.rows)))}
        many = max(1, (os.cpu_count() or 1) if workers is None else workers)

        def keep(done: Future[np.ndarray]) -> None:
            row = done.result()
            rows[int(row["piece"][0])] = row
            if file is not None:
                file.add(row)

        with ThreadPoolExecutor(many) as pool:
            waiting: deque[Future[np.ndarray]] = deque()
            try:
                for k, a in todo:
                    if k in rows:
                        continue
                    # Read here and measured beside it, with never more in memory than the workers are about to need.
                    x = rec._values(lines, none, a, min(a + length, end), look).astype(np.float32)
                    waiting.append(pool.submit(layout.measure, k, a, x, rate, hum, average))
                    if len(waiting) > many:
                        keep(waiting.popleft())
                while waiting:
                    keep(waiting.popleft())
            finally:
                for w in waiting:
                    w.cancel()
    finally:
        if file is not None:
            file.file.close()
    chosen = [rows[k] for k, _ in todo]
    return layout.result(np.concatenate(chosen) if chosen else np.zeros(0, layout.dtype))
