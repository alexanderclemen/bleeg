"""Reading parts of a path, of an open file, or of bytes, and finding the files that belong together."""
from __future__ import annotations

import json
import os
import threading
import warnings
from typing import Any, BinaryIO

import numpy as np

from ._engine import boot
from ._errors import EegError

# The largest header that the engine accepts, with 8192 channels, and the longest marker file.
MOST_HEADER, MOST_MARKERS = 256 * 8193, 1 << 26


class Source:
    """A recording's bytes, of which only the parts that are asked for are read."""

    def __init__(self, what: str | os.PathLike[str] | BinaryIO | bytes | bytearray | memoryview | np.ndarray) -> None:
        self.path: str | None = None
        self._file: Any = None
        self._bytes: np.ndarray | None = None
        self._lock = threading.Lock()
        if isinstance(what, (str, os.PathLike)):
            # Absolute, so that a later change of folder doesn't matter. Opened for each part, so nothing needs closing.
            self.path = os.path.abspath(what)
            with open(self.path, "rb") as f:
                self.size = f.seek(0, os.SEEK_END)
        elif hasattr(what, "read") and hasattr(what, "seek"):
            self._file = what
            self.size = what.seek(0, os.SEEK_END)
        else:
            self._bytes = np.frombuffer(what, np.uint8)
            self.size = len(self._bytes)

    def is_at(self, path: str | os.PathLike[str]) -> bool:
        """Whether writing to this path would destroy the recording."""
        if self._file is not None:
            try:
                return os.path.samestat(os.fstat(self._file.fileno()), os.stat(path))
            except (OSError, AttributeError):  # Not a file on disk, or nothing there yet.
                return False
        return self.path is not None and os.path.exists(path) and os.path.samefile(path, self.path)

    def read(self, at: int, size: int) -> np.ndarray:
        """Up to ``size`` bytes, and fewer only where the recording ends."""
        size = max(0, min(size, self.size - at))
        if self._bytes is not None:
            return self._bytes[at : at + size]
        if self.path is not None:
            with open(self.path, "rb") as f:
                f.seek(at)
                got = f.read(size)
        else:
            with self._lock:
                self._file.seek(at)
                got = self._file.read(size)
        if not isinstance(got, bytes):
            raise TypeError("the file has to be open in binary mode")
        if len(got) != size:
            raise EegError("cut-short", "The file became shorter while it was being read.")
        return np.frombuffer(got, np.uint8)


def gather(what: Any) -> tuple[Source, np.ndarray, dict[str, Any]]:
    """Where the samples are, the beginning of the recording's header, and what the header says. The header of a
    BrainVision recording names two more files, which are looked for only in its own folder."""
    engine, source = boot(), Source(what)
    head, part = source.read(0, MOST_HEADER), engine.call("eeg_part", source.read(0, 200))
    if part == 2:
        raise EegError("missing-file", "These are the markers of a BrainVision recording. Open its header (.vhdr) instead.")
    if part == 0:
        try:
            return source, head, json.loads(engine.text("eeg_open", head, source.size))
        except EegError as e:
            if e.code == "not-edf" and (source.path or "").lower().endswith(".eeg"):
                raise EegError("missing-file", "If this is from a BrainVision recording, open its header (.vhdr) instead.") from e
            raise
    if source.path is None:
        raise EegError("missing-file", "This is the header of a BrainVision recording. Open it by its path, so that the files beside it can be found.")
    folder, own = os.path.split(source.path)
    names = json.loads(engine.text("eeg_files", head, os.path.splitext(own)[0].encode(errors="replace")))

    def beside(name: str) -> str | None:
        path = os.path.join(folder, name)
        # On Windows a name can hold a drive.
        return path if name and os.path.basename(name) == name and os.path.isfile(path) else None

    data, marks = beside(names["data"]), beside(names["markers"])
    if data is None:
        raise EegError("missing-file", f"This header belongs to {names['data']}, which isn't beside it." if names["data"] else "This header doesn't name the file with the samples.")
    source = Source(data)
    facts = json.loads(engine.text("eeg_open", head, source.size))
    if marks is not None:
        markers = Source(marks)
        if markers.size > MOST_MARKERS:
            raise EegError("bad-header", "The marker file is too long.")
        facts |= json.loads(engine.text("eeg_markers", head, source.size, markers.read(0, MOST_MARKERS)))
    elif names["markers"]:
        facts["missing"] = names["markers"]
        warnings.warn(f"{names['markers']} isn't beside the header, so there are no annotations and no date.", stacklevel=4)
    return source, head, facts
