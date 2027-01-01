"""Events from a trigger channel, and from a table beside the recording."""
import json
import shutil
import subprocess
import warnings

import numpy as np
import pytest

import bleeg
from conftest import biosemi, night, pulses
from test_javascript import DIST

CODES = pulses({1: 5, 2.5: 7, 4: 5, 6: 7})
TABLE = "onset\tduration\ttrial_type\tvalue\n1.0\t0.5\tface\t5\n2.5\tn/a\thouse\t7\n"


def of(rec):
    return [(n.at, n.lasts, n.text) for n in rec.notes()]


def test_status(tmp_path):
    rec = bleeg.open(biosemi(tmp_path / "a.bdf", CODES))
    assert (rec.trigger.label, rec.trigger.kind, rec.events) == ("Status", "other", None)
    assert of(rec) == [(1, 0, "5"), (2.5, 0, "7"), (4, 0, "5"), (6, 0, "7")]
    assert rec.average("5", before=0.25, after=0.5).count == 2
    # Eight inputs with nothing connected.
    assert of(bleeg.open(biosemi(tmp_path / "b.bdf", pulses({1: 5, 4: 7}, idle=0xFF00)))) == [(1, 0, "5"), (4, 0, "7")]
    assert of(bleeg.open(biosemi(tmp_path / "c.bdf", CODES * 0))) == []


def test_annotations_come_before_the_channel(tmp_path):
    assert of(bleeg.open(biosemi(tmp_path / "a.bdf", CODES, notes=[(3, "Eyes closed")]))) == [(3, 0, "Eyes closed")]


def test_table(tmp_path):
    path, table = biosemi(tmp_path / "sub-1_task-x_eeg.bdf", CODES), tmp_path / "sub-1_task-x_events.tsv"
    table.write_text(TABLE)
    rec = bleeg.open(path)
    assert rec.events == table.name
    assert of(rec) == [(1, 0.5, "face"), (2.5, 0, "house")]
    assert len(bleeg.open(path, events=False).notes()) == 4
    # Without events it takes nothing away.
    table.write_text("onset\tduration\n")
    rec = bleeg.open(path)
    assert rec.events is None and len(rec.notes()) == 4
    for wrong, why in (("time\n1\n", "one called onset"), ("onset\n2215\n4711\n", "in seconds")):
        table.write_text(wrong)
        with pytest.warns(UserWarning, match=why):
            rec = bleeg.open(path)
        assert len(rec.notes()) == 4


def test_table_of_brainvision(tmp_path):
    night(tmp_path)
    text = (tmp_path / "night.vhdr").read_text()
    path = tmp_path / "sub-1_eeg.vhdr"
    path.write_text(text)
    assert [n.text for n in bleeg.open(path).notes()] == ["Stimulus/S  1", "Comment/eyes, closed"]
    (tmp_path / "sub-1_events.tsv").write_text(TABLE)
    assert [n.text for n in bleeg.open(path).notes()] == ["face", "house"]


def test_javascript_agrees(tmp_path):
    if not shutil.which("node") or not (DIST / "index.js").exists():
        pytest.skip("needs Node and the packed library")
    path, table = biosemi(tmp_path / "sub-1_eeg.bdf", CODES), tmp_path / "sub-1_events.tsv"
    table.write_text(TABLE)
    ask = """
import { readFileSync } from 'node:fs'; import { basename } from 'node:path';
const [library, a, b] = process.argv.slice(1), { open } = await import(library), file = (p, name = basename(p)) => new File([readFileSync(p)], name);
const say = r => r.notes().then(l => [r.events ?? null, r.unused ?? null, l.map(n => [n.at, n.lasts, n.text])]);
console.log(JSON.stringify([await say(await open(file(a))), await say(await open([file(b), file(a)])), await say(await open([file(a), file(b, 'sub-2_events.tsv')]))]));
"""
    run = subprocess.run(["node", "--input-type=module", "-e", ask, (DIST / "index.js").as_uri(), str(path), str(table)], capture_output=True, encoding="utf-8")
    assert run.returncode == 0, run.stderr
    alone, beside, other = json.loads(run.stdout)
    own = [list(n) for n in of(bleeg.open(path, events=False))]
    assert alone == [None, None, own]
    assert beside == [table.name, None, [list(n) for n in of(bleeg.open(path))]]
    assert other == [None, "sub-2_events.tsv isn't used. Its name belongs to another recording.", own]


def test_mne_gets_them(tmp_path):
    pytest.importorskip("mne")
    raw = bleeg.open(biosemi(tmp_path / "a.bdf", CODES)).to_mne()
    assert list(raw.annotations.description) == ["5", "7", "5", "7"]
    assert np.allclose(raw.annotations.onset, [1, 2.5, 4, 6])


def test_marks_made_by_eye(tmp_path):
    path, marks = biosemi(tmp_path / "a.bdf", CODES), tmp_path / "a_bad.tsv"
    marks.write_text("onset\tduration\ttrial_type\n0.9\t0.3\tbad\n3.9\t0.3\tmuscle\n")
    rec = bleeg.open(path)
    assert [(n.at, n.text) for n in rec.notes()] == [(0.9, "bad"), (1, "5"), (2.5, "7"), (3.9, "bad muscle"), (4, "5"), (6, "7")]
    assert rec.average("5", before=0.25, after=0.5).count == 0 and rec.average("7", before=0.25, after=0.5).count == 2
    marks.write_text("nonsense\n")
    with pytest.raises(bleeg.EegError, match="a_bad.tsv marks what is bad"):
        bleeg.open(path)
