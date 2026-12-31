"""Reading parts of a path, of an open file, or of bytes, and finding the files that belong together."""
from __future__ import annotations

import json
import os
import struct
import threading
import warnings
from collections.abc import Sequence
from typing import Any, BinaryIO

import numpy as np

from ._engine import boot
from ._errors import EegError

# The largest header that the engine accepts, with 8192 channels, and the longest marker file.
MOST_HEADER, MOST_MARKERS = 256 * 8193, 1 << 26
# The longest contents of a FIF tag that are read, which the engine relies on, and the longest header of a CTF recording.
MOST_KEPT, MOST_RES4 = 1 << 20, 1 << 27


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


class Joined:
    """Several files as if they were one."""

    path = None

    def __init__(self, parts: list[Source]) -> None:
        self._parts = parts
        self.size = sum(p.size for p in parts)

    def is_at(self, path: str | os.PathLike[str]) -> bool:
        return any(p.is_at(path) for p in self._parts)

    def read(self, at: int, size: int) -> np.ndarray:
        out, end = [], min(at + max(0, size), self.size)
        for p in self._parts:
            if at < p.size and end > 0:
                out.append(p.read(max(at, 0), end - max(at, 0)))
            at, end = at - p.size, end - p.size
        return out[0] if len(out) == 1 else np.concatenate(out) if out else np.zeros(0, np.uint8)


def _chain(source: Source, before: int) -> bytes:
    """The tags of one FIF file without the samples, each with the place of its contents; see core/src/fif.blood."""
    at, held, begin, long, out = 0, b"", 0, 1 << 16, bytearray()
    while at + 16 <= source.size:
        if at < begin or at + 16 > begin + len(held):
            held, begin = source.read(at, long).tobytes(), at
        i = at - begin
        kind, _, size, follows = struct.unpack_from(">4I", held, i)
        body, keep = at + 16, kind != 300 and size <= MOST_KEPT
        # A copy that broke off.
        if keep and body + size > source.size:
            break
        out += held[i : i + 16] + struct.pack(">Q", before + body)
        if keep:
            out += held[i + 16 : i + 16 + size] if i + 16 + size <= len(held) else source.read(body, size).tobytes()
        # After samples come more of them, and only their tag is of interest.
        long = 16 if kind == 300 else 1 << 16
        if follows == 0:
            at = body + size
        elif at < follows < 1 << 31:
            at = follows
        else:
            break
    return bytes(out)


def _gather_fif(source: Source) -> tuple[Joined, np.ndarray, dict[str, Any]]:
    """A FIF recording, and the files beside it in which it goes on."""
    engine, parts, head, facts, used = boot(), [], b"BLEEGFIF", {}, set()
    now: Source | None = source
    while now is not None:
        own = _chain(now, sum(p.size for p in parts))
        parts.append(now)
        used.add(now.path)
        head += own
        name = engine.text("eeg_fif_next", b"BLEEGFIF" + own)
        if not name:
            break
        path = os.path.join(os.path.dirname(now.path), name) if now.path and os.path.basename(name) == name else None
        if path in used:
            break
        now = Source(path) if path and os.path.isfile(path) else None
        if now is None:
            facts["continues"] = "another file" if name == "?" else name
            warnings.warn(f"This is only a part: the recording goes on in {facts['continues']}, which isn't beside it.", stacklevel=5)
    joined, start = Joined(parts), np.frombuffer(head, np.uint8)
    return joined, start, json.loads(engine.text("eeg_open", start, joined.size)) | facts


def _gather_ctf(folder: str, header: str | None = None) -> tuple[Joined, np.ndarray, dict[str, Any]]:
    """A CTF recording from its folder."""
    engine, names = boot(), os.listdir(folder)
    heads = [header] if header else sorted(n for n in names if n.lower().endswith(".res4"))
    if not heads:
        raise EegError("missing-file", "This folder holds no CTF recording: there is no .res4 file in it.")
    if len(heads) > 1:
        raise EegError("missing-file", "This folder holds several CTF recordings. Give the path of one .res4 file.")
    stem, data = heads[0][:-5], []
    while (name := f"{stem}.{f'{len(data)}_' if data else ''}meg4") in names:
        data.append(Source(os.path.join(folder, name)))
    if not data:
        raise EegError("missing-file", f"{stem}.meg4 with the samples isn't in this folder.")

    def whole(name: str, most: int) -> np.ndarray:
        if name not in names:
            return np.zeros(0, np.uint8)
        file = Source(os.path.join(folder, name))
        if file.size > most:
            raise EegError("bad-header", f"{name} is too long.")
        return file.read(0, file.size)

    source = Joined(data)
    head = engine.sized(np.uint8, 1 << 20, "eeg_ctf_head", whole(heads[0], MOST_RES4), np.array([d.size for d in data], np.float64), whole("BadChannels", MOST_KEPT))
    facts = json.loads(engine.text("eeg_open", head, source.size))
    if facts["clock"] is not None:
        clock = np.concatenate(read_blocks(source, facts, 0, facts["records"], [facts["clock"]]))
        head = engine.sized(np.uint8, len(head) + (1 << 16), "eeg_ctf_clock", head, source.size, clock)
        facts = json.loads(engine.text("eeg_open", head, source.size))
    facts["markers"] = json.loads(engine.text("eeg_ctf_markers", head, source.size, whole("MarkerFile.mrk", MOST_MARKERS)))
    return source, head, facts


def _gather_shelf(folder: str | None, main: Source | None) -> tuple[Source, np.ndarray, dict[str, Any]]:
    """A recording by Nihon Kohden, Persyst or EGI, of which the engine says what it wants to see."""
    engine, parts, sizes = boot(), [], []
    own = os.path.basename(main.path) if main and main.path else "recording"
    names = json.dumps([own] if main else ["", *os.listdir(folder)]).encode()

    def source(name: str) -> Source | None:
        if main and name == own:
            return main
        path = os.path.join(folder, name) if folder is not None and os.path.basename(name) == name else ""
        return Source(path) if os.path.isfile(path) else None

    while True:
        facts = json.loads(engine.text("eeg_shelf", names, np.array(sizes, np.float64), np.concatenate([np.zeros(0, np.uint8), *parts])))
        if (want := facts["want"]) is None:
            break
        file = source(want["file"])
        if file is None:
            sizes += [-1, 0]
            continue
        step = want["step"]
        parts += (got := [file.read(at, want["long"]) for at in range(want["at"], min(want["at"] + want["times"] * step, file.size), step)])
        sizes += [file.size, sum(map(len, got))]
    data, head = source(facts["data"]), np.frombuffer(facts["head"].encode(), np.uint8)
    opened = [os.path.join(folder, f) for f in facts["files"]] if folder is not None else []
    return data, head, json.loads(engine.text("eeg_open", head, data.size)) | {"own": opened}


def read_blocks(source: Any, facts: dict[str, Any], first: int, count: int, chosen: Sequence[int] | None = None) -> list[np.ndarray]:
    """Records of a file that keeps them in blocks, in pieces. Where a block holds one channel after the other, these are
    the samples of each channel in turn, or of the ``chosen`` ones."""
    at, n = np.array(facts["blocks"], np.int64).reshape(-1, 2).T, len(facts["channels"])
    ends, wide, across = np.append(at[0][1:], facts["records"]), facts["size"] // n, facts["across"]
    if not across:
        chosen = [0]
    elif chosen is None:
        chosen = range(n)
    out = []
    a, b = np.searchsorted(ends, first, "right"), np.searchsorted(at[0], first + count, "left")
    for c in chosen:
        for k in range(a, b):
            low, high = max(int(at[0][k]), first), min(int(ends[k]), first + count)
            inside, size = low - int(at[0][k]), wide if across else facts["size"]
            stretch = facts["stretch"] or int(ends[k] - at[0][k])
            out.append(source.read(int(at[1][k]) + ((c * stretch if across else 0) + inside) * size, (high - low) * size))
    return out


def gather(what: Any) -> tuple[Source | Joined, np.ndarray, dict[str, Any]]:
    """Where the samples are, the beginning of the recording's header, and what the header says. The header of a
    BrainVision recording names two more files, which are looked for only in its own folder."""
    if isinstance(what, (str, os.PathLike)) and os.path.isdir(what):
        folder = os.fspath(what)
        if all(os.path.isfile(os.path.join(folder, n)) for n in ("signal1.bin", "info.xml")):
            return _gather_shelf(folder, None)
        return _gather_ctf(folder)
    engine, source = boot(), Source(what)
    head, part = source.read(0, MOST_HEADER), engine.call("eeg_part", source.read(0, 200))
    if part == 2:
        raise EegError("missing-file", "These are the markers of a BrainVision recording. Open its header (.vhdr) instead.")
    if part == 3:
        return _gather_fif(source)
    if part == 4:
        if source.path is None:
            raise EegError("missing-file", "This is the header of a CTF recording. Open its folder (.ds) by its path.")
        return _gather_ctf(*os.path.split(source.path))
    if part == 6:
        return _gather_shelf(os.path.dirname(source.path) if source.path else None, source)
    if part == 0:
        try:
            return source, head, json.loads(engine.text("eeg_open", head, source.size))
        except EegError as e:
            if e.code == "not-edf" and (source.path or "").lower().endswith(".eeg"):
                raise EegError("missing-file", "If this is from a BrainVision recording, open its header (.vhdr) instead.") from e
            if e.code == "not-edf" and (source.path or "").lower().endswith("meg4"):
                raise EegError("missing-file", "These are the samples of a CTF recording. Open its folder (.ds) instead.") from e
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
    own = [source.path, data, marks]
    source = Source(data)
    facts = json.loads(engine.text("eeg_open", head, source.size))
    # A copy may take the place of none of these.
    facts["own"] = [p for p in own if p]
    if marks is not None:
        markers = Source(marks)
        if markers.size > MOST_MARKERS:
            raise EegError("bad-header", "The marker file is too long.")
        facts |= json.loads(engine.text("eeg_markers", head, source.size, markers.read(0, MOST_MARKERS)))
    elif names["markers"]:
        facts["missing"] = names["markers"]
        warnings.warn(f"{names['markers']} isn't beside the header, so there are no annotations and no date.", stacklevel=4)
    return source, head, facts
