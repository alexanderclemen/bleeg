"""Tests on arrays whose first dimension is the measurements, such as epochs or persons."""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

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

    #: The sum of t over the cluster.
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
    shape = x.shape[1:]
    lines, samples, n = shape[0] if x.ndim == 3 else 1, shape[-1], x[0].size if len(x) else 0
    pairs = np.asarray(neighbours, np.int64).reshape(-1, 2)
    if pairs.size and not (0 <= pairs.min() and pairs.max() < lines):
        raise ValueError("neighbours are pairs of line numbers from 0")
    if threshold is not None and not threshold > 0:
        raise ValueError("threshold has to be above 0")
    out = np.zeros(3 + 4 * n)
    count = boot().call("eeg_cluster_test", x, y, n, how, lines, pairs.astype(np.uint32), np.array([threshold or 0, permutations, seed], np.float64), Out(out))
    t, owner, rest = out[3 : 3 + n], out[3 + n : 3 + 2 * n], out[3 + 2 * n :]
    clusters = []
    for k in range(count):
        member = owner == k + 1
        line, sample = np.divmod(np.flatnonzero(member), samples)
        clusters.append(Cluster(float(rest[2 * k]), float(rest[2 * k + 1]), np.unique(line).tolist(), int(sample.min()), int(sample.max()) + 1, member.reshape(shape)))
    return ClusterTest(t.reshape(shape), clusters, float(out[0]), int(out[1]), bool(out[2]))
