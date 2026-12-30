// Independent components in Node: node --test js/test/ica.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, openSample } from '../dist/index.js';

const r = await openSample(), heads = r.channels.slice(0, 19), taken = await r.ica();
const without = { ica: taken, components: taken.blinks.found };
/** How the made-up example mixes blinks into its electrodes, and when they come. */
const BLINK = [1, 1, .45, .4, .4, .4, .45, .1, .12, .12, .12, .1, .03, .03, .03, .03, .03, 0, 0];
const hill = (t, mid, wide) => Math.exp(-(((t - mid) / wide) ** 2));
const blinkAt = t => {
  const beat = Math.floor(t / 4) * 4, shut = 1 / (1 + Math.exp((30 - t) * 4)) - 1 / (1 + Math.exp((75 - t) * 4));
  return 130 * (1 - shut) * hill(t, beat + 1.6 + Math.sin(beat * 1.3), .09);
};
const like = (a, b) => {
  const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb);
};

test('the example\'s blinks are one component with the map they were made with', () => {
  assert.equal(taken.labels.length, 19);
  assert.equal(taken.components, 19);
  assert.equal(taken.blinks.found.length, 1);
  assert.deepEqual(taken.blinks.against, ['EEG Fp1-Ref', 'EEG Fp2-Ref']);
  const k = taken.blinks.found[0], map = taken.labels.map((_, i) => taken.mixing[i * 19 + k]);
  assert.ok(like(map, BLINK) > 0.995, `${like(map, BLINK)}`);
  // Its ECG reaches no electrode, so nothing may be called a heartbeat.
  assert.deepEqual(taken.heartbeats.against, ['ECG']);
  assert.deepEqual(taken.heartbeats.found, []);
});

test('without the blinks the electrodes hold what the example had below them', async () => {
  const window = { channels: heads }, before = await r.samples(window), after = await r.samples({ ...window, without });
  // The mean height of a blink's middle above its surroundings; the electrode's own waves even out over many blinks.
  const middles = Array.from({ length: 30 }, (_, k) => 4 * k + 1.6 + Math.sin(4 * k * 1.3)).filter(t => blinkAt(t) > 125);
  const height = v => middles.reduce((s, t) => s + v[Math.round(t * 256)] - (v[Math.round((t - .4) * 256)] + v[Math.round((t + .4) * 256)]) / 2, 0) / middles.length;
  assert.ok(middles.length > 12);
  for (let i = 0; i < 19; i++) {
    assert.ok(Math.abs(height(before[i].values) - 130 * BLINK[i]) < 10, `${before[i].label} ${height(before[i].values)}`);
    assert.ok(Math.abs(height(after[i].values)) < 10, `${after[i].label} ${height(after[i].values)}`);
  }
});

test('cleaned channels go into montages, lines, spectra and pages', async () => {
  const at = { from: 0, to: 10 }, one = async (channel, how) => (await r.samples({ channels: [channel], ...at, without, ...how }))[0].values;
  const [fp1, f7, cz] = await Promise.all(['Fp1', 'F7', 'Cz'].map(c => one(c))), near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
  assert.ok(near(await one('Fp1-F7'), fp1.map((x, i) => x - f7[i])));
  assert.ok(near(await one('Fp1', { reference: 'Cz' }), fp1.map((x, i) => x - cz[i])));
  assert.deepEqual(await one('ECG'), (await r.samples({ channels: ['ECG'], ...at }))[0].values);
  const drawn = await r.lines({ channels: ['Fp1'], ...at, columns: 2000, without });
  assert.equal(drawn.lines[0].values[500], Math.fround(fp1[500]));
  const delta = async how => (await r.spectrum({ channels: ['Fp1'], to: 28, ...how }))[0].bands.delta;
  assert.ok(await delta({ without }) < 0.3 * await delta());
  assert.notEqual(await r.toSVG({ ...at, without }), await r.toSVG(at));
  assert.deepEqual(await one('Fp1', { without: { ica: taken, components: [] } }), (await r.samples({ channels: ['Fp1'], ...at }))[0].values);
});

test('an average reference leaves one component less, and the mean of a cleaned page stays 0', async () => {
  const f = await r.ica({ reference: 'average' });
  assert.equal(f.components, 18);
  assert.equal(f.blinks.found.length, 1);
  const got = await r.samples({ channels: heads, reference: 'average', from: 3, to: 4, without: { ica: f, components: f.blinks.found } });
  assert.ok(Math.abs(got.reduce((s, c) => s + c.values[77], 0)) < 1e-9);
});

test('components may be one number or a set', async () => {
  const at = { channels: ['Fp1'], to: 2 }, [k] = taken.blinks.found, want = await r.samples({ ...at, without: { ica: taken, components: [k] } });
  for (const components of [k, new Set([k])]) assert.deepEqual(await r.samples({ ...at, without: { ica: taken, components } }), want);
});

test('all components together are the recording', async () => {
  const [x] = await r.samples({ channels: ['O1'], from: 40, to: 41, without: { ica: taken, components: Array.from({ length: 19 }, (_, k) => k) } });
  assert.ok(x.values.every(v => Math.abs(v - taken.mean[17]) < 1e-6));
});

test('the same seed gives the same, and mistakes say what is wrong', async () => {
  assert.deepEqual((await r.ica({ to: 20, components: 5 })).mixing, (await r.ica({ to: 20, components: 5 })).mixing);
  await assert.rejects(r.ica({ channels: ['Fp1-F7', 'O1'] }), { code: 'no-such-channel' });
  await assert.rejects(r.ica({ to: 0.1 }), { code: 'too-few' });
  await assert.rejects(r.ica({ channels: [] }), { code: 'no-signals' });
  await assert.rejects(r.samples({ without: { ica: taken, components: [19] } }), { code: 'no-such-component' });
  for (const components of [taken.blinks, undefined, '1']) await assert.rejects(r.samples({ to: 1, without: { ica: taken, components } }), { code: 'no-such-component' });
  await assert.rejects(r.samples({ without: { ica: { ...taken, labels: taken.labels.toReversed() }, components: [1] } }), { code: 'no-such-channel' });
  await assert.rejects(r.samples({ without: { ica: { ...taken, mean: new Float64Array(3) }, components: [1] } }), { code: 'bad-window' });
});

test('samples that lie ages apart are taken apart as fast', { timeout: 20000 }, async () => {
  const d = new Uint8Array(await (await r.deidentify()).arrayBuffer());
  d.set(new TextEncoder().encode('1e300   '), 244);
  const f = await (await open(d)).ica({ channels: ['Fp1', 'O1', 'Cz'], components: 2 });
  assert.equal(f.components, 2);
});
