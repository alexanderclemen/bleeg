"""Where electrodes sit, and maps of the head."""
from __future__ import annotations

from collections.abc import Sequence
from typing import Literal

import numpy as np
from numpy.typing import ArrayLike

from ._engine import Out, as_json, boot
from ._errors import EegError


def place(name: str) -> tuple[float, float, float] | None:
    """Where an electrode of the 10-20 or 10-10 system sits, in metres from the middle of the head: to the right, to the
    front, and up. None when the name has no place."""
    out = np.zeros(3)
    return (float(out[0]), float(out[1]), float(out[2])) if boot().call("eeg_place", name.encode(), Out(out)) else None


def neighbours(names: Sequence[str]) -> list[tuple[int, int]]:
    """Which electrodes are next to each other, as pairs of indices into ``names``. Names without a place are in no pair."""
    got = boot().sized(np.uint32, 1 << 10, "eeg_neighbours", as_json(list(names)))
    return [(int(a), int(b)) for a, b in got.reshape(-1, 2)]


def topography(
    values: ArrayLike, names: Sequence[str], *, title: str = "", unit: str = "", kind: Literal["signed", "power"] = "signed",
    limit: float | tuple[float, float] | None = None, size: int = 320,
) -> str:
    """A map of the head seen from above as SVG text, from one value per electrode. NaN leaves an electrode out.

    ``kind`` is "signed" (blue below 0, red above) or "power" (one hue from light to dark). ``limit`` is the end of the
    colour scale, or both its ends, to make maps comparable; by default it is what the electrodes reach. ``size`` is the
    width in pixels.
    """
    v = np.asarray(values, np.float64)
    if v.shape != (len(names),):
        raise ValueError(f"expected one value for each of {len(names)} names, but got an array of shape {v.shape}")
    if kind not in ("signed", "power"):
        raise ValueError('kind is either "signed" or "power"')
    low, high = (0.0, 0.0) if limit is None else limit if isinstance(limit, tuple) else (0.0 if kind == "power" else -limit, limit)
    if limit is not None and not high > low:
        raise EegError("bad-map", "The colour scale of a map has to end above where it starts.")
    how = np.array([kind == "power", low, high, size], np.float64)
    return boot().text("eeg_topography", v, as_json(list(names)), how, title.encode(), unit.encode())
