"""Calls into the Blood engine. Everything is copied in and freed again after each call.

To add a function of the engine, give its name and arguments:

    engine.call("eeg_welch", samples, lines, rate, n, Out(result))

Numbers go in as they are, and arrays and bytes as a pointer and a length, so an array must have the type that the
engine expects: ``[f64]`` is ``np.float64``, ``[u32]`` is ``np.uint32``, ``[u8]`` is ``bytes`` or ``np.uint8``. An ``Out``
is copied in and back out.
"""
from __future__ import annotations

import ctypes
import json
import math
import os
import threading
from dataclasses import dataclass
from importlib.resources import files
from typing import Any

import numpy as np
import wasmtime

from ._cache import compiled
from ._errors import EegError

# In the order of ALL_BAD in wasm/src/exports.blood.
NAMES = ["not-edf", "cut-short", "bad-header", "interrupted", "no-data", "bad-window", "too-small", "mixed-rates",
         "bad-epoch", "no-places", "bad-map", "too-few", "bad-shape", "overlap", "flat",
         "not-signals", "odd-layout", "averages", "wrong-length", "not-markers", "only-edf", "bad-band",
         "no-raw", "odd-fif", "not-ctf", "odd-matlab", "not-eeglab", "not-events", "late-events", "not-sound", "mixed-parts", "odd-parts", "no-samples"]

# WebAssembly gives memory back only when a whole instance goes, so one that has grown beyond this isn't kept.
KEEP = 128 << 20


@dataclass
class Out:
    """An array that the engine writes to. ``blank`` when it holds nothing yet that the engine should see."""

    array: np.ndarray
    blank: bool = False


def as_json(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False).encode()


def sample_at(t: float, rate: float) -> int:
    """The number of the first sample at or after a time; a hair less, so that 0.3 s at 10 Hz is sample 3 and not 4."""
    return math.ceil(t * rate - 1e-6)


class _Instance:
    """One running copy of the engine with its own memory. Not for two threads at once."""

    def __init__(self, engine: wasmtime.Engine, module: wasmtime.Module) -> None:
        self.store = wasmtime.Store(engine)
        self.exports = wasmtime.Instance(self.store, module, []).exports(self.store)
        self.memory: Any = self.exports["memory"]
        self.whole: dict[str, list[bool]] = {}
        if "__wasm_call_ctors" in self.exports:
            self.run("__wasm_call_ctors")

    def run(self, name: str, *numbers: float) -> int:
        f: Any = self.exports[name]
        if name not in self.whole:
            self.whole[name] = [str(t) in ("i32", "i64") for t in f.type(self.store).params]
        return f(self.store, *(int(n) if w else float(n) for n, w in zip(numbers, self.whole[name], strict=True)))

    def view(self, at: int, size: int) -> np.ndarray:
        """These bytes of the memory, until the next call: growing may move all of it."""
        start = ctypes.addressof(self.memory.data_ptr(self.store).contents)
        if at + size > self.memory.data_len(self.store):
            raise IndexError("outside the engine's memory")
        return np.frombuffer((ctypes.c_ubyte * size).from_address(start + at), np.uint8)

    def call(self, name: str, args: tuple[Any, ...]) -> int:
        held: list[tuple[int, int]] = []
        outs: list[tuple[np.ndarray, int]] = []
        flat: list[float] = []
        for a in args:
            if isinstance(a, (int, float, np.number)):
                flat.append(a)  # type: ignore[arg-type]
                continue
            array = a.array if isinstance(a, Out) else np.frombuffer(a, np.uint8) if isinstance(a, bytes) else a
            room = max(array.nbytes, 16)
            at = self.run("blood_alloc", room, 16) & 0xFFFFFFFF if room < 1 << 32 else 0
            if not at:
                raise EegError("no-memory", "Not enough memory for this part of the recording.")
            held.append((at, room))
            if not (isinstance(a, Out) and a.blank):
                self.view(at, array.nbytes)[:] = np.ascontiguousarray(array).reshape(-1).view(np.uint8)
            if isinstance(a, Out):
                outs.append((array, at))
            flat += (at, array.size)
        got = self.run(name, *flat)
        for array, at in outs:
            array[...] = self.view(at, array.nbytes).view(array.dtype).reshape(array.shape)
        for at, room in held:
            self.run("blood_free", at, room)
        return got

    def close(self) -> None:
        self.store.close()


class Engine:
    """The compiled engine and the copies of it that are free. Every call has a copy to itself, so threads can call at
    the same time."""

    def __init__(self) -> None:
        self._engine = wasmtime.Engine()
        self._module = compiled(self._engine, files("bleeg").joinpath("engine.wasm").read_bytes())
        self._free: list[_Instance] = []  # append and pop are safe between threads

    def _raw(self, name: str, args: tuple[Any, ...]) -> int:
        try:
            one = self._free.pop()
        except IndexError:
            one = _Instance(self._engine, self._module)
        try:
            got = one.call(name, args)
        except BaseException as e:
            # A copy that stopped in the middle can't be trusted. The next call gets another, and only this one fails.
            one.close()
            if isinstance(e, (wasmtime.WasmtimeError, wasmtime.Trap)):
                raise EegError("engine", "Something went wrong while reading this file.") from e
            raise
        if one.memory.data_len(one.store) > KEEP:
            one.close()
        else:
            self._free.append(one)
        return got

    def call(self, name: str, *args: Any) -> int:
        """Call a function that returns a number from 0, or below 0 for an error."""
        n = self._raw(name, args)
        if n >= 0:
            return n
        why = np.zeros(400, np.uint8)
        k = self._raw("eeg_why", (n, Out(why)))
        raise EegError(NAMES[-1 - n] if -n <= len(NAMES) else "engine", why[:k].tobytes().decode())

    def sized(self, dtype: Any, room: int, name: str, *args: Any) -> np.ndarray:
        """Call a function that tells how much room it needed, with its result in a last argument of its own."""
        while True:
            out = np.empty(room, dtype)
            n = self.call(name, *args, Out(out, blank=True))
            if n <= room:
                return out[:n]
            room = n

    def text(self, name: str, *args: Any) -> str:
        return self.sized(np.uint8, 1 << 16, name, *args).tobytes().decode()


_lock = threading.Lock()
_engine: Engine | None = None


def boot() -> Engine:
    """Start the engine once and hand it out."""
    global _engine
    if _engine is None:
        with _lock:
            if _engine is None:
                _engine = Engine()
    return _engine


def _after_fork() -> None:
    # Another thread of the parent may have held the lock or been inside a copy.
    global _lock, _engine
    _lock, _engine = threading.Lock(), None


if hasattr(os, "register_at_fork"):
    os.register_at_fork(after_in_child=_after_fork)
