// EEGLAB recordings with the packed library in Node: node --test js/test/eeglab.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { open } from '../dist/index.js';

const file = async name => new File([await readFile(new URL(`../../tests/eeglab/${name}`, import.meta.url))], name);

test('samples, channels, events and breaks, however the file is packed', async () => {
  for (const name of ['five', 'packed', 'seven', 'beside']) {
    const files = name === 'beside' ? [await file('beside.fdt'), await file('beside.set')] : [await file(`${name}.set`)], r = await open(files);
    assert.deepEqual([r.format, r.seconds, r.date, r.pauses.map(p => [p.at, p.lasts]), r.signals.map(c => c.kind)], ['EEGLAB', 10, '', [[5, 1]], ['scalp', 'scalp', 'scalp', 'volts']], name);
    assert.deepEqual(r.signals.map(c => c.label), ['Fp1', 'Cz', 'O2', 'VEOG']);
    assert.deepEqual((await r.notes()).map(n => [n.at, n.lasts, n.text]), [[1, 0, 'go'], [3, .5, '7'], [4.995, 0, 'boundary'], [7, 0, 'stop']]);
    const x = await r.samples();
    x.forEach((c, i) => assert.ok(c.values.length === 1000 && c.values.every((v, k) => v === i * 1000 + k), name));
  }
});

test('bytes without a name, and epochs', async () => {
  const r = await open(new Uint8Array(await (await file('epochs.set')).arrayBuffer()));
  assert.deepEqual([r.seconds, r.pauses.length, (await r.notes()).length], [10, 9, 2]);
});

test('what is missing is told by name', async () => {
  const [set, fdt] = [await file('beside.set'), await file('beside.fdt')];
  await assert.rejects(open(set), { code: 'missing-file', message: 'The samples of this recording are in beside.fdt; open both files together.' });
  await assert.rejects(open(fdt), { code: 'missing-file' });
  await assert.rejects(open([set, fdt, await file('five.set')]), { code: 'missing-file' });
  assert.equal((await open([new File([set], 'new.set'), new File([fdt], 'new.fdt')])).seconds, 10);
});

test('damaged files end in an answer', async () => {
  let seed = 7;
  const chance = n => (seed = seed * 48271 % 2147483647) % n;
  for (const name of ['five', 'packed', 'seven']) {
    const whole = new Uint8Array(await (await file(`${name}.set`)).arrayBuffer()), told = [...whole.keys()].filter(i => whole[i]);
    for (let k = 0; k < 60; k++) {
      const d = k % 5 ? whole.slice() : whole.slice(0, 1 + chance(whole.length));
      if (k % 5) d[told[chance(told.length)]] = chance(256);
      try { await (await open(d)).samples({ to: 1 }); } catch (e) { assert.equal(e.name, 'EegError', `${name} ${k}: ${e.stack}`); }
    }
  }
});
