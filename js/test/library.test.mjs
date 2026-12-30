// The packed library in Node: node --test js/test/library.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, openSample, EegError, BANDS } from '../dist/index.js';

const bytes = async blob => new Uint8Array(await blob.arrayBuffer());
/** The example as bytes: cleaning with everything kept is the shortest way to a copy, so only its header differs. */
const example = async () => bytes(await (await openSample()).deidentify({ keepDate: true }));
const text = (d, a, n) => new TextDecoder().decode(d.subarray(a, a + n)).trim();

test('the example opens with its channels, length and annotations', async () => {
  const r = await openSample();
  assert.equal(r.seconds, 120);
  assert.equal(r.signals.length, 20);
  assert.equal(r.channels[0].label, 'EEG Fp1-Ref');
  assert.equal(r.channels[19].kind, 'volts');
  assert.deepEqual((await r.notes()).map(n => [n.at, n.text]), [[0.5, 'Eyes open'], [30, 'Eyes closed'], [75, 'Eyes open']]);
});

test('samples come by name, number and channel, for exactly the time asked', async () => {
  const r = await openSample();
  const [a, b, c] = await r.samples({ channels: ['O1', 17, r.channels[17]], from: 31, to: 32.5 });
  assert.equal(a.values.length, 384);
  assert.equal(a.start, 31);
  assert.deepEqual(a.values, b.values);
  assert.deepEqual(a.values, c.values);
  await assert.rejects(r.samples({ channels: ['Nose'] }), { code: 'no-such-channel' });
  await assert.rejects(r.samples({ from: 5, to: 5 }), { code: 'bad-window' });
});

test('filters and reference reach the samples', async () => {
  const r = await openSample(), window = { channels: r.channels.slice(0, 19), from: 40, to: 42 };
  const spread = v => Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length);
  // The example's 10 Hz waves with closed eyes, without its slow drift.
  const raw = await r.samples({ ...window, low: 5 }), slow = await r.samples({ ...window, low: 5, high: 5 });
  assert.ok(spread(slow[17].values) < spread(raw[17].values) / 2);
  const flat = await r.samples({ ...window, reference: 'average' });
  assert.ok(Math.abs(flat.reduce((s, c) => s + c.values[100], 0)) < 1e-9);
});

test('montages and references', async () => {
  const r = await openSample(), at = { from: 10, to: 12 }, one = async (channel, how) => (await r.samples({ channels: [channel], ...at, ...how }))[0].values;
  assert.equal(r.montages.longitudinal.length, 18);
  assert.equal(r.montages.longitudinal[1].label, 'F7-T3');
  const [f7, t3, cz] = await Promise.all(['F7', 'T3', 'Cz'].map(c => one(c)));
  assert.deepEqual(await one('F7-T3'), f7.map((x, i) => x - t3[i]));
  assert.deepEqual(await one(r.montages.longitudinal[1]), await one('F7-T3'));
  assert.deepEqual(await one('F7', { reference: 'Cz' }), f7.map((x, i) => x - cz[i]));
  assert.deepEqual(await one('F7', { reference: ['T3', 9] }), f7.map((x, i) => x - (t3[i] + cz[i]) / 2));
  await assert.rejects(one('F7', { reference: 'ears' }), { code: 'no-such-channel' });
});

test('lines hold plain samples or the lowest and highest of each column', async () => {
  const r = await openSample();
  const near = await r.lines({ channels: [0], from: 0, to: 1, columns: 1000 });
  assert.equal(near.lines[0].pairs, false);
  const far = await r.lines({ channels: [0], from: 0, to: 60, columns: 100 });
  assert.equal(far.lines[0].pairs, true);
  assert.equal(far.lines[0].values.length, 200);
  const [{ values }] = await r.samples({ channels: [0], from: 0, to: 60 });
  assert.equal(Math.max(...far.lines[0].values), Math.fround(Math.max(...values)));
});

test('spectra and bands, for the whole recording and while an annotation holds', async () => {
  const r = await openSample(), o1 = (await r.spectrum({ channels: ['O1'] }))[0];
  assert.equal(o1.segments, 59);
  assert.equal(o1.hz[40], 10);
  assert.deepEqual(Object.keys(o1.bands), Object.keys(BANDS));
  assert.deepEqual(await r.stretches('Eyes closed'), [[30, 75]]);
  assert.deepEqual(await r.stretches('Eyes open'), [[0.5, 30], [75, 120]]);
  const [closed] = await r.spectrum({ channels: ['O1'], during: 'Eyes closed' }), [opened] = await r.spectrum({ channels: ['O1'], during: 'Eyes open' });
  assert.ok(closed.bands.alpha > 10 * opened.bands.alpha);
  assert.equal(closed.power.indexOf(Math.max(...closed.power)), 40);
  assert.equal((await r.spectrum()).length, 20);
  await assert.rejects(r.spectrum({ to: 2 }), { code: 'too-short' });
});

test('a cleaned copy has the same samples and no person', async () => {
  const r = await openSample(), d = await bytes(await r.deidentify({ removeNotes: true })), c = await open(d);
  assert.equal(text(d, 8, 80), 'X X X X');
  assert.equal(text(d, 88, 80), 'Startdate X X X X');
  assert.equal(c.date, '01.01.85');
  assert.equal(c.time, r.time);
  assert.deepEqual(await c.notes(), []);
  assert.deepEqual(await c.samples({ to: 20 }), await r.samples({ to: 20 }));
  assert.equal((await (await open(await r.deidentify())).notes()).length, 3);
});

test('a page becomes SVG', async () => {
  const s = await (await openSample()).toSVG({ from: 28, to: 38, low: 0.5, high: 70, notch: 50 });
  assert.match(s, /^<svg [^]*Eyes closed[^]*<\/svg>\n$/);
  assert.equal(s.match(/stroke-linejoin/g).length, 20);
});

test('files that can\'t be read say why, and the next one still opens', async () => {
  const d = await example();
  const paused = d.slice(); paused.set(new TextEncoder().encode('EDF+D'), 192);
  for (const [bad, code] of [[new Uint8Array(10), 'not-edf'], [d.slice(0, 1000), 'cut-short'], [d.slice(0, 5632), 'no-data'], [paused, 'interrupted']]) {
    await assert.rejects(open(bad), e => e instanceof EegError && e.code === code && e.message.length > 20);
  }
  assert.equal((await open(d.slice(0, 5632 + 10304 * 3 + 50))).cutShort, true);
  assert.equal((await openSample()).signals.length, 20);
});
