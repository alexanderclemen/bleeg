"""Handing recordings to MNE. Only imported when it is used, because MNE isn't needed for anything else."""
from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime, timedelta, timezone
from typing import TYPE_CHECKING

import numpy as np

if TYPE_CHECKING:
    import mne

    from ._recording import Channel, Difference, Recording, Samples


#: MNE's units, tesla and tesla per metre, for one fT and one fT/cm.
SCALE = {"mag": 1e-15, "grad": 1e-13}


def _type(line: Channel | Difference) -> str:
    if line.kind in ("scalp", "bipolar"):
        return "eeg"
    if line.kind == "contact":
        # The names don't tell a depth electrode from a strip or grid, which MNE would call "ecog".
        return "seeg"
    if line.kind in SCALE:
        return line.kind
    label = line.label.upper()
    if line.kind == "volts":
        for part, kind in (("EOG", "eog"), ("ECG", "ecg"), ("EKG", "ecg"), ("EMG", "emg")):
            if part in label:
                return kind
        return "misc"
    return "stim" if label.startswith(("STATUS", "TRIG", "STI", "UPPT")) else "misc"


def _names(lines: Sequence[Channel | Difference]) -> list[str]:
    """Electrode names alone, as MNE's montages have them; MNE needs each to be different."""
    names = [l.name for l in lines]
    taken, out = set(names), []
    for i, n in enumerate(names):
        if names.count(n) > 1:
            k = names[:i].count(n)
            while f"{n}-{k}" in taken:
                k += 1
            n = f"{n}-{k}"
            taken.add(n)
        out.append(n)
    return out


def _date(rec: Recording, start: float) -> datetime | None:
    try:
        day, month, year = (int(x) for x in rec.date.split("."))
        hour, minute, second = (int(x) for x in rec.time.split("."))
        # EDF counts its two digits from 1985 to 2084.
        full = year + (1900 if year >= 85 else 2000)
        # The file doesn't tell the time zone, and MNE wants to be given UTC.
        return datetime(full, month, day, hour, minute, second, tzinfo=timezone.utc) + timedelta(seconds=start)
    except ValueError:
        return None


def to_mne(rec: Recording, lines: Sequence[Channel | Difference], s: Samples) -> mne.io.RawArray:
    import mne

    types = [_type(l) for l in lines]
    volts = np.array([1.0 if l.kind == "other" else SCALE.get(l.kind, 1e-6) for l in lines])
    info = mne.create_info(_names(lines), s.rate, types)
    raw = mne.io.RawArray(np.multiply(s.data, volts[:, None], out=s.data), info, verbose="error")
    raw.info["bads"] = [n for n, l in zip(raw.ch_names, lines, strict=True) if getattr(l, "bad", False)]
    raw.set_meas_date(_date(rec, rec.elapsed(s.start)))
    # Annotations count from the first sample here, and one that began earlier keeps what is left of it.
    end = s.start + s.data.shape[1] / s.rate
    kept = [(max(n.at, s.start), n.at + n.lasts, n.text) for n in rec.notes() if n.at < end and (n.at >= s.start or n.at + n.lasts > s.start)]
    # These two names at a pause keep MNE's filters and epochs from running across it.
    kept += [(p.at, p.at, name) for p in rec.pauses if s.start < p.at < end for name in ("BAD boundary", "EDGE boundary")]
    raw.set_annotations(mne.Annotations([a - s.start for a, _, _ in kept], [min(b, end) - a for a, b, _ in kept], [t for _, _, t in kept]))
    return raw
