"""The same questions to the packed JavaScript library, which has the same engine: the answers must be the same to the last bit."""
import base64
import json
import re
import shutil
import subprocess
import zlib
from importlib.resources import files
from pathlib import Path

import numpy as np
import pytest

import bleeg
from conftest import night

DIST = Path(__file__).parents[2] / "js/dist"
ASK = """
import { readFileSync } from 'node:fs'; import { basename } from 'node:path';
const [library, ...paths] = process.argv.slice(1), { open } = await import(library);
const r = await open(paths.map(p => new File([readFileSync(p)], basename(p)))), notes = await r.notes(), events = notes.at(-1).text;
const values = async how => (await r.samples(how)).map(l => [...l.values]), look = { low: 1, high: 40, reference: 'average' };
const ica = await r.ica({ to: 40, seed: 3 }), without = { ica, components: [0] };
const mean = async how => { const a = await r.average({ events, ...how }); return [...a.mean, ...a.error]; };
console.log(JSON.stringify([
  notes.map(n => [n.at, n.lasts, n.text]), r.pauses.map(p => [p.at, p.lasts]), await values({ to: 9 }), await values({ to: 9, ...look, without }),
  (await r.spectrum({ segment: 1, ...look, without })).map(l => [...l.power]), await mean({ ...look, without }), [...(await r.epochs({ events, low: 1 })).data],
  [...ica.mean], [...ica.unmixing], [...ica.mixing], [...ica.blinks.scores], [...ica.heartbeats.scores], ica.blinks.found, ica.rounds, ica.step,
  await r.toSVG({ to: 4, without, reference: 'average' }), await values({ to: 9, power: [20, 40], notch: [30, 35], reference: 'average', bad: r.signals.length > 2 ? ['Cz'] : [] }), await mean({ power: [20, 40] }),
]));
"""


@pytest.mark.parametrize("which", ["example", "MULTIPLEXED", "VECTORIZED"])
def test_same_bits(example, tmp_path, which):
    if not shutil.which("node") or not (DIST / "index.js").exists():
        pytest.skip("needs Node and the packed library")
    if not same_engine():
        pytest.skip("js/dist holds another engine: run build.sh")
    paths = [example]
    if which != "example":
        paths = [night(tmp_path, which, more="Mk4=New Segment,,751,1,0,20240229101512000000\r\n"), tmp_path / "night.vmrk", tmp_path / "night.eeg"]
    run = subprocess.run(["node", "--input-type=module", "-e", ASK, (DIST / "index.js").as_uri(), *map(str, paths)], capture_output=True, encoding="utf-8")
    assert run.returncode == 0, run.stderr
    r = bleeg.open(paths[0])
    notes, look = r.notes(), dict(low=1, high=40, reference="average")
    events, ica = notes[-1].text, r.ica(stop=40, seed=3)
    mean, power = r.average(events, **look, without=(ica, [0])), r.average(events, power=(20, 40))
    ours = [
        [[n.at, n.lasts, n.text] for n in notes], [[p.at, p.lasts] for p in r.pauses], r.samples(stop=9).data, r.samples(stop=9, **look, without=(ica, [0])).data,
        r.spectrum(segment=1, **look, without=(ica, [0])).power, np.concatenate([mean.mean.ravel(), mean.error.ravel()]), r.epochs(events, low=1).data.ravel(),
        ica.mean, ica.unmixing.ravel(), ica.mixing.ravel(), ica.blinks.scores, ica.heartbeats.scores, ica.blinks.found, ica.rounds, ica.step,
        r.svg(stop=4, without=(ica, [0]), reference="average"), r.samples(stop=9, power=(20, 40), notch=[30, 35], reference="average", bad="Cz" if which == "example" else ()).data,
        np.concatenate([power.mean.ravel(), power.error.ravel()]),
    ]
    for i, (theirs, mine) in enumerate(zip(json.loads(run.stdout), ours, strict=True)):
        if isinstance(mine, np.ndarray):
            # JSON has null for what is no number.
            assert np.array_equal(np.array(theirs, np.float64), mine, equal_nan=True), i
        else:
            assert theirs == mine, i


def same_engine():
    """js/dist is packed by build.sh, so in between it can be older than python/src."""
    packed = re.search(r"ENGINE = '([^']+)'", (DIST / "index.js").read_text())
    return zlib.decompress(base64.b64decode(packed[1]), -15) == files("bleeg").joinpath("engine.wasm").read_bytes()
