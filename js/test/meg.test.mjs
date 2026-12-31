// MEG recordings (FIF and CTF) with the packed library in Node: node --test js/test/meg.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, neighbours, topography } from '../dist/index.js';
import { fif, ctf, values, NAMES, RATE } from './meg.mjs';

const near = (a, b, off = 1e-6) => assert.ok(Math.abs(a - b) <= off * Math.max(1, Math.abs(b)), `${a} and ${b}`);

test('a FIF recording opens with its units, kinds, bad channel, date and events', async () => {
  const x = values(), r = await open(fif({ x }));
  assert.deepEqual([r.format, r.seconds, r.date, r.time, r.shielded, r.continues, r.files], ['FIF', 4, '01.04.19', '00.00.00', false, undefined, ['made_raw.fif']]);
  assert.deepEqual(r.channels.slice(0, 3).map(c => [c.kind, c.unit]), [['grad', 'fT/cm'], ['grad', 'fT/cm'], ['mag', 'fT']]);
  assert.deepEqual([r.channels[18].kind, r.trigger.label, r.channels.filter(c => c.bad).map(c => c.label)], ['scalp', 'STI 014', ['MEG 0513']]);
  // Bad channels only come when they are named.
  const all = await r.samples({ from: 1.98, to: 2.42 });
  assert.equal(all.length, NAMES.length - 1);
  const [mag, grad, eeg] = await r.samples({ channels: ['MEG 0111', 'MEG 0513', 'EEG 001'], from: 1.98, to: 2.42 });
  for (const i of [0, 4, 5, 109]) { near(mag.values[i], x[495 + i][2] * 1e15); near(grad.values[i], x[495 + i][13] * 1e13); near(eeg.values[i], x[495 + i][18] * 1e6); }
  const notes = await r.notes();
  assert.deepEqual(notes.map(n => n.text), ['1', '2', '1', 'eyes closed', '2', '1', '2', '1', '2', '1']);
  assert.deepEqual(notes.filter(n => n.text === '2').map(n => [n.at, n.lasts]), [[.8, .04], [1.6, .04], [2.4, .04], [3.2, .04]]);
  assert.deepEqual(notes.find(n => n.text === 'eyes closed'), { at: 1.5, lasts: .5, text: 'eyes closed' });
  await assert.rejects(r.deidentify(), { code: 'only-edf' });
  await assert.rejects(r.samples({ channels: ['contact'] }), { code: 'no-such-channel' });
});

test('projections take the noise of the room out of the good magnetometers', async () => {
  const x = values(), r = await open(fif({ x, bads: 'MEG 0611' })), how = { channels: ['mag', 'MEG 0112', 'MEG 0611'], from: 1, to: 2 };
  assert.deepEqual(r.projections, [{ name: 'room-v1', channels: [2, 5, 8, 11, 14, 17], done: false }]);
  const was = await r.samples(how), is = await r.samples({ ...how, projections: true }), good = [2, 5, 8, 11, 14];
  assert.equal(is.length, 7);
  for (const i of [0, 99, 249]) {
    const mean = good.reduce((s, c) => s + x[250 + i][c], 0) / 5;
    good.forEach((c, k) => near(is[k].values[i], (x[250 + i][c] - mean) * 1e15, 1e-4));
  }
  assert.deepEqual([is[5].values, is[6].values], [was[5].values, was[6].values]);
  const { lines } = await r.lines({ channels: ['mag'], projections: true, from: 1, to: 2, columns: 1000 });
  near(lines[0].values[9], is[0].values[9], 1e-4);
  const [spectrum] = await r.spectrum({ channels: ['mag'], projections: true, segment: 1 });
  assert.equal(spectrum.unit, 'fT²/Hz');
  await assert.rejects((await open(ctf())).samples({ projections: true }), { code: 'no-projections' });
});

test('a recording that goes on in other files is one, in any order, and says when one is missing', async () => {
  const x = values(), one = fif({ x, to: 600, next: 'made_raw-1.fif' }), two = fif({ x, from: 600, name: 'made_raw-1.fif' }), whole = await open(fif({ x }));
  for (const files of [[one, two], [two, one]]) {
    const r = await open(files);
    assert.deepEqual([r.seconds, r.files, r.continues, r.pauses], [4, ['made_raw.fif', 'made_raw-1.fif'], undefined, []]);
    assert.deepEqual(await r.samples({ from: 2, to: 3, low: 1 }), await whole.samples({ from: 2, to: 3, low: 1 }));
  }
  const r = await open(one);
  assert.deepEqual([r.seconds, r.continues], [2.4, 'made_raw-1.fif']);
});

test('a pause of the scanner is a pause, and MaxShield is told', async () => {
  const r = await open(fif({ gap: 3, shield: true }));
  assert.deepEqual([r.shielded, r.seconds, r.pauses, r.elapsed(3)], [true, 4, [{ at: 2, lasts: 1.2 }], 4.7]);
  assert.deepEqual(r.runs(RATE), [[0, 500], [500, 1000]]);
});

test('epochs drop by the limit of each kind of sensor', async () => {
  const r = await open(fif()), how = { events: '1', before: .1, after: .1, channels: ['mag', 'grad'] };
  const all = await r.average(how);
  assert.deepEqual([all.count, all.lines.length, all.lines[0].unit, all.lines[6].unit], [5, 17, 'fT', 'fT/cm']);
  assert.equal((await r.epochs({ ...how, reject: { grad: 1 } })).count, 0);
  assert.equal((await r.epochs({ ...how, reject: { grad: 5000, mag: 50000 } })).count, 5);
  for (const reject of [100, { eeg: 100 }, { meg: 1 }, { mag: -1 }]) await assert.rejects(r.epochs({ ...how, reject }), { code: 'bad-epoch' });
});

test('sensors know their neighbours and make maps', async () => {
  const r = await open(fif()), mag = r.signals.filter(c => c.kind === 'mag'), grad = r.signals.filter(c => c.kind === 'grad');
  assert.ok(mag.every(c => c.place));
  const pairs = await neighbours(mag), double = await neighbours(grad);
  assert.ok(pairs.length > 5);
  assert.equal(double.length, 4 * pairs.length + 6);
  assert.deepEqual(await neighbours([...mag, ...grad]).then(l => l.length), pairs.length + double.length);
  assert.match(await topography(mag.map((_, i) => i - 3), mag, { unit: 'fT' }), /^<svg.*fT/s);
  assert.match(await topography(grad.map((_, i) => i - 3), grad, { unit: 'fT/cm' }), /MEG 0112 and MEG 0113/);
  await assert.rejects(topography([...mag, ...grad].map(() => 1), [...mag, ...grad]), { code: 'bad-map' });
  assert.match(await r.toSVG({ channels: ['mag', 'grad', 'eeg'] }), /fT\/cm.*µV/s);
});

test('a CTF folder opens as one recording', async () => {
  const files = ctf(), r = await open(files);
  assert.deepEqual([r.format, r.seconds, r.date, r.time, r.trigger.label, r.pauses], ['CTF', 4, '29.02.24', '10.15.00', 'UPPT001', []]);
  assert.deepEqual(r.channels.filter(c => c.bad).map(c => c.label), ['MLC15']);
  // Across two trials, at 1000 steps per nT and thousand of them per channel.
  const d = new DataView(await files[1].arrayBuffer()), at = (c, i) => d.getInt32(8 + 4 * (Math.floor(i / 250) * 7 * 250 + c * 250 + i % 250));
  const [a, b] = await r.samples({ channels: ['MLC12', 'MLC11'], from: .9, to: 1.2 });
  for (const i of [0, 24, 25, 74]) { near(a.values[i], at(3, 225 + i) * 1e3); near(b.values[i], at(2, 225 + i) * 1e3); }
  assert.deepEqual((await r.notes()).map(n => [n.at, n.text]), [[.4, 'tone'], [.4, '7'], [1.4, '7'], [2.4, 'tone'], [2.4, '7'], [3.4, '7']]);
  assert.deepEqual((await r.average({ events: 'tone', before: .1, after: .1 })).count, 2);
});

test('the clock of a CTF recording tells its pauses and where it was stopped', async () => {
  const r = await open(ctf({ gap: 5, empty: true }));
  assert.deepEqual([r.seconds, r.pauses, r.elapsed(2.5)], [3, [{ at: 2, lasts: 5 }], 7.5]);
  assert.equal((await r.epochs({ events: '7', before: .1, after: .8 })).dropped[0].why, 'pause');
});

test('what is missing or broken is told', async () => {
  const [res4, meg4, marks, bad] = ctf(), whole = fif(), bytes = new Uint8Array(await whole.arrayBuffer());
  await assert.rejects(open([res4, marks]), { code: 'missing-file' });
  await assert.rejects(open(meg4), { code: 'missing-file' });
  await assert.rejects(open([...ctf(), ...ctf({ name: 'other' })]), { code: 'missing-file' });
  assert.deepEqual(await (await open([res4, meg4, bad])).notes().then(n => n.length), 4);
  await assert.rejects(open([res4.slice(0, 3000), meg4]), e => e.code !== 'engine');
  // Cut off in the samples, a recording is as long as what is there; before them it is none.
  const cut = await open(bytes.slice(0, bytes.length - 20000));
  assert.ok(cut.cutShort && cut.seconds > 2 && cut.seconds < 4);
  for (const n of [40, 200, 1000, 3000, 4500]) await assert.rejects(open(bytes.slice(0, n)), e => e.name === 'EegError' && e.code !== 'engine');
  // Any damage gives an answer or an error for people, never a crash.
  for (let k = 0; k < 300; k++) {
    const d = bytes.slice(); d[(k * 7919) % 5500] ^= 1 << k % 8;
    try { const r = await open(d); await r.notes(); await r.samples({ to: Math.min(1, r.seconds), channels: [0] }); } catch (e) { assert.ok(e.name === 'EegError' && e.code !== 'engine', `${k}: ${e.code} ${e.message}`); }
  }
});
