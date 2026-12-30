// The viewer in a real browser. Needs playwright-core and a Chromium:
//   npm install --no-save playwright-core && CHROME=/path/to/chrome node --test js/test/viewer.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { openSample } from '../dist/index.js';

const dist = new URL('../dist/', import.meta.url);
const recording = Buffer.from(await (await (await openSample()).deidentify()).arrayBuffer());
const server = createServer(async (q, a) => {
  const name = q.url.slice(1);
  if (name === 'night%20one.edf') return a.end(recording);
  if (name === 'element') { a.setHeader('content-type', 'text/html'); return a.end('<!doctype html><script type="module" src="/viewer.js"></script><eeg-viewer src="/night%20one.edf" style="height:600px"></eeg-viewer>'); }
  try { const body = await readFile(new URL(name, dist)); a.setHeader('content-type', name.endsWith('.js') ? 'text/javascript' : 'text/html'); a.end(body); } catch { a.statusCode = 404; a.end(); }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME });
test.after(async () => { await browser.close(); server.close(); });

async function page(address) {
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  p.faults = [];
  p.on('pageerror', e => p.faults.push(e.message));
  await p.goto(address);
  return p;
}
const ink = p => p.evaluate(() => { const c = document.querySelector('eeg-viewer').shadowRoot.getElementById('traces'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.reduce((s, v, i) => s + (i % 4 === 3 && v > 0), 0); });

test('the single file works from disk, with example, keys and annotations', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href);
  await p.click('#try');
  await p.locator('#marks button').nth(2).waitFor();
  assert.ok(await ink(p) > 10000);
  await p.keyboard.press('PageDown');
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.getElementById('where').textContent.startsWith('0:00:10'));
  await p.locator('#marks button').nth(1).click();
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.getElementById('where').textContent.startsWith('0:00:2'));
  await p.locator('#traces').hover({ position: { x: 500, y: 100 } });
  assert.match(await p.textContent('#tip'), /µV.*at 0:00:3/);
  assert.deepEqual(p.faults, []);
});

test('a bad file says so and stays said, and a good one still opens after it', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href);
  await p.click('#try');
  await p.locator('#marks button').first().waitFor();
  await p.selectOption('#montage', 'average');
  await p.setInputFiles('#pick', fileURLToPath(import.meta.url));
  await p.locator('#say:visible').waitFor();
  await p.waitForTimeout(300);
  assert.match(await p.textContent('#say'), /not an EDF/);
  await p.setInputFiles('#pick', { name: 'good.edf', mimeType: 'application/octet-stream', buffer: recording });
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.getElementById('name').textContent === 'good.edf');
  assert.equal(await p.locator('#say').isVisible(), false);
  assert.deepEqual(p.faults, []);
});

test('montages change the lines, and a bipolar one needs both electrodes', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href);
  await p.click('#try');
  await p.locator('#marks button').first().waitFor();
  assert.deepEqual(await p.locator('#montage > option').allTextContents(), ['As recorded', 'Average reference', 'Bipolar, longitudinal', 'Bipolar, transverse']);
  await p.selectOption('#montage', 'longitudinal');
  await p.waitForTimeout(300);
  await p.locator('#traces').hover({ position: { x: 500, y: 45 } });
  assert.match(await p.textContent('#tip'), /^F7-T3 /);
  await p.getByLabel('EEG F7-Ref').uncheck();
  await p.waitForTimeout(300);
  await p.locator('#traces').hover({ position: { x: 501, y: 15 } });
  assert.match(await p.textContent('#tip'), /^T3-T5 /);
  await p.selectOption('#montage', 'at Cz');
  await p.waitForTimeout(300);
  assert.deepEqual(p.faults, []);
});

test('the spectrum window shows bands while an annotation holds', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href);
  await p.click('#try');
  await p.locator('#marks button').nth(2).waitFor();
  await p.click('#analyse');
  await p.selectOption('#over', 'at Eyes closed');
  await p.waitForFunction(() => /averaged: 21/.test(document.querySelector('eeg-viewer').shadowRoot.getElementById('labsay').textContent));
  assert.equal(await p.locator('#bands tbody tr').count(), 19);
  await p.getByRole('button', { name: 'EEG O1-Ref' }).click();
  await p.locator('#plot').hover({ position: { x: 216, y: 100 } });
  assert.match(await p.textContent('#point'), /^EEG O1-Ref {2}10 Hz {2}\d+\.\d dB$/);
  await p.click('#shut');
  assert.equal(await p.locator('#lab').isVisible(), false);
  assert.deepEqual(p.faults, []);
});

test('the element loads its src and can be driven from the page', async () => {
  const p = await page(`${base}/element`);
  await p.locator('#marks button').nth(2).waitFor();
  assert.equal(await p.textContent('#name'), 'night one.edf');
  await p.evaluate(() => document.querySelector('eeg-viewer').goTo(60));
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.getElementById('where').textContent.startsWith('0:01:00'));
  const said = p.evaluate(() => new Promise(ok => { const v = document.querySelector('eeg-viewer'); v.addEventListener('eeg-error', e => ok(e.detail.code)); v.setAttribute('src', '/missing.edf'); }));
  assert.equal(await said, 'not-found');
  assert.deepEqual(p.faults, []);
});
