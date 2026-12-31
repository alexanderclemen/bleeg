from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from numpy.typing import ArrayLike, NDArray

from ._errors import EegError

HOUR = 3600.0


@dataclass(frozen=True)
class ForecastScore:
    """How well a forecast did, next to what it would have reached by luck."""

    #: How often a time with an event had a higher risk than one without: 0.5 is a coin flip, 1 is perfect.
    auc: float
    #: The share of events that fell into the quarter of the time with the highest risk; 0.25 is luck.
    caught: float
    #: What the same forecast reaches on average when the events are moved against it, and the chance to do as well as it did.
    chance: float
    p: float
    #: Times with an event, and times in all, that were scored.
    events: int
    count: int


def _ranks(x: NDArray[np.float64]) -> NDArray[np.float64]:
    """From 1, with the mean rank for equal values."""
    _, where, many = np.unique(x, return_inverse=True, return_counts=True)
    last = np.cumsum(many)
    return (last - (many - 1) / 2)[where.reshape(-1)]


def _auc(risk: NDArray[np.float64], hit: NDArray[np.bool_]) -> float:
    n = int(hit.sum())
    return float((_ranks(risk)[hit].sum() - n * (n + 1) / 2) / (n * (len(hit) - n)))


def score_forecast(risk: ArrayLike, happened: ArrayLike, *, apart: int = 7, shifts: int = 1000, seed: int = 0) -> ForecastScore:
    """Score a forecast for one stretch of time after another, such as days, of one person.

    ``risk`` is what was forecast and ``happened`` whether an event came. Times where either is NaN aren't scored. For luck
    the events are moved in a circle against the forecast by ``apart`` steps or more, so that events that come in groups
    stay in groups. Of a forecast that rises and falls like clockwork ``p`` can't become small, since events moved by a whole
    cycle fit it again: then compare the ``auc`` of several people with 0.5, by ``bleeg.t_test``. A forecast has to be made from the past alone; this can't tell whether it was.
    """
    r, h = np.asarray(risk, np.float64), np.asarray(happened, np.float64)
    if r.ndim != 1 or r.shape != h.shape:
        raise ValueError("risk and happened have to be two rows of the same length")
    if apart < 1 or shifts < 1:
        raise ValueError("apart and shifts have to be above 0")
    known = np.isfinite(h) & ~np.isnan(r)
    moves = np.arange(apart, len(r) - apart + 1)
    if not len(moves) or not 0 < (h[known] > 0).sum() < known.sum():
        raise EegError("too-few", "A forecast can be scored when there are times with and without an event, and more than twice as many as they are moved apart.")
    if len(moves) > shifts:
        moves = np.random.default_rng(seed).choice(moves, shifts, replace=False)
    hit = h[known] > 0
    auc, high = _auc(r[known], hit), r[known]
    luck = []
    for k in moves:
        # Moved on the calendar, so that gaps stay where they were.
        moved = np.roll(h, k)
        both = np.isfinite(moved) & ~np.isnan(r)
        there = moved[both] > 0
        if 0 < there.sum() < len(there):
            luck.append(_auc(r[both], there))
    if not luck:
        raise EegError("too-few", "Too little is left once the events are moved.")
    return ForecastScore(auc, _caught(high, hit), float(np.mean(luck)), (1 + sum(a >= auc - 1e-12 for a in luck)) / (1 + len(luck)), int(hit.sum()), len(hit))


def _caught(risk: NDArray[np.float64], hit: NDArray[np.bool_]) -> float:
    return float((risk[hit] > np.quantile(risk, 0.75)).mean())


@dataclass(frozen=True)
class SeizureForecast:
    """A predictor that learned from the past only, and how it did."""

    #: The risk of each piece as told before anything after it was known; NaN until enough was there to learn from.
    risk: NDArray[np.float64]
    #: For each piece 1 in the time before a seizure, 0 far from all, NaN for what isn't scored.
    before: NDArray[np.float64]
    #: How often a piece before a seizure had a higher risk than a quiet one: 0.5 is a coin flip.
    auc: float
    #: The share of seizures warned of when a quarter of the quiet time is under a warning.
    warned: float
    #: How many seizures could be scored; the first ones are only there to learn from.
    seizures: int
    #: What the same predictor reaches when random quiet hours stand in for those before seizures, one number per draw.
    chance: NDArray[np.float64]
    #: The chance to do as well by luck.
    p: float
    #: What needs no brain signal, scored on the same pieces: "clock", the hours at which seizures came so far, and
    #: "recent", how short ago the last one was. A predictor is of use when it beats them.
    rivals: dict[str, float]


def _learn(x: NDArray[np.float64], hit: NDArray[np.bool_], new: NDArray[np.float64]) -> NDArray[np.float64]:
    """A straight-line rule with a strong penalty, both kinds of pieces weighing the same."""
    fine = np.isfinite(x)
    use = fine.mean(0) > 0.9
    x, fine, new = x[:, use], fine[:, use], new[:, use]
    many = np.maximum(fine.sum(0), 1)
    mean = np.where(fine, x, 0).sum(0) / many
    size = np.sqrt(np.where(fine, (x - mean) ** 2, 0).sum(0) / many)
    use = size > 1e-12 * (np.abs(mean) + 1e-300)
    if not use.any():
        return np.zeros(len(new))
    # What is missing counts as average.
    a, b = (np.nan_to_num(np.clip((v[:, use] - mean[use]) / size[use], -8, 8), nan=0.0) for v in (x, new))
    w = np.sqrt(np.where(hit, 0.5 / hit.sum(), 0.5 / (~hit).sum()))
    middle = (w[:, None] ** 2 * a).sum(0)
    a, b, y = (a - middle) * w[:, None], b - middle, np.where(hit, 1.0, -1.0) * w
    if len(a) <= a.shape[1]:
        k = a @ a.T
        return b @ (a.T @ np.linalg.solve(k + (0.3 * np.trace(k) / len(k) + 1e-12) * np.eye(len(k)), y))
    k = a.T @ a
    return b @ np.linalg.solve(k + (0.3 * np.trace(k) / len(a) + 1e-12) * np.eye(len(k)), a.T @ y)


def _walk(x: NDArray[np.float64], start: NDArray[np.float64], stop: NDArray[np.float64], known: NDArray[np.float64], which: NDArray[np.int64], quiet: NDArray[np.bool_]) -> NDArray[np.float64]:
    """Learn anew after every seizure, from what was there by then, and tell the risk until the next one."""
    risk = np.full(len(x), np.nan)
    for j, at in enumerate(known):
        past, after = stop <= at + 1e-6, start > at
        if j + 1 < len(known):
            after &= start <= known[j + 1]
        learn, tell = past & (quiet | (which >= 0) & (which <= j)), after & (quiet | (which > j))
        hit = which[learn] >= 0
        if hit.sum() < 1 or (~hit).sum() < 8 or not tell.any():
            continue
        wide = x.shape[1]
        got = _learn(x[learn].reshape(-1, x.shape[2]), np.repeat(hit, wide), x[tell].reshape(-1, x.shape[2]))
        risk[tell] = got.reshape(-1, wide).max(1)
    return risk


def _judge(risk: NDArray[np.float64], which: NDArray[np.int64], quiet: NDArray[np.bool_]) -> tuple[float, float, int]:
    told = np.isfinite(risk)
    hit = which >= 0
    use = told & (hit | quiet)
    if not 0 < hit[use].sum() < use.sum():
        return np.nan, np.nan, 0
    line = np.quantile(risk[told & quiet], 0.75)
    each = np.unique(which[use & hit])
    return _auc(risk[use], hit[use]), float(np.mean([np.median(risk[use & (which == j)]) > line for j in each])), len(each)


def foretell_seizures(
    values: ArrayLike, times: ArrayLike, seizures: Sequence[tuple[float, float]], *, length: float = 60,
    before: tuple[float, float] = (60, 5), quiet: float = 4, clock: float | None = None, draws: int = 100, seed: int = 0,
) -> SeizureForecast:
    """Would these values have foretold the seizures of one person?

    ``values`` are pieces × measures, or pieces × windows × measures of which the most alarming window counts, ``times`` when
    each piece starts and ``length`` how long it lasts, and ``seizures`` start and end of every one, all in seconds. A piece
    counts as before a seizure when all of it lies between ``before[0]`` and ``before[1]`` minutes ahead of it, and as quiet
    when it is more than ``quiet`` hours from all. Seizures that follow another within that time aren't scored.

    After each seizure a simple rule is learned from everything up to then, and used until the next. The same is done with
    random quiet hours, ``draws`` times, which shows what luck does. ``clock`` is the time of day at 0 seconds, in hours.
    """
    x = np.asarray(values, np.float64)
    x = x[:, None] if x.ndim == 2 else x
    start = np.asarray(times, np.float64)
    if x.ndim != 3 or start.shape != (len(x),) or not np.isfinite(start).all():
        raise ValueError("values are pieces × measures, and times has one number per piece")
    if (np.diff(start) < 0).any():
        raise ValueError("the pieces have to be in the order of time")
    if not (before[0] > before[1] >= 0 and quiet * 60 >= before[0] and length > 0 and draws >= 0):
        raise ValueError("before needs the earlier end first, in minutes, and quiet has to reach at least as far")
    fits = np.asarray(sorted((float(a), float(b)) for a, b in seizures), np.float64).reshape(-1, 2)
    if not np.isfinite(fits).all() or (fits[:, 1] < fits[:, 0]).any():
        raise ValueError("a seizure is its start and its end")
    stop, x = start + length, np.where(np.isfinite(x), x, np.nan)
    ended = np.concatenate([[-np.inf], np.maximum.accumulate(fits[:, 1])[:-1]]) if len(fits) else np.zeros(0)
    lead = fits[fits[:, 0] - ended >= quiet * HOUR, 0]
    calm = np.isfinite(x).any((1, 2))
    there = calm.copy()
    for a, b in fits:
        calm &= (stop < a - quiet * HOUR) | (start > b + quiet * HOUR)

    def ahead(at: float) -> NDArray[np.bool_]:
        return (start >= at - before[0] * 60 - 1e-6) & (stop <= at - before[1] * 60 + 1e-6) & there

    which = np.full(len(x), -1)
    for j, at in enumerate(lead):
        which[ahead(at)] = j
    risk = _walk(x, start, stop, lead, which, calm)
    auc, warned, count = _judge(risk, which, calm)
    if not count:
        raise EegError("too-few", "This needs two or more seizures that come long after the one before, with quiet time ahead of them.")

    rng, luck = np.random.default_rng(seed), []
    for _ in range(draws):
        fake, put, free = np.full(len(x), -1), [], calm.copy()
        for j in range(len(lead)):
            if not (which == j).any():
                continue
            # Around the same time, so that what changes over the days stays the same; elsewhere when nothing there was quiet.
            near = free & (start > (lead[j - 1] if j else -np.inf)) & (stop < (lead[j + 1] if j + 1 < len(lead) else np.inf))
            for some in (near, free):
                ends = (float(stop[i]) + before[1] * 60 for i in rng.permutation(np.nonzero(some)[0])[:50])
                fit = next(((end, w) for end, w in ((end, ahead(end)) for end in ends) if w.any() and free[w].all()), None)
                if fit:
                    end, w = fit
                    put.append((end, w))
                    free &= (stop < end - 2 * before[0] * 60) | (start > end + before[0] * 60)
                    break
        put.sort(key=lambda one: one[0])
        rest = calm.copy()
        for j, (end, w) in enumerate(put):
            fake[w] = j
            # As much time around it stays out as around a real one. What comes right after resembles what was just learned,
            # so with it luck would seem worse than it is.
            rest &= (stop < end - quiet * HOUR) | (start > end + quiet * HOUR)
        got = _judge(_walk(x, start, stop, np.array([end for end, _ in put]), fake, rest), fake, rest)[0]
        if np.isfinite(got):
            luck.append(got)
    chance = np.array(luck)
    p = (1 + int((chance >= auc - 1e-12).sum())) / (1 + len(chance)) if len(chance) else np.nan

    use = np.isfinite(risk) & (calm | (which >= 0))
    hit, rivals = which[use] >= 0, {}
    since = np.array([t - max((b for a, b in fits if a <= t), default=-np.inf) for t in start[use]])
    rivals["recent"] = _auc(-since, hit)
    if clock is not None:
        day = lambda t: 2 * np.pi * (np.asarray(t) / HOUR + clock) / 24
        rivals["clock"] = _auc(np.array([np.exp(2 * np.cos(day(t) - day(fits[fits[:, 0] <= t, 0]))).mean() for t in start[use]]), hit)
    label = np.where(which >= 0, 1.0, np.where(calm, 0.0, np.nan))
    return SeizureForecast(risk, label, auc, warned, count, chance, p, rivals)
