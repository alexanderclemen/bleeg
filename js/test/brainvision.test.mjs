// BrainVision recordings with the packed library in Node: node --test js/test/brainvision.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, openSample } from '../dist/index.js';
import { night } from './night.mjs';

test('three files open as one recording, in any order and layout', async () => {
  for (const orientation of ['MULTIPLEXED', 'VECTORIZED']) for (const format of ['INT_16', 'INT_32', 'IEEE_FLOAT_32']) {
    const [vhdr, vmrk, eeg] = night({ orientation, format }), r = await open([eeg, vhdr, vmrk]);
    assert.deepEqual([r.format, r.date, r.time, r.seconds, r.cutShort, r.missing], ['BrainVision', '29.02.24', '10.15.00', 4, false, undefined]);
    const [o1, cz] = await r.samples({ channels: ['O1', 'Cz'], from: 2, to: 3 });
    assert.deepEqual([o1.values.length, o1.unit, o1.values[7], cz.values[7]], [250, 'µV', 107, 3.5]);
    assert.deepEqual(await r.notes(), [{ at: 1, lasts: 0, text: 'Stimulus/S  1' }, { at: 2, lasts: 0.5, text: 'Comment/eyes, closed' }]);
    assert.deepEqual(await r.stretches('Comment/eyes, closed'), [[2, 2.5]]);
    assert.match(await r.toSVG({ to: 4 }), /eyes, closed/);
    await assert.rejects(r.deidentify(), { code: 'only-edf' });
  }
});

test('bytes without names, and a longer stretch than one piece', async () => {
  const points = 700000, files = night({ orientation: 'VECTORIZED', points }), r = await open(await Promise.all(files.map(async f => new Uint8Array(await f.arrayBuffer()))));
  assert.equal(r.seconds, 2800);
  const how = { from: 2700, to: 2701, low: 1 };
  assert.deepEqual(await r.samples(how), await (await open(night({ points }))).samples(how));
  assert.equal((await r.samples({ channels: [1], from: 2700 }))[0].values.at(-1), 199);
});

test('what is missing is told by name', async () => {
  const [vhdr, vmrk, eeg] = night(), [, , other] = night({ name: 'day' });
  for (const files of [vhdr, [vhdr, vmrk], [vhdr, other]]) await assert.rejects(open(files), { code: 'missing-file', message: 'This header belongs to night.eeg; open both together.' });
  for (const files of [eeg, vmrk, [vmrk, eeg], []]) await assert.rejects(open(files), { code: 'missing-file' });
  const r = await open([vhdr, eeg]);
  assert.deepEqual([r.missing, r.date, await r.notes()], ['night.vmrk', '', []]);
  await assert.rejects(open([vhdr, eeg, new File(['nothing'], 'night.vmrk')]), { code: 'not-markers' });
  await assert.rejects(open([...night({ extra: 'DataType=FREQUENCYDOMAIN\r\n' })]), { code: 'not-signals' });
  await assert.rejects(open([...night({ orientation: 'VECTORIZED', extra: 'DataPoints=1001\r\n' })]), { code: 'wrong-length' });
  assert.equal((await open([...night({ extra: 'DataPoints=1001\r\n' })])).cutShort, true);
});

test('segments with dates leave a pause of known length, others one of unknown length', async () => {
  const again = async marker => { const [vhdr, vmrk, eeg] = night(); return open([vhdr, new File([await vmrk.text(), marker], vmrk.name), eeg]); };
  // The second segment starts after 500 samples, which are 2 seconds, but 12 seconds after the first.
  const r = await again('Mk4=New Segment,,501,1,0,20240229101512000000\r\n');
  assert.deepEqual(r.pauses, [{ at: 2, lasts: 10 }]);
  assert.deepEqual(r.runs(250), [[0, 500], [500, 1000]]);
  assert.equal(r.elapsed(3), 13);
  const { dropped } = await r.epochs({ events: 'Stimulus/S  1', before: 0.5, after: 1.5 });
  assert.equal(dropped[0].why, 'pause');
  const [low] = await r.samples({ channels: ['Cz'], from: 2, to: 4, low: 1 });
  assert.equal(low.values.length, 500);
  assert.deepEqual((await again('Mk4=New Segment,,501,1,0\r\n')).pauses, [{ at: 2, lasts: NaN }]);
});

test('a header can\'t bring pauses of its own', async () => {
  const [vhdr, vmrk, eeg] = night(), forged = new File([vhdr, '[Comment]\n\0bleeg pauses\0', new Float64Array([0, 100, 5, 9])], 'night.vhdr');
  await assert.rejects(open([forged, vmrk, eeg]), { code: 'bad-header' });
});

test('the clock keeps the fraction of a second that the start time leaves out', async () => {
  const [vhdr, vmrk, eeg] = night(), text = (await vmrk.text()).replace('20240229101500000000', '20240229101500750000');
  const start = async more => open([vhdr, new File([text, more], vmrk.name), eeg]);
  const whole = await start(''), cut = await start('Mk4=New Segment,,501,1,0,20240229101512250000\r\n');
  assert.deepEqual([whole.time, whole.pauses, whole.elapsed(3)], ['10.15.00', [], 3.75]);
  assert.deepEqual([cut.pauses, cut.elapsed(1), cut.elapsed(2)], [[{ at: 2, lasts: 9.5 }], 1.75, 12.25]);
  assert.deepEqual(await whole.samples({ low: 1 }), await (await open(night())).samples({ low: 1 }));
});

test('a copy of any recording as BrainVision holds the same', async () => {
  for (const r of [await openSample(), await open(night())]) {
    const files = await r.toBrainVision({ name: 'copy' }), back = await open(files);
    assert.deepEqual(files.map(f => f.name), ['copy.vhdr', 'copy.eeg', 'copy.vmrk']);
    assert.deepEqual([back.date, back.time, back.seconds, back.pauses, (await back.notes()).length], [r.date, r.time, r.seconds, r.pauses, (await r.notes()).length]);
    const [a, b] = [await r.samples({ to: 2 }), await back.samples({ to: 2 })];
    a.forEach((l, i) => { assert.equal(l.unit, b[i].unit); l.values.forEach((v, k) => assert.ok(Math.abs(v - b[i].values[k]) <= 1e-7 * Math.abs(v))); });
  }
  const r = await openSample(), part = await open(await r.toBrainVision({ channels: ['O1', 'Cz-Pz'], from: 2, to: 5, low: 1, dated: false }));
  assert.deepEqual([part.seconds, part.date, part.channels.map(c => c.name)], [3, '', ['O1', 'Cz-Pz']]);
  await assert.rejects(r.toBrainVision({ from: 5, to: 5 }), { code: 'bad-window' });
});
