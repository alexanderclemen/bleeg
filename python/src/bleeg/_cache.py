"""Keeps the compiled engine between runs, because compiling it takes a few tenths of a second.

A compiled module is machine code, so it is loaded only from where nobody else can have put it: the file and every
folder above it must belong to this user or to root and be writable by no one else. Anywhere else, and on systems where
that can't be checked, the engine is compiled again each time.
"""
from __future__ import annotations

import hashlib
import os
import platform
import stat
import sys
import tempfile
from importlib.metadata import version
from pathlib import Path

import wasmtime


def _folder() -> Path | None:
    if os.name != "posix":
        return None
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Caches" / "bleeg"
    given = os.environ.get("XDG_CACHE_HOME", "")
    return (Path(given) if os.path.isabs(given) else Path.home() / ".cache") / "bleeg"


def _ours(path: Path) -> bool:
    """Whether only this user and root can change what is found at this path, which has to be a resolved one."""
    for p in (path, *path.parents):
        s = os.lstat(p)
        if stat.S_ISLNK(s.st_mode) or s.st_uid not in (0, os.geteuid()):
            return False
        # In a folder like /tmp anyone can add files, but not replace those of others.
        shared = p != path and s.st_mode & stat.S_ISVTX
        if s.st_mode & 0o022 and not shared:
            return False
    return True


def _load(engine: wasmtime.Engine, file: Path) -> wasmtime.Module | None:
    if not file.exists() or not _ours(file):
        return None
    data = file.read_bytes()
    # The sum is for damage, such as from a full disk. It doesn't protect against people; `_ours` does.
    if hashlib.sha256(data[32:]).digest() != data[:32]:
        return None
    return wasmtime.Module.deserialize(engine, data[32:])


def _save(module: wasmtime.Module, file: Path) -> None:
    body = module.serialize()
    fd, part = tempfile.mkstemp(dir=file.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(hashlib.sha256(body).digest() + body)
        os.replace(part, file)
    except BaseException:
        os.unlink(part)
        raise


def compiled(engine: wasmtime.Engine, wasm: bytes) -> wasmtime.Module:
    """The engine as a module, from the cache when there is a trustworthy one."""
    file = None
    try:
        folder = _folder()
        if folder is not None:
            folder.mkdir(mode=0o700, parents=True, exist_ok=True)
            folder = folder.resolve()
            if _ours(folder):
                name = f"{hashlib.sha256(wasm).hexdigest()[:32]}-{version('wasmtime')}-{sys.platform}-{platform.machine()}"
                file = folder / name
                module = _load(engine, file)
                if module is not None:
                    return module
    except (OSError, RuntimeError, wasmtime.WasmtimeError):
        pass  # No home, no room, or made by another processor: compiling always works.
    module = wasmtime.Module(engine, wasm)
    if file is not None:
        try:
            _save(module, file)
        except (OSError, wasmtime.WasmtimeError):
            pass
    return module
