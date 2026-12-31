// Recordings by Nihon Kohden, Persyst and EGI, made by tests/clinic/make.py, with the packed library: node --test js/test/clinic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { open } from '../dist/index.js';

const here = new URL('../../tests/clinic/', import.meta.url), file = async name => new File([await readFile(new URL(name, here))], name.split('/').pop());
const CASES = {
  'Nihon Kohden': ['ward.LOG', 'ward.21E', 'ward.EEG'], Persyst: ['night.dat', 'night.lay'],
  EGI: (await readdir(new URL('net.mff', here))).map(n => `net.mff/${n}`),
};
const files = kind => Promise.all(CASES[kind].map(file));

test('samples, pauses, names and events', async () => {
  for (const kind of Object.keys(CASES)) {
    const r = await open(await files(kind)), notes = await r.notes();
    assert.deepEqual([r.format, r.seconds, r.date, r.time, r.pauses.map(p => [p.at, p.lasts])], [kind, 3, '29.02.24', '23.59.58', [[2, 10]]]);
    const x = await r.samples({ channels: [0, 1, 2], from: 1.5, to: 2.8 });
    x.forEach((c, i) => assert.ok(c.values.length === 130 && c.values.every((v, k) => Math.abs(v - 100 * i - (150 + k) % 50) < .05), kind));
    assert.ok(notes.length >= 2 && notes.every(n => n.at < 3), kind);
  }
});

test('what is missing is told', async () => {
  await assert.rejects(open(await file('night.lay')), { code: 'missing-file', message: 'This header belongs to old name.dat; open both together.' });
  const alone = await open(await file('many.EEG'));
  assert.deepEqual([alone.seconds, alone.channels.map(c => c.label), (await alone.notes()).length], [3, ['Fp1', 'Fz', 'Input 301'], 0]);
  await assert.rejects(open([await file('many.EEG'), await file('ward.EEG')]), { code: 'missing-file' });
});

test('damaged files end in an answer', async () => {
  let seed = 11;
  const chance = n => (seed = seed * 48271 % 2147483647) % n;
  for (const kind of Object.keys(CASES)) {
    const whole = await files(kind);
    for (let k = 0; k < 150; k++) {
      const which = chance(whole.length), d = new Uint8Array(await whole[which].arrayBuffer()), told = [...d.keys()].filter(i => d[i] && (d.length < 4000 || i < 0x1900));
      for (let j = 0; j < 1 + k % 3; j++) d[told[chance(told.length)]] = chance(256);
      const some = whole.with(which, new File([k % 5 ? d : d.slice(0, chance(d.length))], whole[which].name));
      try { const r = await open(some); await r.notes(); await r.samples({ from: 0, to: Math.min(r.seconds, 3) }); } catch (e) { assert.equal(e.name, 'EegError', `${kind} ${k}: ${e.stack}`); }
    }
  }
});
