from __future__ import annotations

import builtins
import itertools
import json
import math
import operator
import os
import warnings
from collections.abc import Iterator, Sequence
from dataclasses import asdict, dataclass
from typing import TYPE_CHECKING, Any, BinaryIO

import numpy as np
from numpy.typing import NDArray

from ._engine import Out, as_json, boot, sample_at
from ._epochs import (
    Average,
    Baseline,
    Cut,
    Epochs,
    Reject,
    Trials,
    average_epochs,
    cut_epochs,
    trials_of,
    units_of,
)
from ._errors import EegError
from ._files import MOST_MARKERS, Source, gather, read_blocks
from ._ica import Ica, Without, take_apart
from ._measures import Measures, measure_recording
from ._spectrum import Spectrum, Welch

if TYPE_CHECKING:
    import mne

NOTHING = 0xFFFFFFFF
# How many numbers filters and reference take, before the components to leave out.
LOOK = 13
# Without filters, long stretches go through the engine in pieces of about this many samples or bytes.
PIECE_SAMPLES, PIECE_BYTES = 2_000_000, 8 << 20
# WebAssembly can address 4 GB. Filters need a line as a whole, so many long lines are filtered some at a time.
ROOM, MOST_ROOM = 1 << 30, 3_500_000_000


@dataclass(frozen=True)
class Channel:
    """A channel of the file."""

    index: int
    label: str
    #: The electrode alone: "O1" for "EEG O1-Ref".
    name: str
    unit: str
    #: What the recorder had filtered.
    filters: str
    #: scalp: head electrode; contact: of a depth electrode, strip or grid inside the skull; bipolar: difference of two, made by the recorder; volts: ECG, EOG, EMG; mag, grad: magnetometer or gradiometer (MEG); other: not a voltage; notes: annotations.
    kind: str
    #: Samples per second.
    rate: float
    #: The electrode that a contact belongs to: "LAH" for LAH3. Empty for any other channel.
    shaft: str = ""
    #: The file marks it as bad. Such channels only take part when they are named.
    bad: bool = False
    #: Of a MEG recording: where the sensor is, in metres from the middle of the head, to the right, the front and up.
    place: tuple[float, float, float] | None = None


@dataclass(frozen=True)
class Difference:
    """The difference of two electrodes."""

    plus: Channel
    minus: Channel

    @property
    def label(self) -> str:
        return f"{self.plus.name}-{self.minus.name}"

    name = label

    @property
    def unit(self) -> str:
        return self.plus.unit

    @property
    def rate(self) -> float:
        return self.plus.rate

    @property
    def kind(self) -> str:
        return "bipolar"


#: A channel, a difference, a channel's index from 0, or a name. "O1" also finds "EEG O1-Ref", and "Fp1-F7" is a
#: difference unless a channel has that name.
Which = Channel | Difference | int | str
Reference = Which | Sequence[Which] | None
#: Channels to leave out.
Bad = Which | Sequence[Which]
#: One frequency in Hz, or several.
Notch = float | Sequence[float]


@dataclass(frozen=True)
class Note:
    """An annotation, in seconds from the first sample."""

    at: float
    lasts: float
    text: str


@dataclass(frozen=True)
class Projection:
    """A pattern of outside noise that a MEG recording describes."""

    name: str
    #: Indices of the channels that show it.
    channels: list[int]
    #: The file is without it already.
    done: bool


@dataclass(frozen=True)
class Pause:
    """Where an interrupted recording stood still."""

    #: In recorded time, like all times here: seconds of signal from the first sample, without the pauses.
    at: float
    #: NaN when a BrainVision recording doesn't tell.
    lasts: float


@dataclass(frozen=True)
class Samples:
    """Samples of some lines that share a sample rate."""

    #: Lines × samples: voltages in µV, magnetometers in fT, gradiometers in fT/cm.
    data: NDArray[np.float64]
    labels: list[str]
    units: list[str]
    #: Samples per second.
    rate: float
    #: Time of the first sample, in seconds from the start of the recording.
    start: float

    @property
    def times(self) -> NDArray[np.float64]:
        """When each sample was taken, in seconds from the start of the recording."""
        return (round(self.start * self.rate) + np.arange(self.data.shape[1])) / self.rate


def open(source: str | os.PathLike[str] | BinaryIO | bytes | bytearray | memoryview, events: bool = True) -> Recording:
    """Open a recording from a path, a file open in binary mode, or bytes. Only the parts that are needed are read.

    Of a BrainVision recording give the path of its header (.vhdr). The samples (.eeg) and markers (.vmrk) have to lie
    beside it, under the names that the header gives. Of a Persyst recording give the header (.lay), of Nihon Kohden the .EEG,
    and of a CTF (.ds) or EGI (.mff) recording the folder. When a FIF
    recording goes on in further files, give the first; the others have to lie beside it.

    When a table with the events lies beside a recording named by the BIDS standard (``..._events.tsv`` for ``..._eeg.bdf``),
    ``notes()`` gives these events in place of those in the recording. ``events=False`` leaves the table alone.
    What somebody marked as bad in the viewer (``x_bad.tsv`` beside ``x.edf``) is among them too.
    """
    return Recording(source, events)


def open_sample() -> Recording:
    """A made-up recording to try things with. No person was measured."""
    return Recording(boot().sized(np.uint8, 0, "eeg_sample").tobytes())


def _chosen(lines: Sequence[Channel | Difference]) -> NDArray[np.uint32]:
    """Lines as the engine wants them: two channels each."""
    return np.array([(l.plus.index, l.minus.index) if isinstance(l, Difference) else (l.index, NOTHING) for l in lines], np.uint32)


def _says_bad(text: str) -> bool:
    return text.strip().lower().startswith("bad")


class Recording:
    """An EEG recording. Made by ``bleeg.open``."""

    def __init__(self, source: Any, events: bool = True) -> None:
        self._engine = boot()
        self._source, head, facts = gather(source)
        self._header, self._records, self._size, self._span = facts["header"], facts["records"], facts["size"], facts["span"]
        # The header of a BrainVision recording is a file of its own.
        self._head = head.copy() if facts["blocks"] else head[: self._header or None].copy()
        self._facts = facts
        #: Channels that stand one after the other over the whole file, as some BrainVision recordings have them.
        self._across: int = len(facts["channels"]) if facts["across"] else 0
        # Where true time and recorded time part: from the first of each pair on, the second is the true time.
        self._jumps = [(0.0, 0.0)]
        #: The pauses of an interrupted recording.
        self.pauses: list[Pause] = []
        self._interrupted: bool = facts["interrupted"]
        if self._interrupted:
            self._settle(self._clock())
        elif facts.get("pauses") is not None:
            # This stands between a header of any length and the numbers behind it.
            self._head = np.concatenate([self._head, np.frombuffer(b"\0bleeg pauses\0", np.uint8)])
            self._settle(np.array([facts["begin"], *itertools.chain(*facts["pauses"])], np.float64))
        elif facts["blocks"]:
            self._settle(np.array([facts["begun"], *itertools.chain(*facts["stops"])], np.float64), told=True)
        self._notes: list[Note] | None = None
        if "notes" in facts:
            self._notes = sorted((Note(n["at"], n["lasts"], n["text"]) for n in facts["notes"]), key=lambda n: n.at)
        elif facts["format"] == "BrainVision":
            self._notes = []
        #: "EDF", "BDF", "BrainVision", "Nihon Kohden", "Persyst", "EGI", "FIF" or "CTF".
        self.format: str = facts["format"]
        #: The name of a BrainVision recording's marker file when it isn't there: then there are no annotations and no date.
        self.missing: str | None = facts.get("missing")
        #: Of a divided FIF recording the next file, when it isn't there: then this is only the part before it.
        self.continues: str | None = facts.get("continues")
        #: Recorded with MaxShield, which distorts the signals until MaxFilter or the like has been at them.
        self.shielded: bool = facts["shielded"]
        #: Patterns of outside noise that a MEG recording describes, to take out with ``projections=True``.
        self.projections = [Projection(p["name"], p["channels"], p["done"]) for p in facts["projections"]]
        #: As written in the file: dd.mm.yy and hh.mm.ss; empty when a BrainVision recording doesn't tell.
        self.date: str = facts["date"]
        self.time: str = facts["time"]
        self.seconds: float = self._records * self._span
        #: The file holds less than its header promises.
        self.cut_short: bool = facts["short"]
        self.channels = [Channel(i, *(c[k] for k in ("label", "name", "unit", "filters", "kind", "rate", "shaft", "bad")), tuple(c["place"]) or None) for i, c in enumerate(facts["channels"])]
        #: The channel whose codes mark the events of an EDF, BDF or MEG recording, such as BioSemi's Status.
        self.trigger: Channel | None = None if facts["trigger"] is None else self.channels[facts["trigger"]]
        #: The channels that hold signals and not annotations.
        self.signals = [c for c in self.channels if c.kind != "notes"]
        #: Bipolar montages to give as channels: "longitudinal" and "transverse" on the head, and inside the skull "shafts", every
        #: contact against the next one on its electrode. Empty when the file lacks the electrodes.
        self.montages = {k: [Difference(self.channels[a], self.channels[b]) for a, b in facts[k]] for k in ("longitudinal", "transverse", "shafts")}
        #: Both ear or mastoid electrodes, or none.
        self.ears = [self.channels[i] for i in facts["ears"]]
        #: The name of the table (BIDS ``events.tsv``) from which the annotations come, if they do.
        self.events: str | None = None
        self._marks: list[Note] = []
        if events and isinstance(source, (str, os.PathLike)):
            self._beside(os.path.abspath(source))
            self._marked(os.path.abspath(source))

    def _beside(self, path: str) -> None:
        """Take the events of the table that lies beside the recording. One without events takes nothing away."""
        folder, own = os.path.split(os.path.dirname(path) if path.lower().endswith(".res4") else path)
        name = self._engine.text("eeg_events_name", own.encode(errors="replace"))
        table = os.path.join(folder, name)
        if not name or not os.path.isfile(table):
            return
        try:
            file = Source(table)
            if file.size > MOST_MARKERS:
                raise EegError("not-events", "This table is too long.")
            found = [Note(n["at"], n["lasts"], n["text"]) for n in json.loads(self._engine.text("eeg_event_table", *self._file, file.read(0, file.size)))]
        except (EegError, OSError) as e:
            warnings.warn(f"{name} isn't used. {e.message if isinstance(e, EegError) else e}", stacklevel=4)
            return
        if found:
            self.events, self._notes = name, sorted(found, key=lambda n: n.at)

    def _marked(self, path: str) -> None:
        """Take what somebody marked as bad in the viewer. A table that can't be read is an error, because what it marks would be taken for good."""
        table = os.path.splitext(os.path.dirname(path) if path.lower().endswith(".res4") else path)[0] + "_bad.tsv"
        if not os.path.isfile(table):
            return
        file = Source(table)
        try:
            found = json.loads(self._engine.text("eeg_event_table", *self._file, file.read(0, file.size)))
        except EegError as e:
            raise EegError(e.code, f"{os.path.basename(table)} marks what is bad, but it can't be used. {e.message}") from None
        self._marks = [Note(n["at"], n["lasts"], n["text"] if _says_bad(n["text"]) else f"bad {n['text']}") for n in found]

    def _clock(self) -> NDArray[np.float64]:
        """When the first record starts, and three numbers for each pause. Every record tells its own start, so this
        reads the whole file once."""
        starts, at = np.zeros(self._records), 0
        for part in self._pieces():
            n = len(part) // self._size
            self._engine.call("eeg_starts", *self._file, part, Out(starts[at : at + n]))
            at += n
        return self._engine.sized(np.float64, 1 << 10, "eeg_pauses", *self._file, starts)

    def _settle(self, clock: NDArray[np.float64], told: bool = False) -> None:
        """The engine wants these numbers behind the header, unless that has ``told`` them itself."""
        if not told:
            self._head = np.concatenate([self._head, np.frombuffer(clock.astype("<f8").tobytes(), np.uint8)])
        self._jumps = [(0.0, float(clock[0]))]
        for record, lasts, start in clock[1:].reshape(-1, 3).tolist():
            self._jumps.append((record * self._span, start))
            self.pauses.append(Pause(record * self._span, lasts))

    def runs(self) -> list[tuple[float, float]]:
        """The continuous runs between the pauses, as start and end."""
        edges = [*(at for at, _ in self._jumps), self.seconds]
        return list(itertools.pairwise(edges))

    def elapsed(self, at: float) -> float:
        """Seconds that had really passed at a recorded time since the start time in the header; at a pause, after it.
        A pause of unknown length counts as none."""
        began, start = max((j for j in self._jumps if j[0] <= at), default=self._jumps[0])
        return start + (at - began)

    def __repr__(self) -> str:
        return f"<{self.format} recording: {len(self.signals)} signals, {self.seconds:g} s, {self.date} {self.time}>"

    # Choosing lines

    def _line(self, which: Which) -> Channel | Difference:
        """A line from what the caller names."""
        line: Channel | Difference | None = None
        if isinstance(which, Difference):
            line = Difference(self._own(which.plus), self._own(which.minus))
        elif isinstance(which, Channel):
            line = self._own(which)
        elif isinstance(which, str):
            out = np.zeros(2, np.uint32)
            if self._engine.call("eeg_find", *self._file, which.encode(), Out(out)):
                line = self.channels[out[0]] if out[1] == NOTHING else Difference(self.channels[out[0]], self.channels[out[1]])
        else:
            i = operator.index(which)
            if 0 <= i < len(self.channels):
                line = self.channels[i]
        if line is None or line.kind == "notes":
            raise EegError("no-such-channel", f"There is no signal called {getattr(which, 'label', which)}.")
        return line

    def _own(self, c: Channel) -> Channel:
        """Another recording may hold something else in the same place."""
        if not (c.index < len(self.channels) and self.channels[c.index].label == c.label):
            raise EegError("no-such-channel", f"{c.label} is a channel of another recording, and this one has it elsewhere or not at all. Give its name instead.")
        return self.channels[c.index]

    def _lines(self, channels: Which | Sequence[Which] | None, bad: Bad = ()) -> list[Channel | Difference]:
        if channels is None:
            gone = self._lines(bad)
            return [c for c in self.signals if not c.bad and c not in gone]
        return [l for c in ([channels] if isinstance(channels, (str, int, Channel, Difference)) else channels) for l in self._named(c)]

    def _named(self, which: Which) -> list[Channel | Difference]:
        """One line, or for "mag", "grad" and "eeg" all good channels of that kind."""
        kind = {"mag": "mag", "grad": "grad", "eeg": "scalp"}.get(which) if isinstance(which, str) else None
        if kind is None or self._engine.call("eeg_find", *self._file, str(which).encode(), Out(np.zeros(2, np.uint32))):
            return [self._line(which)]
        all = [c for c in self.signals if c.kind == kind and not c.bad]
        if not all:
            raise EegError("no-such-channel", f"This recording has no good channels of the kind {which}.")
        return list(all)

    def _voltages(self, channels: Which | Sequence[Which] | None, bad: Bad = ()) -> list[Channel | Difference]:
        return self._lines([c for c in self._lines(None, bad) if c.kind != "other"] if channels is None else channels)

    def _one_rate(self, lines: list[Channel | Difference]) -> float:
        if not lines:
            raise EegError("no-signals", "There are no signals to read here.")
        if any(l.rate != lines[0].rate for l in lines):
            raise EegError("mixed-rates", "These channels have different sample rates. Take those of one rate at a time; by_rate() sorts them.")
        return lines[0].rate

    def _against(self, reference: Reference, bad: Bad = ()) -> tuple[NDArray[np.uint32], bool]:
        """The electrodes of a reference; or those to leave out of the average, and True."""
        if reference is None or isinstance(reference, str) and reference == "average":
            # Without them nothing would be subtracted, and nobody would notice.
            left = [c.kind for c in self._lines(None, bad)]
            if reference is not None and max(left.count("scalp"), left.count("contact")) < 2:
                raise EegError("no-such-channel", "An average reference needs two or more electrodes, and no such names are recognised in this recording. Name the electrodes instead.")
            return np.array([c.index for c in self._lines(bad) if isinstance(c, Channel)] if reference else [], np.uint32), reference is not None
        against = self._lines(self.ears if isinstance(reference, str) and reference == "ears" else reference)
        if not against:
            raise EegError("no-such-channel", "This recording has no pair of ear electrodes." if reference == "ears" else "The reference names no electrodes.")
        single = [c.index for c in against if isinstance(c, Channel)]
        if len(single) < len(against):
            raise EegError("no-such-channel", "A reference has to be single electrodes.")
        return np.array(single, np.uint32), False

    def _look(self, low: float, high: float, notch: Notch, average: bool, without: Without | None = None, power: tuple[float, float] | None = None, projections: bool = False) -> NDArray[np.float64]:
        """Filters and reference as the engine takes them, followed by the components to take out."""
        hums = [notch] if isinstance(notch, (int, float)) else [float(hz) for hz in notch]
        if len(hums) > 8 or not all(hz >= 0 for hz in hums):
            raise EegError("bad-band", "A mains filter takes up to eight frequencies in Hz, such as 50, 100 and 150.")
        if power is not None and not (len(power) == 2 and 0 < power[0] < power[1]):
            raise EegError("bad-band", "power needs two frequencies in Hz, the lower one first, such as (70, 150).")
        if projections and all(p.done for p in self.projections):
            raise EegError("no-projections", "This recording holds no projections to take out.")
        hums += [0.0] * (8 - len(hums))
        look = [low, high, hums[0], average + 2 * projections, *hums[1:], *(power or (0, 0))]
        if without is None:
            return np.array(look, np.float64)
        ica, gone = without[0], [operator.index(k) for k in dict.fromkeys(without[1])]
        if not gone:
            return np.array(look, np.float64)
        if any(c >= len(self.channels) or self.channels[c].label != l for c, l in zip(ica.channels, ica.labels, strict=True)):
            raise EegError("no-such-channel", "These components come from a recording with other channels.")
        for k in gone:
            if not 0 <= k < ica.components:
                raise EegError("no-such-component", f"There is no component {k}. They are numbered 0 to {ica.components - 1}.")
        refs, mean = self._against(ica.reference, ica.bad)
        return np.concatenate([
            [*look, len(ica.labels), len(refs), len(gone), mean + 2 * ica.projections], ica.channels, refs, ica.mean, ica.unmixing[gone].ravel(), ica.mixing[:, gone].ravel(),
        ]).astype(np.float64)

    def by_rate(self, channels: Sequence[Which] | None = None) -> dict[float, list[Channel | Difference]]:
        """These channels, or every signal, sorted by sample rate:
        ``{rate: rec.samples(lines) for rate, lines in rec.by_rate().items()}``."""
        out: dict[float, list[Channel | Difference]] = {}
        for l in self._lines(channels):
            out.setdefault(l.rate, []).append(l)
        return out

    # Loading

    @property
    def _file(self) -> tuple[NDArray[np.uint8], int]:
        """What every call about the file begins with."""
        return self._head, self._source.size

    def _read(self, first: int, count: int) -> NDArray[np.uint8]:
        if self._facts["blocks"]:
            return np.concatenate(read_blocks(self._source, self._facts, first, count))
        if self._across:
            wide = self._size // self._across
            return np.concatenate([self._source.read((c * self._records + first) * wide, count * wide) for c in range(self._across)])
        return self._source.read(self._header + first * self._size, count * self._size)

    def _end(self, start: float, stop: float | None) -> float:
        end = self.seconds if stop is None else min(stop, self.seconds)
        if not 0 <= start < end:
            raise EegError("bad-window", "The end has to come after the start, and both have to lie inside the recording.")
        return float(end)

    def _plan(self, start: float, end: float, look: NDArray[np.float64]) -> tuple[int, int]:
        out = np.zeros(2)
        self._engine.call("eeg_plan", *self._file, start, end, look, Out(out))
        return int(out[0]), int(out[1])

    def _values(self, lines: list[Channel | Difference], refs: NDArray[np.uint32], start: float, end: float, look: NDArray[np.float64]) -> NDArray[np.float64]:
        """Samples of lines of one rate, as lines × samples."""
        rate, busy = lines[0].rate, (look[[*range(3), *range(4, LOOK)]] > 0).any()
        data = np.empty((len(lines), sample_at(end, rate) - sample_at(start, rate)))
        spans, groups = [(start, end)], [slice(0, len(lines))]
        if not busy:
            step = max(self._span, min(PIECE_SAMPLES / rate / len(lines), PIECE_BYTES * self._span / self._size))
            count = math.ceil((end - start) / step)
            edges = [*(start + i * step for i in range(count)), end]
            spans = list(itertools.pairwise(edges))
        else:
            _, records = self._plan(start, end, look)
            long = records * self._span * rate
            # Every group needs the electrodes of the reference, all of the head for the average, and those of the components.
            around = len(refs) + (sum(c.kind in ("scalp", "contact") and c.rate == rate for c in self.channels) if int(look[3]) & 1 else 0) + (sum(c.kind in ("mag", "grad") for c in self.channels) if int(look[3]) & 2 else 0) + (3 * int(look[LOOK]) if len(look) > LOOK else 0)
            base, each, some = records * self._size + (8 * around + (160 if look[LOOK - 1] else 0)) * long, 26 * long, len(lines)
            # Each group reads all the electrodes of an average again, so with many of them a few large groups are better.
            room = max(ROOM, min(2 * base, MOST_ROOM))
            if base + some * each > room:
                some = max(4, int((room - base) / each) // 4 * 4)
            if base + min(some, len(lines)) * each > MOST_ROOM:
                raise EegError("no-memory", "This is too much to filter at once. Take a shorter part or fewer channels.")
            groups = [slice(i, i + some) for i in range(0, len(lines), some)]
        for g in groups:
            chosen = _chosen(lines[g])
            at = 0
            for a, b in spans:
                first, records = self._plan(a, b, look)
                room = len(chosen) * (max(0, sample_at(b, rate) - sample_at(a, rate)) + 1)
                got = self._engine.sized(np.float64, room, "eeg_values", *self._file, self._read(first, records), first, chosen, refs, a, b, look)
                # For each line how many, then the samples.
                part = got.reshape(len(chosen), -1)[:, 1:]
                data[g, at : at + part.shape[1]] = part
                at += part.shape[1]
        return data[:, :at]

    def samples(
        self, channels: Which | Sequence[Which] | None = None, start: float = 0, stop: float | None = None, *,
        low: float = 0, high: float = 0, notch: Notch = 0, reference: Reference = None, bad: Bad = (), without: Without | None = None, projections: bool = False,
        power: tuple[float, float] | None = None,
    ) -> Samples:
        """Samples from one time up to, not including, another, in seconds; by default of every signal and to the end.

        ``low`` and ``high`` remove what is slower or faster, in Hz, and ``notch`` mains hum, at one frequency or at up to
        eight such as ``(50, 100, 150)``; 0 is off. ``reference`` is "average", "ears", or the electrodes whose mean is
        subtracted from the others. The average is that of all head electrodes of the recording, also of those not chosen
        here; for contacts inside the skull it is that of all contacts. Channels in ``bad`` stay out of it, and out of the
        result when no channels are named.
        ``without`` leaves components of an ICA out, before reference and filters: ``(ica, ica.blinks.found)``. The
        channels need to have one sample rate; see ``by_rate``.

        Of a MEG recording "mag", "grad" and "eeg" stand for all good channels of a kind, and ``projections`` takes out the
        patterns of outside noise that the file describes. Channels that the file marks as bad only come when they are named.

        ``power`` gives instead of the voltage how strong a band is from moment to moment, in dB of 1 µV²: ``(70, 150)`` is
        high gamma. The band is cut into parts of about 10 Hz that count the same.
        """
        lines = self._lines(channels, bad)
        rate, (refs, average), end = self._one_rate(lines), self._against(reference, bad), self._end(start, stop)
        data = self._values(lines, refs, float(start), end, self._look(low, high, notch, average, without, power, projections=projections))
        return Samples(data, [l.label for l in lines], units_of(lines, power is not None), rate, sample_at(start, rate) / rate)

    # Annotations

    def _pieces(self) -> Iterator[NDArray[np.uint8]]:
        """All records, a few megabytes at a time."""
        step = max(1, PIECE_BYTES // self._size)
        for a in range(0, self._records, step):
            yield self._read(a, min(step, self._records - a))

    def _notes_in(self, part: NDArray[np.uint8], clocks: bool) -> list[Note]:
        return [Note(n["at"], n["lasts"], n["text"]) for n in json.loads(self._engine.text("eeg_notes", *self._file, part, int(clocks)))]

    def notes(self) -> list[Note]:
        """All annotations, in recorded time. The first time, this reads the whole file."""
        if self._notes is None:
            found: list[Note] = []
            if self._facts["blocks"]:
                found = self._coded()
            elif len(self.signals) < len(self.channels) or self.trigger:
                # The first record may start a fraction of a second after the time in the header.
                # Of interrupted recordings the engine knows that already.
                clocks = [] if self._interrupted else self._notes_in(self._read(0, 1), True)
                base = clocks[0].at if clocks else 0.0
                c, codes = self.trigger, []
                for part in self._pieces():
                    found += [Note(round(n.at - base, 9) if base else n.at, n.lasts, n.text) for n in self._notes_in(part, False)]
                    # Programs that copy the codes into annotations often leave the channel there.
                    if c is not None and not found:
                        codes.append(self._engine.sized(np.float64, round(len(part) // self._size * c.rate * self._span), "eeg_codes", *self._file, part, c.index))
                if codes and not found:
                    found = [Note(n["at"], n["lasts"], n["text"]) for n in json.loads(self._engine.text("eeg_status", np.concatenate(codes), c.rate))]
                found.sort(key=lambda n: n.at)
            self._notes = found
        return sorted([*self._notes, *self._marks], key=lambda n: n.at)

    def _coded(self) -> list[Note]:
        """What a MEG recording says itself, and the events on its trigger channel, for which all of it is read once."""
        facts, c = self._facts, self.trigger
        told = [Note(n["at"], n["lasts"], n["text"]) for n in [*facts["told"], *facts.get("markers", [])]]
        if c is not None:
            if self._across:
                x = np.zeros(self._records)
                self._engine.call("eeg_row", *self._file, c.index, np.concatenate(read_blocks(self._source, facts, 0, self._records, [c.index])), Out(x))
            else:
                x = self._values([c], np.zeros(0, np.uint32), 0.0, self.seconds, self._look(0, 0, 0, False))[0]
            told += [Note(n["at"], n["lasts"], n["text"]) for n in json.loads(self._engine.text("eeg_triggers", x, c.rate))]
        return sorted(told, key=lambda n: n.at)

    def _bad(self, notes: Sequence[Note] | None = None, asked: Sequence[str] = ()) -> NDArray[np.float64]:
        """The stretches that annotations beginning with "bad" mark, as start and end one after the other. Texts that were
        asked for don't count: in a list of words "bad" can be a word."""
        # The codes on a trigger channel are numbers and mark nothing.
        if notes is None and self._notes is None and not self._facts["blocks"] and len(self.signals) == len(self.channels):
            return np.zeros(0)
        some = [asdict(n) for n in (self.notes() if notes is None else notes) if _says_bad(n.text) and n.text not in asked]
        return self._engine.sized(np.float64, 1 << 10, "eeg_bad", as_json(some)).copy() if some else np.zeros(0)

    def stretches(self, text: str, notes: Sequence[Note] | None = None) -> list[tuple[float, float]]:
        """When the annotations with this text hold, as start and end: for their own length, or until the next one.

        ``notes`` are annotations from elsewhere, such as a scoring file.
        """
        given = as_json([asdict(n) for n in (self.notes() if notes is None else notes)])
        got = self._engine.sized(np.float64, 1 << 10, "eeg_stretches", given, text.encode(), self.seconds)
        return [(float(a), float(b)) for a, b in got.reshape(-1, 2)]

    # Results

    def spectrum(
        self, channels: Which | Sequence[Which] | None = None, start: float = 0, stop: float | None = None, *,
        during: str | None = None, notes: Sequence[Note] | None = None, segment: float = 4, skip_bad: bool = True,
        low: float = 0, high: float = 0, notch: Notch = 0, reference: Reference = None, bad: Bad = (), without: Without | None = None, projections: bool = False,
    ) -> Spectrum:
        """Power per frequency (Welch, Hamming window, half overlap); by default of every voltage and the whole recording.

        ``during`` keeps to the time while an annotation holds, of this file or of ``notes``. ``segment`` is in seconds.
        Stretches that annotations beginning with "bad" mark stay out, unless ``skip_bad`` is False. The other options are
        those of ``samples``.
        """
        lines = self._voltages(channels, bad)
        rate, (refs, average), end = self._one_rate(lines), self._against(reference, bad), self._end(start, stop)
        look = self._look(low, high, notch, average, without, projections=projections)
        if not 0 < segment < math.inf:
            raise ValueError("segment has to be above 0")
        w = Welch([l.label for l in lines], rate, float(segment))
        spans = [(float(start), end)] if during is None else [(max(a, start), min(b, end)) for a, b in self.stretches(during, notes)]
        gone = self._bad(notes, [during or ""]) if skip_bad and not _says_bad(during or "") else np.zeros(0)
        # No segment may run across a pause.
        whole = np.array([(max(a, c), min(b, d)) for a, b in spans for c, d in self.runs() if min(b, d) > max(a, c)], np.float64)
        for a, b in self._engine.sized(np.float64, 1 << 10, "eeg_unspoiled", whole.reshape(-1), gone).reshape(-1, 2):
            for c, d in self._engine.sized(np.float64, 1 << 10, "eeg_pieces", a, b, rate, w.n).reshape(-1, 2):
                w.add(self._values(lines, refs, float(c), float(d), look))
        return w.result()

    def measures(
        self, channels: Which | Sequence[Which] | None = None, start: float = 0, stop: float | None = None, *,
        length: float = 60, every: float | None = None, hum: float = 50, average: bool = True, pairs: bool = False, tangents: bool = False, bad: Bad = (),
        saved: str | os.PathLike[str] | None = None, workers: int | None = None,
    ) -> Measures:
        """What a long recording does over time: power and its changes in seven bands, spikes, ripples, spindles, how
        regular the signal is, and how lines go together, for one piece of time after another.

        ``length`` is how many seconds each piece lasts and ``every`` how many lie from one start to the next, by default
        the same; ``length=60, every=600`` looks at one minute out of ten. Pieces that would run across a pause are left
        out. ``average`` takes the mean of all chosen lines off each of them, and the mains at ``hum`` Hz stay out by
        themselves, so no filters are needed. ``pairs`` keeps the values of every two lines, which takes far more room.
        ``tangents`` adds how each line goes on from its own past and how its rhythms go together, every 20 seconds.

        ``saved`` names a file where every finished piece is written at once. Called again with it, only pieces that are
        missing are measured, so a run that stopped goes on where it was, and a later ``stop`` adds to it. The pieces are
        shared among ``workers`` threads, by default one per processor.
        """
        lines = self._voltages(channels, bad)
        rate, end = self._one_rate(lines), self._end(start, stop)
        return measure_recording(self, lines, rate, float(start), end, length=float(length), every=float(length if every is None else every), hum=float(hum), average=average, pairs=pairs, tangents=tangents, saved=saved, workers=workers)

    def epochs(
        self, events: str | Sequence[str], channels: Which | Sequence[Which] | None = None, *,
        before: float = 0.2, after: float = 0.8, baseline: Baseline = "before", reject: Reject = 0, notes: Sequence[Note] | None = None, skip_bad: bool = True,
        low: float = 0, high: float = 0, notch: Notch = 0, reference: Reference = None, bad: Bad = (), without: Without | None = None, projections: bool = False,
        power: tuple[float, float] | None = None,
    ) -> Epochs:
        """The time around every annotation with one of these texts, by default of every voltage.

        ``before`` and ``after`` are in seconds, both ends included. The mean over ``baseline``, from one time to another
        around the event, is taken away from every line; by default over the time before the event, and None leaves the
        lines as they are. ``reject`` drops an epoch in which a voltage varies by more than this from peak to peak, in
        µV; 0 is off. MEG sensors have their own units, so give each kind its limit: ``{"mag": 4000, "grad": 3000}``. ``notes`` are annotations from elsewhere.
        Epochs that touch a stretch that an annotation beginning with "bad" marks (BAD_muscle) are dropped, unless ``skip_bad`` is False.
        The other options are those of ``samples``.
        """
        refs, average = self._against(reference, bad)
        cut = Cut(events, before, after, baseline, reject, notes, skip_bad, refs, self._look(low, high, notch, average, without, power, projections=projections))
        return cut_epochs(self, self._voltages(channels, bad), cut)

    def trials(
        self, events: str | Sequence[str], windows: Sequence[tuple[float, float]] | tuple[float, float], channels: Which | Sequence[Which] | None = None, *,
        before: float = 0.2, after: float = 0.8, baseline: Baseline = "before", reject: Reject = 0, notes: Sequence[Note] | None = None, skip_bad: bool = True,
        low: float = 0, high: float = 0, notch: Notch = 0, reference: Reference = None, bad: Bad = (), without: Without | None = None, projections: bool = False,
        power: tuple[float, float] | None = None,
    ) -> Trials:
        """One row per event with the mean of every line over ``windows`` of seconds from the event, both ends included,
        such as ``[(0.3, 0.5)]``: for mixed models in R and the like. Takes the options of ``epochs``."""
        refs, average = self._against(reference, bad)
        cut = Cut(events, before, after, baseline, reject, notes, skip_bad, refs, self._look(low, high, notch, average, without, power, projections=projections))
        return trials_of(self, self._voltages(channels, bad), cut, windows)

    def average(
        self, events: str | Sequence[str], channels: Which | Sequence[Which] | None = None, *,
        before: float = 0.2, after: float = 0.8, baseline: Baseline = "before", reject: Reject = 0, notes: Sequence[Note] | None = None, skip_bad: bool = True,
        low: float = 0, high: float = 0, notch: Notch = 0, reference: Reference = None, bad: Bad = (), without: Without | None = None, projections: bool = False,
        power: tuple[float, float] | None = None,
    ) -> Average:
        """The mean of those epochs (ERP) and its standard error. Takes the options of ``epochs``, but only a part of the
        epochs is in memory at a time."""
        refs, average = self._against(reference, bad)
        cut = Cut(events, before, after, baseline, reject, notes, skip_bad, refs, self._look(low, high, notch, average, without, power, projections=projections))
        return average_epochs(self, self._voltages(channels, bad), cut)

    def ica(
        self, channels: Which | Sequence[Which] | None = None, start: float = 0, stop: float | None = None, *,
        components: int = 0, seed: int = 1, eog: Which | Sequence[Which] | None = None, ecg: Which | Sequence[Which] | None = None,
        notes: Sequence[Note] | None = None, skip_bad: bool = True,
        low: float = 1, high: float = 0, notch: Notch = 0, reference: Reference = None, bad: Bad = (), projections: bool = False,
    ) -> Ica:
        """Take the recording apart into independent components (FastICA), by default all head electrodes above 1 Hz, or
        without any the contacts inside the skull. Of a MEG recording it is the magnetometers, or without any the gradiometers.

        ``components`` is the most to look for; 0 is as many as there are. ``eog`` and ``ecg`` name channels that show
        the eyes and the heart; without them the names decide. To see the recording without blinks, give the other
        methods ``without=(ica, ica.blinks.found)``. Stretches that annotations beginning with "bad" mark, of the file or of
        ``notes``, stay out, unless ``skip_bad`` is False. The other options are those of ``samples``.
        """
        all = self._lines(None, bad)
        kinds = [("mag",), ("grad",), ("scalp", "bipolar"), ("contact",), ("volts",)]
        lines = next((some for k in kinds if (some := [c for c in all if c.kind in k])), []) if channels is None else self._lines(channels)
        named = [None if c is None else self._lines(c) for c in (eog, ecg)]
        return take_apart(self, lines, reference, bad, projections, float(start), self._end(start, stop), components, (low, high, notch), seed, *named, self._bad(notes) if skip_bad else np.zeros(0))

    def svg(
        self, channels: Which | Sequence[Which] | None = None, start: float = 0, stop: float | None = None, *,
        width: int = 1200, row: int = 32, scale: float = 100, negative_up: bool = True,
        low: float = 0, high: float = 0, notch: Notch = 0, reference: Reference = None, bad: Bad = (), without: Without | None = None, projections: bool = False,
    ) -> str:
        """A page of traces as SVG text, by default of 10 seconds. ``scale`` is in microvolts per row, with 50 fT
        and 20 fT/cm of MEG sensors drawn as high as a microvolt, ``width`` and
        ``row`` in pixels. The other options are those of ``samples``, but the sample rates may differ."""
        lines, (refs, average) = self._lines(channels, bad), self._against(reference, bad)
        end = self._end(start, start + 10 if stop is None else stop)
        look = self._look(low, high, notch, average, without, projections=projections)
        first, count = self._plan(start, end, look)
        page = np.array([start, end, width, row, scale, negative_up], np.float64)
        notes = as_json([asdict(n) for n in self.notes() if start <= n.at <= end])
        return self._engine.text("eeg_svg", *self._file, self._read(first, count), first, _chosen(lines), refs, look, page, notes)

    def save(
        self, path: str | os.PathLike[str], channels: Which | Sequence[Which] | None = None, start: float = 0, stop: float | None = None, *,
        dated: bool = True, notes: Sequence[Note] | None = None,
        low: float = 0, high: float = 0, notch: Notch = 0, reference: Reference = None, bad: Bad = (), without: Without | None = None, projections: bool = False,
        power: tuple[float, float] | None = None,
    ) -> None:
        """Write a copy as BrainVision, whatever format this has. ``path`` ends in .vhdr, and two files with the samples (.eeg)
        and the markers (.vmrk) come beside it.

        By default it holds every channel but the sensors of an MEG, which that format has no room for. Nothing of a patient gets
        in, and the time of recording only while ``dated``. ``notes`` go in place of the recording's own annotations. The other
        options are those of ``samples``: ``rec.save("clean.vhdr", without=(ica, ica.blinks.found))``.
        """
        stem, ending = os.path.splitext(os.fspath(path))
        if ending.lower() != ".vhdr":
            raise ValueError("the name of the copy has to end in .vhdr")
        files = [stem + ending, stem + ".eeg", stem + ".vmrk"]
        if any(self._source.is_at(f) or os.path.exists(f) and any(os.path.samefile(f, p) for p in self._facts.get("own", ())) for f in files):
            raise ValueError("the copy can't take the place of the recording itself")
        lines = [l for l in self._lines(channels, bad) if channels is not None or l.kind not in ("mag", "grad")]
        if any(l.kind in ("mag", "grad") for l in lines):
            raise EegError("no-signals", "MEG can't be written. Choose the electrodes.")
        rate, (refs, average), end = self._one_rate(lines), self._against(reference, bad), self._end(start, stop)
        look = self._look(low, high, notch, average, without, power, projections=projections)
        first, last, step = sample_at(start, rate), sample_at(end, rate), max(1, int(60 * rate))
        if last <= first:
            raise EegError("bad-window", "There is no sample in this part.")
        name = os.path.basename(stem)
        names = [l.name for l in lines]
        if len(set(names)) < len(names):
            names = [l.label for l in lines]
        facts = as_json([{"name": n, "unit": u} for n, u in zip(names, units_of(lines, power is not None), strict=True)])
        given = as_json([asdict(n) for n in (self.notes() if notes is None else notes)])
        when = [s.encode() if dated else b"" for s in (self.date, self.time)]
        head, marks = (self._engine.text("eeg_kept", *self._file, what, name.encode(errors="replace"), facts, rate, first, last, given, *when) for what in (0, 1))
        with builtins.open(files[1], "wb") as f:
            for a in range(first, last, step):
                f.write(self._values(lines, refs, a / rate, min(a + step, last) / rate, look).T.astype("<f4").tobytes())
        for file, text in ((files[2], marks), (files[0], head)):
            with builtins.open(file, "w", encoding="utf-8", newline="") as f:
                f.write(text)

    def deidentify(self, path: str | os.PathLike[str], *, keep_date: bool = False, remove_notes: bool = False) -> None:
        """Write a copy without patient, staff, equipment and date in its header. Annotations stay unless ``remove_notes``.
        EDF and BDF only."""
        if self._source.is_at(path):
            raise ValueError("the copy can't take the place of the recording itself")
        head = np.zeros(self._header, np.uint8)
        self._engine.call("eeg_clean_header", *self._file, int(keep_date), Out(head))
        with builtins.open(path, "wb") as f:
            f.write(head.tobytes())
            for part in self._pieces():
                if remove_notes:
                    part = part.copy()
                    self._engine.call("eeg_clean_notes", *self._file, Out(part))
                f.write(part.tobytes())

    def to_mne(
        self, channels: Which | Sequence[Which] | None = None, start: float = 0, stop: float | None = None, *,
        low: float = 0, high: float = 0, notch: Notch = 0, reference: Reference = None, bad: Bad = (), without: Without | None = None, projections: bool = False,
    ) -> mne.io.RawArray:
        """The samples as an ``mne.io.RawArray`` in volts, with channel types, annotations and measurement date.

        Takes the options of ``samples``. Needs MNE: ``pip install "bleeg[mne]"``.
        """
        from ._mne import to_mne

        lines = self._lines(channels)
        return to_mne(self, lines, self.samples(lines, start, stop, low=low, high=high, notch=notch, reference=reference, bad=bad, without=without, projections=projections))
