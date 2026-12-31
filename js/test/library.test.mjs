// The packed library in Node: node --test js/test/library.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, openSample, EegError, BANDS, place, neighbours, bandPower, topography, tTest, fdr, clusterTest, tfce, effectSize, anova, anovaClusterTest, follow, loudness, smooth } from '../dist/index.js';
import { made, INSIDE } from './made.mjs';

const bytes = async blob => new Uint8Array(await blob.arrayBuffer());
/** The example as bytes: cleaning with everything kept is the shortest way to a copy, so only its header differs. */
const example = async () => bytes(await (await openSample()).deidentify({ keepDate: true }));
const text = (d, a, n) => new TextDecoder().decode(d.subarray(a, a + n)).trim();
const HEAD = 5632, SIZE = 10304;
/** The example's first records as an interrupted recording, with the start and the annotations of each: '+30', or '+30|+30.5=text'. */
function interrupted(d, starts) {
  const out = d.slice(0, HEAD + SIZE * starts.length), put = (s, at) => out.set(new TextEncoder().encode(s), at);
  put('EDF+D', 192); put(String(starts.length).padEnd(8), 236);
  starts.forEach((s, k) => {
    const at = HEAD + k * SIZE + SIZE - 64, [start, ...notes] = s.split('|');
    out.fill(0, at, at + 64);
    put(`${start}\x14\x14\0${notes.map(n => `${n.replace('=', '\x14')}\x14\0`).join('')}`, at);
  });
  return out;
}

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

test('epochs around annotations', async () => {
  const r = await openSample(), channels = ['O1', 'Cz'];
  const e = await r.epochs({ events: ['Eyes closed', 'Eyes open'], channels, before: 0.25, after: 0.5 });
  assert.equal(e.count, 3);
  assert.equal(e.times.length, 193);
  assert.equal(e.times[0], -0.25);
  assert.equal(e.times[192], 0.5);
  assert.deepEqual(e.lines.map(l => l.unit), ['µV', 'µV']);
  assert.deepEqual(e.kept, [{ at: 0.5, text: 'Eyes open' }, { at: 30, text: 'Eyes closed' }, { at: 75, text: 'Eyes open' }]);
  // The second epoch's second line, against the samples themselves less the mean up to and with the event.
  const [, { values }] = await r.samples({ channels, from: 29.75, to: 30.501 }), base = values.subarray(0, 65).reduce((s, v) => s + v, 0) / 65;
  assert.equal(values.length, 193);
  values.forEach((v, i) => assert.ok(Math.abs(v - base - e.data[(1 * 2 + 1) * 193 + i]) < 1e-9));
  const plain = await r.epochs({ events: 'Eyes closed', channels, before: 0.25, after: 0.5, baseline: null });
  assert.deepEqual(plain.data.subarray(193), values);
});

test('epochs that don\'t fit or vary too much are dropped with a reason', async () => {
  const r = await openSample(), events = ['Eyes closed', 'Eyes open'], channels = ['O1'];
  assert.deepEqual((await r.epochs({ events, channels, before: 1 })).dropped, [{ at: 0.5, text: 'Eyes open', why: 'outside' }]);
  const all = await r.epochs({ events, channels }), size = all.times.length;
  const spread = k => { const v = all.data.subarray(k * size, (k + 1) * size); return Math.max(...v) - Math.min(...v); };
  const limit = (spread(1) + Math.max(spread(0), spread(2))) / 2, some = await r.epochs({ events, channels, reject: limit });
  assert.deepEqual(some.dropped, [0, 1, 2].filter(k => spread(k) > limit).map(k => ({ ...all.kept[k], why: 'too-large' })));
  assert.equal(some.count + some.dropped.length, 3);
  assert.ok(some.count > 0 && some.dropped.length > 0);
  await assert.rejects(r.epochs({ events: 'Nothing' }), { code: 'not-found' });
  await assert.rejects(r.epochs(), { code: 'not-found' });
  await assert.rejects(r.epochs({ events, before: 0.2, after: -0.5 }), { code: 'bad-epoch' });
  await assert.rejects(r.epochs({ events, baseline: [-3, 0] }), { code: 'bad-epoch' });
  await assert.rejects(r.epochs({ events, reject: NaN }), { code: 'bad-epoch' });
});

test('an average is the mean of its epochs, however they are loaded', async () => {
  // So far apart that with these filters each is loaded by itself; the last one reaches past the end.
  const r = await openSample(), notes = Array.from({ length: 40 }, (_, i) => ({ at: 3 * i + 2.3, lasts: 0, text: 'x' }));
  const how = { events: 'x', notes, low: 5, high: 40, reference: 'average' }, e = await r.epochs(how), a = await r.average(how), n = e.count, each = e.lines.length * e.times.length;
  assert.equal(n, 39);
  assert.deepEqual(a.dropped, [{ at: 119.3, text: 'x', why: 'outside' }]);
  assert.equal(a.count, n);
  for (let i = 0; i < each; i += 97) {
    let sum = 0, squares = 0;
    for (let k = 0; k < n; k++) sum += e.data[k * each + i];
    for (let k = 0; k < n; k++) squares += (e.data[k * each + i] - sum / n) ** 2;
    assert.ok(Math.abs(a.mean[i] - sum / n) < 1e-9);
    assert.ok(Math.abs(a.error[i] - Math.sqrt(squares / (n - 1) / n)) < 1e-9);
  }
  const one = await r.average({ events: 'Eyes closed' }), none = await r.average({ events: 'Eyes closed', reject: 1e-3 });
  assert.equal(one.count, 1);
  assert.ok(one.error.every(Number.isNaN) && one.mean.every(Number.isFinite));
  assert.equal(none.count, 0);
  assert.ok(none.mean.length === one.mean.length && none.mean.every(Number.isNaN));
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

test('the average reference takes every head electrode, however few are asked for', async () => {
  const r = await openSample(), at = { from: 10, to: 12, reference: 'average' }, heads = r.signals.filter(c => c.kind === 'scalp');
  const [one] = await r.samples({ channels: ['Cz'], ...at }), all = await r.samples({ channels: heads, ...at }), raw = await r.samples({ channels: heads, from: 10, to: 12 });
  assert.deepEqual(one.values, all[heads.findIndex(c => c.name === 'Cz')].values);
  const few = heads.slice(0, 3), [fp1] = await r.samples({ channels: ['Fp1'], from: 10, to: 12, reference: few });
  assert.ok(fp1.values.every((v, i) => Math.abs(v - raw[0].values[i] + (raw[0].values[i] + raw[1].values[i] + raw[2].values[i]) / 3) < 1e-9));
});

test('a page becomes SVG', async () => {
  const s = await (await openSample()).toSVG({ from: 28, to: 38, low: 0.5, high: 70, notch: 50 });
  assert.match(s, /^<svg [^]*Eyes closed[^]*<\/svg>\n$/);
  assert.equal(s.match(/stroke-linejoin/g).length, 20);
});

test('t-tests and false discovery rates', async () => {
  const a = { data: [1, 5, 0, 2, 5, 1, 3, 5, 1, 4, 5, 2, 5, 5, 1], count: 5, size: 3 };
  const one = await tTest(a);
  assert.ok(Math.abs(one.t[0] - Math.sqrt(18)) < 1e-14 && Math.abs(one.p[0] - 0.0132355995636823) < 1e-15 && one.df[0] === 4);
  assert.deepEqual([one.t[1], one.p[1], one.df[1]], [NaN, NaN, NaN]);
  const pairs = await tTest(a, { ...a, data: a.data.map((x, i) => i % 3 ? x : 2 * x) }, { paired: true });
  assert.ok(Math.abs(pairs.t[0] + Math.sqrt(18)) < 1e-14 && Number.isNaN(pairs.t[2]));
  assert.equal((await tTest(a, { data: [3, 1, 0, 3, 2, 2], count: 2, size: 3 })).t[0], 0);
  assert.deepEqual([...await fdr([0.5, NaN, 0.01, 0.25])], [0.5, NaN, 0.03, 0.375]);
  await assert.rejects(tTest({ data: [1, 2], count: 1, size: 2 }), { code: 'too-few' });
  await assert.rejects(tTest({ data: [1, 2, 3], count: 2, size: 2 }), { code: 'bad-shape' });
  await assert.rejects(fdr([2]), { code: 'bad-shape' });
});

test('clusters across time and neighbouring lines', async () => {
  // Three lines of twenty samples in ten measurements: noise, and in lines 0 and 1 a rise from sample 5 to 9.
  const count = 10, size = 60, data = Float64Array.from({ length: count * size }, (_, i) => {
    const sample = i % 20, line = Math.floor(i % size / 20);
    return Math.sin(i * i * 0.7 + i) + (line < 2 && sample >= 5 && sample < 10 ? 3 : 0);
  });
  const a = { data, count, size }, r = await clusterTest(a, null, { lines: 3, neighbours: [[0, 1], [1, 2]], threshold: 4 });
  assert.deepEqual([r.exact, r.permutations, r.threshold], [true, 512, 4]);
  const [c] = r.clusters;
  assert.deepEqual([c.lines, c.from, c.to, c.members.length], [[0, 1], 5, 10, 10]);
  assert.equal(c.p, 1 / 512);
  assert.ok(Math.abs(c.mass - c.members.reduce((s, i) => s + r.t[i], 0)) < 1e-10);
  assert.equal((await clusterTest(a, null, { lines: 3, threshold: 4 })).clusters.length, 2);
  const how = { permutations: 200, seed: 5 }, b = { data: data.map(x => -x), count, size };
  const two = await clusterTest(a, b, how);
  assert.equal(two.exact, false);
  assert.ok(two.clusters[0].mass > 0 && two.clusters[0].p >= 1 / 200);
  assert.deepEqual(two, await clusterTest(a, b, how));
  await assert.rejects(clusterTest(a, null, { lines: 7 }), { code: 'bad-shape' });
  await assert.rejects(clusterTest(a, null, { lines: 3, neighbours: [[0, 3]] }), { code: 'bad-shape' });
  await assert.rejects(clusterTest(a, null, { permutations: -1 }), { code: 'bad-shape' });
  // 2.5 lines would be taken for 2, and line numbers and times be wrong.
  await assert.rejects(clusterTest(a, null, { lines: 2.5 }), { code: 'bad-shape' });
  const typed = await clusterTest(a, null, { lines: 3, neighbours: [Uint32Array.of(0, 1), Uint32Array.of(1, 2)], threshold: 4 });
  assert.deepEqual(typed.clusters, r.clusters);
});

test('an interrupted recording counts recorded time and keeps its runs apart', async () => {
  const d = await example(), seconds = (a, b) => Array.from({ length: b - a }, (_, k) => `+${a + k}`);
  const late = seconds(200, 210); late[3] += '|+203.5=Eyes closed|+100=in between';
  const r = await open(interrupted(d, [...seconds(0, 10), ...late])), whole = await openSample();
  assert.equal(r.seconds, 20);
  assert.deepEqual(r.pauses, [{ at: 10, lasts: 190 }]);
  assert.deepEqual(r.runs(), [[0, 10], [10, 20]]);
  assert.deepEqual(r.runs(256), [[0, 2560], [2560, 5120]]);
  assert.deepEqual([0, 9.5, 10, 12].map(t => r.elapsed(t)), [0, 9.5, 200, 202]);
  assert.deepEqual((await r.notes()).map(n => [n.at, n.text]), [[10, 'in between'], [13.5, 'Eyes closed']]);
  // The samples are those of the example's first 20 seconds, and up to the pause filters see nothing behind it.
  const all = { channels: ['O1', 'ECG'] }, how = { ...all, low: 1, high: 30, notch: 50 };
  assert.deepEqual(await r.samples(all), await whole.samples({ ...all, to: 20 }));
  const first = await open(interrupted(d, seconds(0, 10))), [a, b] = await r.samples({ ...how, to: 10 }), [x, y] = await first.samples(how);
  assert.deepEqual([a.values, b.values], [x.values, y.values]);
  assert.notDeepEqual(a.values, (await whole.samples({ ...how, to: 10 }))[0].values);
  // Four segments of 4 s in each run, where 20 s in one piece would hold nine.
  const [s] = await r.spectrum({ channels: ['O1'] });
  assert.equal(s.segments, 8);
  assert.match(await r.toSVG({ from: 5, to: 15 }), /Pause of 0:03:10/);
  const clean = await open(await r.deidentify({ removeNotes: true }));
  assert.deepEqual(clean.pauses, r.pauses);
  assert.deepEqual(await clean.notes(), []);
});

test('EDF+D without a pause is a continuous recording', async () => {
  const d = await example(), marked = d.slice(); marked.set(new TextEncoder().encode('EDF+D'), 192);
  const r = await open(marked), c = await open(d), how = { from: 20, to: 40, low: 1 };
  assert.deepEqual(r.pauses, []);
  assert.deepEqual(r.runs(), [[0, 120]]);
  assert.deepEqual(await r.notes(), await c.notes());
  assert.deepEqual(await r.samples(how), await c.samples(how));
});

test('files that can\'t be read say why, and the next one still opens', async () => {
  const d = await example();
  const timeless = interrupted(d, ['+0', '+1', '', '+30']), mixed = interrupted(d, ['+0', '+30', '+1']);
  for (const [bad, code] of [[new Uint8Array(10), 'not-edf'], [d.slice(0, 1000), 'cut-short'], [d.slice(0, 5632), 'no-data'], [timeless, 'interrupted'], [mixed, 'overlap']]) {
    await assert.rejects(open(bad), e => e instanceof EegError && e.code === code && e.message.length > 20);
  }
  assert.equal((await open(d.slice(0, 5632 + 10304 * 3 + 50))).cutShort, true);
  assert.equal((await openSample()).signals.length, 20);
});

test('electrodes have places and neighbours', async () => {
  const cz = await place('EEG Cz-Ref');
  assert.ok(Math.abs(cz.x) < 0.002 && cz.z > 0.09);
  assert.deepEqual(await place('T3'), await place('t7'));
  assert.equal(await place('ECG'), null);
  assert.deepEqual(await neighbours(['Cz', 'ECG', 'Fz', 'C4', 'Pz', 'C3']), [[0, 2], [0, 3], [0, 4], [0, 5], [2, 3], [2, 5], [3, 4], [4, 5]]);
  assert.deepEqual(await neighbours([]), []);
  assert.deepEqual(await neighbours(['A1', 'A2', 'A3', 'C3', 'C4']), []);
});

test('maps of the head', async () => {
  const names = ['Fz', 'C3', 'Cz', 'C4', 'Pz', 'ECG'], values = [1, -2, 0.5, 2, 1.5, 900];
  const svg = await topography(values, names, { title: 'a < b', unit: 'µV' });
  assert.match(svg, /^<svg [^]*<\/svg>\n$/);
  assert.match(svg, /a &lt; b/);
  assert.match(svg, />-2<[^]*>2<[^]*>0<[^]*>µV</);
  assert.equal(svg.match(/<title>/g).length, 5);
  assert.match(await topography(values, names, { limit: 7 }), />-7<[^]*>7</);
  assert.match(await topography([1, 2, 3, 4, NaN, 5], names, { kind: 'power' }), />1<[^]*>4</);
  assert.match(await topography(values, names, { kind: 'power', limit: [3, 9] }), />3<[^]*>9</);
  await assert.rejects(topography([1, 2], ['Cz', 'ECG']), { code: 'no-places' });
  await assert.rejects(topography(values, names, { size: 5 }), { code: 'bad-map' });
  await assert.rejects(topography(values, names, { limit: 0 }), { code: 'bad-map' });
  await assert.rejects(topography([1], names), { code: 'too-small' });
});

test('an annotation keeps its sample when the first record starts late', async () => {
  const d = await example(), put = (k, text) => {
    const b = d.subarray(HEAD + (k + 1) * SIZE - 64, HEAD + (k + 1) * SIZE);
    b.fill(0); b.set(new TextEncoder().encode(text));
  };
  put(0, '+0.25\x14\x14\0');
  // 8.204 - 0.25 is 7.954000000000001 in floating point.
  put(8, '+8.25\x14\x14\0+8.204\x14x\x14\0');
  assert.equal((await (await open(d)).notes())[0].at, 7.954);
});

test('effect sizes, analysis of variance and its clusters', async () => {
  const of = (count, f) => ({ count, size: 8, data: Float64Array.from({ length: 8 * count }, (_, k) => f(Math.floor(k / 8), k % 8)) }), noise = (u, i, g) => (u * 7 + i * 3 + g * 5) % 11 / 10;
  const e = await effectSize({ data: [1, 2, 4, 5, 8], count: 5, size: 1 });
  assert.deepEqual([e.difference[0], ...[e.d, e.dLow, e.dHigh, e.low, e.high].map(v => +v[0].toFixed(6))], [4, 1.460593, .116812, 2.737385, .599563, 7.400437]);
  const young = [0, 1].map(c => of(6, (u, i) => noise(u, i, c))), old = [0, 1].map(c => of(9, (u, i) => noise(u, i, c + 2) + (c && i % 4 === 1 ? 5 : 0))), within = { word: 2 };
  const all = await anova([young, old], { within });
  assert.deepEqual(Object.keys(all), ['group', 'word', 'group:word']);
  assert.deepEqual(all['group:word'].df, [1, 13]);
  const t = await tTest(young[0], young[1], { paired: true }), own = (await anova([young], { within })).word;
  own.f.forEach((f, i) => assert.ok(Math.abs(f - t.t[i] ** 2) < 1e-9 * (1 + f)));
  const r = await anovaClusterTest([young, old], { within, effect: 'group:word', lines: 2, neighbours: [[0, 1]], threshold: 50 });
  assert.deepEqual(r.clusters.map(c => [...c.members]), [[1, 5]]);
  assert.ok(r.clusters[0].p < .01 && r.f[1] > 50);
  await assert.rejects(anovaClusterTest([young, old], { within }), /group, word, group:word/);
  await assert.rejects(anova([young[0]]), { code: 'bad-shape' });
  await assert.rejects(anova([young, old]), { code: 'bad-shape' });
  await assert.rejects(anova([[young[0], old[0]]], { within }), { code: 'bad-shape' });
});

test('a row per trial', async () => {
  const r = await openSample(), text = (await r.notes()).find((n, _, all) => all.filter(m => m.text === n.text).length > 1).text;
  const how = { events: text, channels: ['O1', 'O2'], after: .5, reference: 'average' }, e = await r.epochs(how), t = await r.trials({ ...how, windows: [[.1, .2], [.3, .5]] });
  assert.equal(t.trials.length, e.count + e.dropped.length);
  assert.deepEqual(t.columns.length, 4);
  const first = t.trials.find(x => !x.dropped), own = [...e.times.keys()].filter(i => e.times[i] >= .3 && e.times[i] <= .5);
  assert.ok(Math.abs(first.values[1] - own.reduce((s, i) => s + e.data[i], 0) / own.length) < 1e-10);
  const none = await r.trials({ ...how, windows: [.1, .2], reject: 1e-6 });
  assert.ok(none.trials.every(x => x.dropped && x.values.every(Number.isNaN)));
  const lines = none.toCSV('=a,b').split('\n');
  assert.ok(lines[0].startsWith('recording,trial,event,at,dropped,') && lines[1].startsWith(`"'=a,b",1,`) && lines[1].endsWith(',,'));
  await assert.rejects(r.trials({ ...how, windows: [.4, .9] }), { code: 'bad-epoch' });
  await assert.rejects(r.trials(how), { code: 'bad-epoch' });
});

test('contacts inside the skull have their electrodes, average and pairs, without the bad ones', async () => {
  const r = await open(new Blob([made(INSIDE)])), at = { from: 1, to: 3 }, rows = async how => (await r.samples({ ...at, ...how })).map(l => l.values);
  assert.deepEqual(r.signals.map(c => c.kind), INSIDE.map(n => n === 'ECG' ? 'volts' : 'contact'));
  assert.deepEqual(r.signals.map(c => c.shaft), INSIDE.map(n => n === 'ECG' ? '' : n.slice(0, -1)));
  assert.deepEqual(r.montages.shafts.map(l => l.label), ['LAH1-LAH2', 'LAH2-LAH3', 'LAH3-LAH4', 'LAH4-LAH5', "F'1-F'2", "F'2-F'3", "F'3-F'4"]);
  const raw = await rows(), some = await rows({ reference: 'average', bad: ['LAH2', "F'4"] }), left = [0, 2, 3, 4, 5, 6, 7];
  assert.equal(some.length, 8);
  const mean = k => left.reduce((sum, i) => sum + raw[i][k], 0) / left.length;
  for (const k of [0, 77, 199]) assert.ok(Math.abs(some[1][k] - (raw[2][k] - mean(k))) < 1e-9);
  // The ECG stays as it was.
  assert.deepEqual(some[7], raw[9]);
  await assert.rejects(rows({ reference: 'average', bad: r.signals.slice(1) }), { code: 'no-such-channel' });
});

test('power in a band, over time and of a spectrum', async () => {
  const r = await openSample(), at = { channels: ['O1'], power: [8, 12] };
  const [open_] = await r.samples({ ...at, from: 10, to: 20 }), [closed] = await r.samples({ ...at, from: 40, to: 50 });
  const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
  assert.equal(closed.unit, 'dB');
  assert.ok(mean(closed.values) > mean(open_.values) + 6);
  await assert.rejects(r.samples({ power: [8, 200] }), { code: 'bad-band' });
  await assert.rejects(r.samples({ power: [12, 8] }), { code: 'bad-band' });
  const [s] = await r.spectrum({ channels: ['O1'] });
  assert.ok(Math.abs(bandPower(s, ...BANDS.alpha) - s.bands.alpha) < 1e-9 * s.bands.alpha);
  assert.ok(Number.isNaN(bandPower(s, 100, 200)));
  const [a] = await r.average({ events: 'Eyes closed', ...at, before: 2, after: 5 }).then(e => e.lines);
  assert.equal(a.unit, 'dB');
  await assert.rejects(r.average({ events: 'Eyes closed', ...at, reject: 100 }), { code: 'bad-epoch' });
});

test('several notches at once are the notches one by one', async () => {
  const r = await openSample(), of = async notch => (await r.samples({ channels: ['O1'], from: 20, to: 40, notch }))[0].values;
  assert.deepEqual(await of([50]), await of(50));
  assert.notDeepEqual(await of([50, 100]), await of(50));
  await assert.rejects(of(Array(9).fill(50)), { code: 'bad-band' });
});

test('following a sound', async () => {
  const rate = 100, n = 6000, beat = Float64Array.from({ length: n }, (_, i) => (Math.sin(Math.floor(i / 25) * 12.9898) * 43758.5453 % 1) > 0 && i % 25 < 12 ? 1 : 0);
  const wav = new DataView(new ArrayBuffer(44 + 2 * 80 * n)), put = (at, s) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
  put(0, 'RIFF'); put(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, 8000, true); wav.setUint32(28, 16000, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true);
  put(36, 'data'); wav.setUint32(40, 160 * n, true);
  for (let i = 0; i < 80 * n; i++) wav.setInt16(44 + 2 * i, 16384 * beat[Math.floor(i / 80)] * (i % 4 < 2 ? 1 : -1), true);
  const loud = await loudness(new Blob([wav]), { rate });
  assert.equal(loud.length, n);
  loud.forEach((v, i) => { if (beat[i] === beat[i - 1]) assert.ok(Math.abs(v - beat[i] * 0.5 ** 0.6) < 1e-6, `${i}: ${v}`); });
  const x = await smooth(loud, { rate, low: 1, high: 15 }), line = await smooth(x.map((_, i) => 5 * (x[i - 20] ?? 0) + Math.sin(i * i)), { rate, low: 1, high: 15 }), f = await follow(x, [line, line.map((_, i) => Math.sin(i * i * 1.7))], { rate, permutations: 99 });
  assert.equal(f.times[f.weights[0][0].indexOf(Math.max(...f.weights[0][0]))], 0.2);
  assert.ok(f.fit[0] > 0.5 && f.p[0] === 0.01 && f.p[1] > 0.05);
  await assert.rejects(follow(x, [line.slice(1)], { rate }), { code: 'bad-shape' });
  await assert.rejects(loudness(new Blob(['no sound']), { rate }), { code: 'not-sound' });
});

test('clusters without a threshold', async () => {
  // Eight persons, 2 lines × 10 samples, of which samples 3 to 6 stand out in the first line.
  const size = 20, count = 8, data = Float64Array.from({ length: size * count }, (_, i) => Math.sin(i * i * 1.3) + (i % size >= 3 && i % size < 7 ? 3 : 0)), r = await tfce({ data, count, size }, null, { lines: 2, neighbours: [[0, 1]] });
  assert.deepEqual([r.permutations, r.exact, r.t.length, r.score.length], [128, true, 20, 20]);
  assert.ok(r.p.slice(3, 7).every(p => p <= 0.05) && r.p[15] > 0.05, String(r.p));
  assert.deepEqual(r.t, (await tTest({ data, count, size })).t);
});
