"""What must hold for every function of the engine: memory, failures, threads, and the cache."""
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pytest

import bleeg
from bleeg import _cache, _engine
from bleeg._engine import Engine, Out, boot


def memory(e):
    return [i.memory.data_len(i.store) for i in e._free]


def test_a_stopped_copy_is_replaced():
    e = Engine()
    e.sized(np.uint8, 0, "eeg_sample")
    old = e._free[0]
    # Freeing nonsense and writing past an array that is too short both stop the engine.
    with pytest.raises(bleeg.EegError) as err:
        head = bleeg.open_sample()._head
        e.call("eeg_find", head, 1e6, b"O1", Out(np.zeros(0, np.uint32)))
    assert err.value.code == "engine" and err.value.__cause__ is not None
    assert old not in e._free
    assert len(e.sized(np.uint8, 0, "eeg_sample")) > 1e6


def test_nothing_is_left_behind():
    e = Engine()
    for _ in range(200):
        with pytest.raises(bleeg.EegError):
            e.text("eeg_open", bytes(1 << 20), 1 << 20)
        e.call("eeg_welch", np.zeros(100_000), 1, 100.0, 400, Out(np.zeros(206)))
    assert len(e._free) == 1 and memory(e)[0] < 16 << 20


def test_grown_memory_is_given_back():
    e = Engine()
    big = np.random.default_rng(0).normal(size=30_000_000)
    assert e.call("eeg_welch", big, 1, 100.0, 400, Out(np.zeros(206))) > 0
    assert e._free == []
    # More than WebAssembly can address, without taking that much here.
    with pytest.raises(bleeg.EegError) as err:
        e.call("eeg_welch", np.broadcast_to(np.zeros(1), 1 << 30), 1, 100.0, 400, Out(np.zeros(206)))
    assert err.value.code == "no-memory"


def test_threads():
    r = bleeg.open_sample()
    want = [r.samples(i, low=1, high=40).data for i in range(20)]
    with ThreadPoolExecutor(8) as pool:
        for _ in range(3):
            for a, b in zip(pool.map(lambda i: r.samples(i, low=1, high=40).data, range(20)), want):
                assert (a == b).all()


@pytest.mark.skipif(not hasattr(os, "fork"), reason="no fork here")
def test_fork():
    code = """
import os, bleeg
r = bleeg.open_sample(); a = r.samples(0).data
pid = os.fork()
ok = bool((bleeg.open_sample().samples(0).data == a).all())
if pid == 0: os._exit(0 if ok else 1)
assert ok and os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]) == 0
"""
    subprocess.run([sys.executable, "-c", code], check=True, timeout=60)


@pytest.fixture
def cache(tmp_path, monkeypatch):
    if _cache._folder() is None or sys.platform == "darwin":
        pytest.skip("no folder to choose here")
    tmp_path.chmod(0o700)
    monkeypatch.setenv("XDG_CACHE_HOME", str(tmp_path))
    if not _cache._ours(tmp_path.resolve()):
        pytest.skip("others can write to the folder for temporary files")
    return tmp_path / "bleeg"


def compile_count(monkeypatch):
    done, real = [], _cache.wasmtime.Module

    class Module(real):
        def __init__(self, *a):
            done.append(1)
            super().__init__(*a)

    monkeypatch.setattr(_cache.wasmtime, "Module", Module)
    return done


def test_cache(cache, monkeypatch):
    done = compile_count(monkeypatch)
    Engine()
    Engine()
    assert len(done) == 1
    [file] = cache.iterdir()
    assert file.stat().st_mode & 0o077 == 0
    good = file.read_bytes()
    file.write_bytes(good[:-1] + b"?")  # damaged
    Engine().sized(np.uint8, 0, "eeg_sample")
    assert len(done) == 2 and file.read_bytes() == good


@pytest.mark.parametrize("how", ["file", "folder", "above", "link"])
def test_cache_that_others_can_change(cache, monkeypatch, how):
    done = compile_count(monkeypatch)
    Engine()
    [file] = cache.iterdir()
    if how == "link":
        other = cache.parent / "other"
        file.rename(other)
        file.symlink_to(other)
    else:
        {"file": file, "folder": cache, "above": cache.parent}[how].chmod(0o777)
    Engine()
    assert len(done) == 2


def test_no_place_for_a_cache(tmp_path, monkeypatch):
    (tmp_path / "file").touch()
    monkeypatch.setenv("XDG_CACHE_HOME", str(tmp_path / "file"))
    Engine().sized(np.uint8, 0, "eeg_sample")


def test_one_engine_for_all():
    with ThreadPoolExecutor(8) as pool:
        assert len({id(e) for e in pool.map(lambda _: boot(), range(50))}) == 1
    assert _engine.boot() is boot()
