"""Builds the wheel, installs it into a new environment, and runs it from there. Needs the network for the dependencies."""
import os
import subprocess
import sys
import venv
import zipfile
from pathlib import Path

import pytest

pytest.importorskip("build")

CODE = """
import sys, bleeg
assert bleeg.__file__.startswith(sys.prefix), bleeg.__file__
r = bleeg.open_sample()
assert r.spectrum("O1", during="Eyes closed").power[0].argmax() == 40
try: r.to_mne()
except ModuleNotFoundError: pass
else: raise AssertionError("MNE should not be needed")
"""


def test_wheel(tmp_path):
    here = Path(__file__).parents[1]
    subprocess.run([sys.executable, "-m", "build", "--wheel", "--outdir", tmp_path, here], check=True, capture_output=True)
    [wheel] = tmp_path.glob("*.whl")
    assert wheel.name.endswith("-py3-none-any.whl")
    names = zipfile.ZipFile(wheel).namelist()
    assert {"bleeg/engine.wasm", "bleeg/py.typed"} <= set(names)
    assert sum(n.endswith(("/LICENSE", "/NOTICE")) for n in names) == 2
    venv.create(tmp_path / "env", with_pip=True, symlinks=os.name != "nt")
    python = tmp_path / "env" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    subprocess.run([python, "-m", "pip", "install", "-q", wheel], check=True)
    env = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
    subprocess.run([python, "-c", CODE], check=True, cwd=tmp_path, env=env)
