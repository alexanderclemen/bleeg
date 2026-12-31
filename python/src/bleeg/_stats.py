"""Tests on arrays whose first dimension is the measurements, such as epochs or persons."""
from __future__ import annotations

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import ArrayLike, NDArray

from ._engine import Out, boot


@dataclass(frozen=True)
class TTest:
    """One entry per value. NaN where the value is the same in every measurement, so that there is no t."""

    t: NDArray[np.float64]
    #: Two-sided.
    p: NDArray[np.float64]
    #: Degrees of freedom.
    df: NDArray[np.float64]


@dataclass(frozen=True)
class Cluster:
    """Neighbouring values that all differ in one direction."""

    #: The sum of t (or F) over the cluster.
    mass: float
    #: How often shuffled data had a cluster at least this heavy.
    p: float
    #: Line numbers from 0.
    lines: list[int]
    #: The first sample, and the one after the last.
    start: int
    stop: int
    #: Which values belong to it, in the shape of ``t``.
    mask: NDArray[np.bool_]


@dataclass(frozen=True)
class ClusterTest:
    t: NDArray[np.float64]
    #: The heaviest first.
    clusters: list[Cluster]
    threshold: float
    #: How many orders were compared, the measured one included.
    permutations: int
    #: All possible orders were compared, so p isn't an estimate.
    exact: bool


@dataclass(frozen=True)
class AnovaClusterTest:
    f: NDArray[np.float64]
    #: The heaviest first. ``mass`` is the sum of F.
    clusters: list[Cluster]
    threshold: float
    permutations: int
    exact: bool


@dataclass(frozen=True)
class EffectSize:
    """One entry per value, NaN where it never varies."""

    #: The mean of the first array minus that of the second or 0, in the unit of the data, and its interval.
    difference: NDArray[np.float64]
    low: NDArray[np.float64]
    high: NDArray[np.float64]
    #: Cohen's d and its interval: over the standard deviation of the differences for pairs, over the pooled one for two groups.
    d: NDArray[np.float64]
    d_low: NDArray[np.float64]
    d_high: NDArray[np.float64]
    #: d corrected for small groups after Hedges.
    g: NDArray[np.float64]


@dataclass(frozen=True)
class Anova:
    """One effect, with an entry per value. NaN where the values never vary."""

    f: NDArray[np.float64]
    p: NDArray[np.float64]
    #: Degrees of freedom of the effect and of the error.
    df: tuple[float, float]
    #: Partial eta squared.
    eta: NDArray[np.float64]
    #: Greenhouse and Geisser's epsilon: 1 when the conditions vary alike.
    epsilon: NDArray[np.float64]
    #: p with both degrees of freedom times epsilon.
    p_corrected: NDArray[np.float64]


@dataclass(frozen=True)
class Tfce:
    """What ``tfce`` finds, in the shape of a measurement."""

    t: NDArray[np.float64]
    #: Below 0 where t is.
    score: NDArray[np.float64]
    #: How often shuffled data had a score at least this large anywhere.
    p: NDArray[np.float64]
    #: How many orders were compared, the measured one included.
    permutations: int
    #: All possible orders were compared.
    exact: bool


def _tables(a: ArrayLike, b: ArrayLike | None, paired: bool) -> tuple[NDArray[np.float64], NDArray[np.float64], int]:
    x = np.asarray(a, np.float64)
    if x.ndim == 0:
        raise ValueError("expected an array with the measurements as its first dimension")
    if b is None:
        if paired:
            raise ValueError("pairs need two arrays")
        return x, np.zeros(0), 0
    y = np.asarray(b, np.float64)
    if y.shape[1:] != x.shape[1:] or paired and y.shape != x.shape:
        raise ValueError(f"these arrays don't go together: {x.shape} and {y.shape}")
    return x, y, 1 if paired else 2


def t_test(a: ArrayLike, b: ArrayLike | None = None, *, paired: bool = False) -> TTest:
    """A t-test for every value: is the mean of ``a`` 0, or do ``a`` and ``b`` differ, as two groups after Welch or as pairs?

    The first dimension is the measurements; the results have the shape of the others. ``epochs.data`` and MNE's
    ``epochs.get_data()`` fit as they are.
    """
    x, y, how = _tables(a, b, paired)
    out = np.zeros((3, *x.shape[1:]))
    boot().call("eeg_t_test", x, y, out[0].size, how, Out(out))
    return TTest(out[0, ...], out[1, ...], out[2, ...])


def fdr(p: ArrayLike) -> NDArray[np.float64]:
    """p-values adjusted for their number after Benjamini and Hochberg, in the same shape: compare them with the share of
    false alarms to allow. NaN stays NaN and doesn't count."""
    x = np.asarray(p, np.float64)
    out = np.zeros(x.shape)
    boot().call("eeg_fdr", x, Out(out))
    return out


def cluster_test(
    a: ArrayLike, b: ArrayLike | None = None, *, neighbours: Sequence[tuple[int, int]] = (), threshold: float | None = None,
    permutations: int = 1000, seed: int = 1, paired: bool = False,
) -> ClusterTest:
    """The cluster permutation test after Maris and Oostenveld (2007), against 0, for two groups or for pairs.

    The arrays are measurements × lines × samples, or measurements × samples. ``neighbours`` are pairs of line numbers, as
    ``bleeg.neighbours`` gives them; without them clusters grow only in time. ``threshold`` is the t from which values
    form clusters, by default the one with p = 0.05.
    """
    x, y, how = _tables(a, b, paired)
    if x.ndim not in (2, 3):
        raise ValueError(f"expected measurements × lines × samples, but this array has {x.ndim} dimensions")
    n = x[0].size if len(x) else 0
    t, *rest = _clusters(x.shape[1:], neighbours, threshold, permutations, seed, lambda *more: boot().call("eeg_cluster_test", x, y, n, how, *more))
    return ClusterTest(t, *rest)


def tfce(
    a: ArrayLike, b: ArrayLike | None = None, *, neighbours: Sequence[tuple[int, int]] = (), permutations: int = 1000, seed: int = 1, paired: bool = False,
) -> Tfce:
    """``cluster_test`` without a threshold (threshold-free cluster enhancement, Smith and Nichols 2009): every value counts by how high it and
    its surroundings stand and how far they reach, and gets a p of its own that holds for the whole map."""
    x, y, how = _tables(a, b, paired)
    if x.ndim not in (2, 3):
        raise ValueError(f"expected measurements × lines × samples, but this array has {x.ndim} dimensions")
    shape, n = x.shape[1:], x[0].size if len(x) else 0
    lines = shape[0] if len(shape) == 2 else 1
    out = np.zeros(2 + 3 * n)
    boot().call("eeg_tfce", x, y, n, how, lines, _pairs(neighbours, lines), np.array([0, permutations, seed], np.float64), Out(out))
    return Tfce(*(part.copy() for part in out[2:].reshape(3, *shape)), int(out[0]), bool(out[1]))


def _pairs(neighbours: Sequence[tuple[int, int]], lines: int) -> NDArray[np.uint32]:
    pairs = np.asarray(neighbours, np.int64).reshape(-1, 2)
    if pairs.size and not (0 <= pairs.min() and pairs.max() < lines):
        raise ValueError("neighbours are pairs of line numbers from 0")
    return pairs.astype(np.uint32)


def _clusters(shape: tuple[int, ...], neighbours: Sequence[tuple[int, int]], threshold: float | None, permutations: int, seed: int, call: Callable[..., int]) -> tuple[Any, ...]:
    lines, samples, n = shape[0] if len(shape) == 2 else 1, shape[-1], math.prod(shape)
    pairs = _pairs(neighbours, lines)
    if threshold is not None and not threshold > 0:
        raise ValueError("threshold has to be above 0")
    out = np.zeros(3 + 4 * n)
    count = call(lines, pairs, np.array([threshold or 0, permutations, seed], np.float64), Out(out))
    t, owner, rest = out[3 : 3 + n], out[3 + n : 3 + 2 * n], out[3 + 2 * n :]
    clusters = []
    for k in range(count):
        member = owner == k + 1
        line, sample = np.divmod(np.flatnonzero(member), samples)
        clusters.append(Cluster(float(rest[2 * k]), float(rest[2 * k + 1]), np.unique(line).tolist(), int(sample.min()), int(sample.max()) + 1, member.reshape(shape)))
    return t.reshape(shape), clusters, float(out[0]), int(out[1]), bool(out[2])


def effect_size(a: ArrayLike, b: ArrayLike | None = None, *, paired: bool = False, level: float = 0.95) -> EffectSize:
    """How large the differences are that ``t_test`` tests, each with the interval that holds the true one with the
    probability ``level``."""
    x, y, how = _tables(a, b, paired)
    out = np.zeros((7, *x.shape[1:]))
    boot().call("eeg_effects", x, y, out[0].size, how, level, Out(out))
    return EffectSize(*(out[k, ...] for k in range(7)))


def _design(groups: Sequence[ArrayLike], within: Mapping[str, int] | None) -> tuple[NDArray[np.float64], tuple[int, ...], NDArray[np.uint32], dict[str, int]]:
    """All persons in one array, the shape of a condition, the design as the engine takes it, and the effects it has."""
    names, levels = list(within or {}), list((within or {}).values())
    if len(names) > 2 or not all(isinstance(n, (int, np.integer)) and n > 1 for n in levels):
        raise ValueError("within names up to two factors, each with its number of levels, such as {'word': 2}")
    if any(n in ("group", "") or ":" in n for n in names):
        raise ValueError("a factor can't be called group or have a colon in its name")
    if isinstance(groups, np.ndarray):
        raise ValueError("groups is a list of arrays, one per group; for a single group write [data]")
    x = [np.asarray(g, np.float64) for g in groups]
    skip = 2 if levels else 1
    if not x or any(g.ndim < skip or g.shape[1:] != x[0].shape[1:] for g in x):
        raise ValueError(f"these arrays don't go together: {[g.shape for g in x]}")
    if levels and x[0].shape[1] != math.prod(levels):
        raise ValueError(f"expected persons × {math.prod(levels)} conditions × values, but got {x[0].shape}")
    some = ([("group", 1)] if len(x) > 1 else []) + [(n, 2 << i) for i, n in enumerate(names)]
    if not some:
        raise ValueError("this needs two groups or more, or a factor in within")
    effects = {}
    for bits in range(1, 1 << len(some)):
        own = [f for i, f in enumerate(some) if bits >> i & 1]
        effects[":".join(n for n, _ in own)] = sum(b for _, b in own)
    return np.concatenate(x), x[0].shape[skip:], np.array([*levels, *[1] * (2 - len(levels)), *map(len, x)], np.uint32), effects


def anova(groups: Sequence[ArrayLike], *, within: Mapping[str, int] | None = None) -> dict[str, Anova]:
    """Analysis of variance for every value, with type III sums of squares.

    ``groups`` is a list with one array per group of persons (or of epochs): persons × values. ``within`` names up to two
    factors within persons with their levels, such as ``{"word": 2, "side": 3}``; then the arrays are persons ×
    conditions × values, and the last factor changes fastest. The result has an entry for every effect: ``"group"``,
    ``"word"``, ``"group:word"`` and so on.
    """
    x, shape, how, effects = _design(groups, within)
    n, found = math.prod(shape), {}
    for name, which in effects.items():
        out = np.zeros(2 + 5 * n)
        boot().call("eeg_anova", x, n, how, which, Out(out))
        f, p, eta, epsilon, corrected = out[2:].reshape(5, *shape)
        found[name] = Anova(f[...], p[...], (float(out[0]), float(out[1])), eta[...], epsilon[...], corrected[...])
    return found


def anova_cluster_test(
    groups: Sequence[ArrayLike], *, within: Mapping[str, int] | None = None, effect: str | None = None, neighbours: Sequence[tuple[int, int]] = (),
    threshold: float | None = None, permutations: int = 1000, seed: int = 1,
) -> AnovaClusterTest:
    """The cluster permutation test of one effect of ``anova``, which needs no ``effect`` when it has only one.

    The values are lines × samples, or samples alone. The other options are those of ``cluster_test``, with F in the
    place of t.
    """
    x, shape, how, effects = _design(groups, within)
    if len(shape) not in (1, 2):
        raise ValueError(f"expected lines × samples as values, but these have {len(shape)} dimensions")
    if effect is None and len(effects) == 1:
        effect = next(iter(effects))
    if effect not in effects:
        raise ValueError(f"choose with effect one of {', '.join(effects)}")
    f, *rest = _clusters(shape, neighbours, threshold, permutations, seed, lambda *more: boot().call("eeg_anova_clusters", x, math.prod(shape), how, effects[effect], *more))
    return AnovaClusterTest(f, *rest)
