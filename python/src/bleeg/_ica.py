"""Independent components: which samples take part, and what the engine makes of them."""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING

import numpy as np
from numpy.typing import NDArray

from ._engine import Out, as_json, boot, sample_at
from ._errors import EegError

if TYPE_CHECKING:
    from ._recording import Bad, Channel, Difference, Recording, Reference

# WebAssembly can address 4 GB, and the fit works on a copy.
MOST = 1_700_000_000


@dataclass(frozen=True)
class Likeness:
    """How the components go along with channels that show the eyes or the heart."""

    #: Labels of these channels; empty when there are none.
    against: list[str]
    #: Per component its strongest correlation, -1 to 1.
    scores: NDArray[np.float64]
    #: The components that look like it.
    found: list[int]


@dataclass(frozen=True)
class Ica:
    """A recording taken apart. Components are numbered from 0, those with the most power first."""

    #: The channels that took part: indices and labels.
    channels: list[int]
    labels: list[str]
    reference: Reference
    #: Channels that stayed out of an average reference.
    bad: Bad
    #: Whether the patterns of outside noise were taken out first.
    projections: bool
    #: How many there are: fewer than channels when some follow from the others, as with an average reference.
    components: int
    #: Per channel, without filters.
    mean: NDArray[np.float64]
    #: Components × channels: the sources are ``unmixing @ (data - mean[:, None])``, and vary by 1 over the fit.
    unmixing: NDArray[np.float64]
    #: Channels × components, in µV (fT, fT/cm) per 1 of the source, so a column is a component's map.
    mixing: NDArray[np.float64]
    rounds: int
    #: False when the search ended before the components stood still.
    settled: bool
    #: The fit took one sample out of so many.
    step: int
    blinks: Likeness
    heartbeats: Likeness


#: Components to leave out: ``(ica, ica.blinks.found)``.
Without = tuple[Ica, Sequence[int]]


def take_apart(
    rec: Recording, lines: list[Channel | Difference], reference: Reference, bad: Bad, projections: bool, start: float, end: float, components: int,
    filters: tuple[float, float, float], seed: int, eog: list[Channel | Difference] | None, ecg: list[Channel | Difference] | None,
    gone: NDArray[np.float64],
) -> Ica:
    engine, n = boot(), len(lines)
    if not n:
        raise EegError("no-signals", "There are no signals to take apart.")
    single = [l.index for l in lines if hasattr(l, "index")]
    if len(single) < n:
        raise EegError("no-such-channel", "An ICA takes single channels, not differences. What it leaves can be shown in any montage.")
    rate = rec._one_rate([*lines, *(eog or []), *(ecg or [])])
    if components < 0 or not 0 <= seed < 1 << 53:
        raise ValueError("components and seed can't be below 0, nor seed 2**53 or more")
    refs, average = rec._against(reference, bad)
    step = engine.call("eeg_ica_step", (end - start) * rate, n)
    if (end - start) * rate / step * n * 8 > MOST:
        raise EegError("no-memory", "This is too much to take apart at once. Take a shorter part or fewer channels.")

    def thinned(which: list[Channel | Difference], filters: tuple[float, float, float], run: int, plain: bool = False) -> NDArray[np.float64]:
        """Every ``step``-th run of ``run`` samples of these lines without the ``gone`` seconds; ``plain`` as recorded, without the reference."""
        look = rec._look(*filters, average and not plain, projections=projections and not plain)
        parts, a, began, long = [], start, None, max(120, 2000 / rate)
        while a < end:
            # The JavaScript library loads the same pieces. With filters that shows in the last digits.
            b = min(a + long, end)
            x = rec._values(which, refs[:0] if plain else refs, a, b, look)
            first = sample_at(a, rate)
            began = first if began is None else began
            good = (first - began + np.arange(x.shape[1])) // run % step == 0
            for c, d in gone.reshape(-1, 2).tolist():
                good[max(sample_at(max(c, 0), rate) - first, 0) : max(sample_at(max(d, 0), rate) - first, 0)] = False
            parts.append(x if good.all() else x[:, good])
            a += long
        return np.concatenate(parts, axis=1)

    got = np.zeros(3 + n + 2 * n * n)
    engine.call("eeg_ica", thinned(lines, filters, 1), n, components, seed, Out(got))
    count = int(got[0])
    unmixing, mixing = got[3 + n :][: count * n].reshape(count, n).copy(), got[3 + n + count * n :][: count * n].reshape(n, count).copy()

    # The filter took the electrodes' constant voltages away. They belong to no component and have to stay when one goes.
    # Added up one after the other, because NumPy's own sum rounds differently from the JavaScript library's.
    mean = np.array([np.add.accumulate(x)[-1] / len(x) for x in thinned(lines, (0, 0, 0), 1)])

    def compare(named: list[Channel | Difference] | None, heart: int, filters: tuple[float, float, float]) -> Likeness:
        who, brain = named, named is not None and any(l.kind in ("scalp", "contact", "bipolar", "mag", "grad") for l in named)
        if who is None:
            there = [*lines, *(c for c in rec.signals if c.kind == "volts" and c.rate == rate and c not in lines)]
            sees, *places = engine.sized(np.uint32, 64, "eeg_ica_find", as_json([c.label for c in there]), heart).tolist()
            who, brain = [there[i] for i in places], bool(sees)
        scores = np.zeros(count)
        if not who:
            return Likeness([], scores, [])
        run = max(int(rate), 1)
        x = thinned(lines, filters, run)
        # A channel that is one of the lines is taken with their reference, any other as it was recorded.
        others = np.concatenate([x[lines.index(c)] if c in lines else thinned([c], filters, run, plain=True)[0] for c in who])
        out = np.zeros(count * (len(who) + 1))
        engine.call("eeg_ica_compare", x, others, rate, unmixing, n, heart, int(brain), Out(out))
        for k, row in enumerate(out[: count * len(who)].reshape(count, -1)):
            scores[k] = max(row, key=abs)
        return Likeness([c.label for c in who], scores, np.flatnonzero(out[count * len(who) :]).tolist())

    return Ica(
        single, [l.label for l in lines], reference, bad, projections, count, mean, unmixing, mixing,
        int(got[1]), bool(got[2] == 1), step, compare(eog, 0, (1, 10, 0)), compare(ecg, 1, (8, 16, 0)),
    )
