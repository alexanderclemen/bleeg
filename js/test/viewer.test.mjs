// The viewer in a real browser. Needs playwright-core and a Chromium:
//   npm install --no-save playwright-core && CHROME=/path/to/chrome node --test js/test/viewer.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { openSample } from '../dist/index.js';
import { made, HEADS, INSIDE } from './made.mjs';
import { night } from './night.mjs';
import { fif, ctf } from './meg.mjs';

const dist = new URL('../dist/', import.meta.url);
const recording = Buffer.from(await (await (await openSample()).deidentify()).arrayBuffer());
let asked = 0;
const server = createServer(async (q, a) => {
  const name = q.url.slice(1);
  if (name === 'night%20one.edf') return a.end(recording);
  if (name === 'element') { a.setHeader('content-type', 'text/html'); return a.end('<!doctype html><script type="module" src="/viewer.js"></script><eeg-viewer src="/night%20one.edf" style="height:600px"></eeg-viewer>'); }
  if (name === 'strict') { a.setHeader('content-type', 'text/html'); a.setHeader('content-security-policy', "worker-src 'none'"); return a.end('<!doctype html><script src="/viewer.script.js"></script><eeg-viewer style="height:600px"></eeg-viewer>'); }
  if (name === 'slow.edf') { asked++; return setTimeout(() => a.end(recording), 1500); }
  if (name === 'early') { a.setHeader('content-type', 'text/html'); return a.end('<!doctype html><script src="/viewer.script.js"></script><eeg-viewer src="/slow.edf" style="height:600px"></eeg-viewer>'); }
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

test('the single file works from disk, with keys and annotations', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href);
  await p.setInputFiles('#pick', { name: 'made-up.edf', mimeType: '', buffer: recording });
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

test('the real examples open with their credit, and leave no setting behind', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href), $ = id => p.locator(`#${id}`);
  await p.route('https://raw.githubusercontent.com/**', async route => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: await readFile(new URL(`../../examples/recordings/${route.request().url().split('/').pop()}`, import.meta.url)) }));
  const again = () => p.evaluate(() => { document.querySelector('eeg-viewer').shadowRoot.getElementById('start').hidden = false; });
  for (const [key, marks, licence] of [['words', 240, 'CC0'], ['seizure', 1, 'ODC-BY 1.0'], ['sleep', 46, 'ODC-BY 1.0']]) {
    await again();
    await p.click(`[data-example=${key}]`);
    await p.waitForFunction(n => document.querySelector('eeg-viewer').shadowRoot.querySelectorAll('#marks button').length === n, marks);
    assert.equal(await $('terms').textContent(), licence);
    assert.match(await $('source').getAttribute('href'), /^https:/);
    assert.doesNotMatch(await $('facts').textContent(), /recorded/);
    assert.equal(await $('say').isVisible(), false);
    assert.ok(await ink(p) > 10000);
  }
  await p.setInputFiles('#pick', { name: 'own.edf', mimeType: '', buffer: recording });
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.getElementById('name').textContent === 'own.edf');
  assert.equal(await $('about').isVisible(), false);
  assert.deepEqual(await Promise.all(['win', 'sens', 'low', 'high', 'notch'].map(id => $(id).inputValue())), ['10', '10', '0.5', '70', '50']);
  await p.unroute('https://raw.githubusercontent.com/**');
  await p.route('https://raw.githubusercontent.com/**', route => route.abort());
  await again();
  await p.click('[data-example=words]');
  await p.waitForFunction(() => /could not be loaded/.test(document.querySelector('eeg-viewer').shadowRoot.getElementById('say').textContent));
  assert.equal(await $('name').textContent(), 'own.edf');
  assert.deepEqual(p.faults, []);
});

test('a bad file says so and stays said, and a good one still opens after it', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href);
  await p.setInputFiles('#pick', { name: 'made-up.edf', mimeType: '', buffer: recording });
  await p.locator('#marks button').first().waitFor();
  await p.selectOption('#montage', 'average');
  await p.setInputFiles('#pick', fileURLToPath(import.meta.url));
  await p.locator('#say:visible').waitFor();
  await p.waitForTimeout(300);
  assert.match(await p.textContent('#say'), /not a recording that bleeg can read/);
  await p.setInputFiles('#pick', { name: 'good.edf', mimeType: 'application/octet-stream', buffer: recording });
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.getElementById('name').textContent === 'good.edf');
  assert.equal(await p.locator('#say').isVisible(), false);
  assert.deepEqual(p.faults, []);
});

test('a BrainVision recording opens from its three files, picked or dropped', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href), files = await Promise.all(night().map(async f => ({ name: f.name, mimeType: '', buffer: Buffer.from(await f.arrayBuffer()) })));
  await p.setInputFiles('#pick', files);
  await p.locator('#marks button').nth(1).waitFor();
  assert.equal(await p.textContent('#name'), 'night.vhdr');
  assert.equal(await p.textContent('#facts'), 'BrainVision, 2 channels, 250 Hz, 0:00:04, recorded 29.02.24 at 10.15.00');
  assert.ok(await ink(p) > 1000);
  await p.setInputFiles('#pick', files.slice(0, 1));
  await p.locator('#say:visible').waitFor();
  assert.match(await p.textContent('#say'), /belongs to night\.eeg/);
  await p.evaluate(list => {
    const d = new DataTransfer();
    for (const [name, text] of list) d.items.add(new File([Uint8Array.from(atob(text), c => c.charCodeAt(0))], name));
    document.querySelector('eeg-viewer').dispatchEvent(new DragEvent('drop', { dataTransfer: d }));
  }, [files[2], files[0]].map(f => [f.name, f.buffer.toString('base64')]));
  await p.waitForFunction(() => /they are in night\.vmrk/.test(document.querySelector('eeg-viewer').shadowRoot.getElementById('say').textContent));
  assert.match(await p.textContent('#facts'), /0:00:04$/);
  assert.deepEqual(p.faults, []);
});

test('montages change the lines, and a bipolar one needs both electrodes', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href);
  await p.setInputFiles('#pick', { name: 'made-up.edf', mimeType: '', buffer: recording });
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

const inner = (p, id) => p.evaluate(id => document.querySelector('eeg-viewer').shadowRoot.getElementById(id).textContent, id);
/** Until the annotations are read and nothing is being computed. */
const settled = p => p.waitForFunction(() => { const $ = id => document.querySelector('eeg-viewer').shadowRoot.getElementById(id); return !$('lab').hasAttribute('aria-busy') && !/still being read/.test($('labsay').textContent); });
/** Open a made-up recording and one view of the window. */
async function analyse(view, buffer = made(), address = new URL('eeg-viewer.html', dist).href, more) {
  const p = await page(address);
  if (more) await p.emulateMedia(more);
  await p.locator('#pick').waitFor({ state: 'attached' });
  await p.setInputFiles('#pick', { name: 'made.edf', mimeType: 'application/octet-stream', buffer });
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.getElementById('name').textContent === 'made.edf');
  await p.waitForTimeout(200);
  await p.click('#analyse');
  await p.getByText(view, { exact: true }).click();
  await settled(p);
  return p;
}
/** Dark pixels of the plot whose colour is close to this one. */
const near = (p, rgb) => p.evaluate(rgb => { const c = document.querySelector('eeg-viewer').shadowRoot.getElementById('plot'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 250 && rgb.every((v, k) => Math.abs(d[i + k] - v) < 12)) n++; return n; }, rgb);

test('the average of one annotation, with map, keys and the reasons for dropped epochs', async () => {
  const p = await analyse('Average');
  assert.deepEqual(await p.locator('#event option').allTextContents(), ['a (12 times)', 'b (12 times)']);
  assert.match(await inner(p, 'labsay'), /^a: 12 epochs kept, 0 dropped\. Filters of the viewer: low cut 0\.5 Hz, high cut 70 Hz, mains filter 50 Hz\./);
  assert.equal(await p.locator('#table tbody tr').count(), HEADS.length);
  await p.getByRole('button', { name: 'Cz', exact: true }).click();
  const [low, at] = await p.locator('#table tr.on td').allTextContents();
  assert.ok(Number(low) < -10 && Number(low) > -25, low);
  assert.ok(Math.abs(parseFloat(at) - .3) < .08, at);
  await p.locator('#maps img').waitFor();
  await p.locator('#plot').focus();
  await p.keyboard.press('Home');
  assert.match(await inner(p, 'point'), /^Cz {2}-0\.2 s {2}-?\d+\.\d µV$/);
  await p.keyboard.press('ArrowRight');
  assert.match(await p.getAttribute('#plot', 'aria-valuetext'), /-0\.19 s/);
  await p.getByText('-0.190 s').waitFor();
  assert.equal(await p.locator('#test').isVisible(), false);
  await p.fill('#reject', '120'); await p.keyboard.press('Enter'); await p.locator('#reject').blur(); await settled(p);
  assert.match(await inner(p, 'labsay'), /^a: \d+ epochs? kept, \d+ dropped \(\d+ over the limit\)/);
  await p.fill('#reject', ''); await p.fill('#after', '9'); await p.locator('#after').blur(); await settled(p);
  assert.match(await inner(p, 'labsay'), /too close to the start or end/);
  assert.deepEqual(p.faults, []);
});

test('two annotations are compared and the difference is tested', async () => {
  const p = await analyse('Average');
  await p.selectOption('#versus', 'at b'); await settled(p);
  assert.equal(await p.locator('#versus option:disabled').textContent(), 'a (12 times)');
  assert.deepEqual(await p.locator('#legend span').allTextContents(), ['a, 12 epochs', 'b, 12 epochs']);
  await p.getByRole('button', { name: 'Cz', exact: true }).click();
  assert.ok(await near(p, [194, 19, 45]) > 100 && await near(p, [23, 20, 20]) > 100);
  await p.click('#test'); await settled(p);
  assert.match(await inner(p, 'labsay'), /a and b differ: \d+ groups? .* Cz takes part .*between 0\.[012]\d\d and 0\.[45]\d\d s \(p (= 0\.00\d|< 0\.001)\)/);
  await p.selectOption('#event', 'at b'); await settled(p);
  assert.equal(await p.inputValue('#versus'), '');
  assert.equal(await p.locator('#test').isVisible(), false);
  assert.deepEqual(p.faults, []);
});

test('components with blinks are found, taken out and put back', async () => {
  const p = await analyse('ICA', made(), `${base}/element`);
  // Every blink is over this limit, so it tells whether they are still there.
  await p.getByText('Average', { exact: true }).click(); await p.fill('#reject', '120'); await p.locator('#reject').blur(); await settled(p);
  assert.match(await inner(p, 'labsay'), /^a: \d epochs? kept/);
  await p.getByText('ICA', { exact: true }).click();
  await p.getByRole('button', { name: 'Find components' }).click();
  await p.locator('#table input').first().waitFor();
  await settled(p);
  const ticked = await p.locator('#table input:checked').count();
  assert.ok(ticked >= 1 && ticked <= 2, String(ticked));
  await p.locator('#table img').nth(3).waitFor();
  await p.getByRole('button', { name: 'Remove from the traces' }).click();
  const files = [], heard = f => files.push(f.suggestedFilename());
  p.on('download', heard); await p.getByRole('button', { name: 'Save cleaned copy' }).click(); await settled(p); await p.waitForTimeout(500); p.off('download', heard);
  assert.deepEqual(files.sort(), ['cleaned.eeg', 'cleaned.vhdr', 'cleaned.vmrk']);
  const note = `${ticked} component${ticked === 1 ? '' : 's'} removed`;
  assert.equal(await inner(p, 'cleanedsay'), note);
  await p.getByText('Average', { exact: true }).click(); await settled(p);
  assert.match(await inner(p, 'labsay'), new RegExp(note));
  assert.match(await inner(p, 'labsay'), /^a: 12 epochs kept, 0 dropped/);
  await p.click('#shut');
  assert.ok(await p.locator('#cleaned').isVisible());
  await p.click('#uncleaned');
  assert.equal(await p.locator('#cleaned').isVisible(), false);
  assert.deepEqual(p.faults, []);
});

test('files without annotations, with one channel or with very many say what is possible', async () => {
  let p = await analyse('Average', made(['Cz'], []));
  assert.match(await inner(p, 'labsay'), /no annotations/);
  assert.ok(await p.locator('#event').isDisabled());
  await p.getByText('ICA', { exact: true }).click();
  assert.match(await inner(p, 'labsay'), /at least two head electrodes/);
  assert.ok(await p.locator('#find').isDisabled());
  p = await analyse('Average', made(['Cz']));
  assert.equal(await p.locator('#table tbody tr').count(), 1);
  assert.equal(await p.locator('#maps img').count(), 0);
  p = await analyse('Average', made(Array.from({ length: 139 }, (_, i) => `E${i + 1}`), Array.from({ length: 1200 }, (_, i) => ({ at: 1 + i / 25, text: `A <b>long</b> text ${i % 600} ${'that goes on '.repeat(6)}` })), 60, 50));
  assert.match(await inner(p, 'labsay'), /2 epochs kept/);
  assert.equal(await p.locator('#event option').count(), 501);
  assert.match(await p.locator('#event option').last().textContent(), /^and 100 other texts$/);
  assert.ok((await p.locator('#event option').first().textContent()).length < 75);
  assert.deepEqual(p.faults, []);
});

test('closing, opening and changing views while something is computed leaves the last one', async () => {
  const p = await analyse('ICA', made(Array.from({ length: 100 }, (_, i) => `E${i + 1}`), undefined, 60, 200));
  for (let i = 0; i < 4; i++) {
    await p.click('#find'); await p.click('#shut'); await p.click('#analyse');
    await p.getByText('Average', { exact: true }).click(); await p.getByText('Spectrum', { exact: true }).click(); await p.getByText('ICA', { exact: true }).click();
  }
  await p.click('#find'); await p.getByRole('button', { name: 'Stop' }).click();
  assert.match(await inner(p, 'labsay'), /^Stopped\./);
  await p.getByText('Average', { exact: true }).click(); await settled(p);
  assert.match(await inner(p, 'labsay'), /12 epochs kept/);
  assert.equal(await inner(p, 'spent'), '');
  assert.deepEqual(p.faults, []);
});

test('a page that forbids workers still gets its answers', async () => {
  const p = await analyse('Average', made(), `${base}/strict`);
  assert.match(await inner(p, 'labsay'), /12 epochs kept/);
  assert.deepEqual(p.faults, []);
});

test('the window fits a narrow screen and its text can be read in the dark', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const p = await analyse('Average', made(), undefined, { colorScheme });
    await p.setViewportSize({ width: 360, height: 640 });
    await p.selectOption('#versus', 'at b'); await settled(p);
    const wide = await p.evaluate(() => { const b = document.querySelector('eeg-viewer').shadowRoot.getElementById('lab'); return b.scrollWidth - b.clientWidth; });
    assert.ok(wide <= 0, `${wide} px too wide`);
    const poor = await p.evaluate(() => {
      const css = getComputedStyle(document.querySelector('eeg-viewer')), light = n => { const v = css.getPropertyValue(n).trim().match(/\w\w/g).map(h => parseInt(h, 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
      return ['--ink', '--soft', '--mark', '--other'].flatMap(a => ['--paper', '--side'].map(b => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return [a, b, (x + .05) / (y + .05)]; })).filter(r => r[2] < 4.5);
    });
    assert.deepEqual(poor, []);
  }
});

test('the spectrum window shows bands while an annotation holds', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href);
  await p.setInputFiles('#pick', { name: 'made-up.edf', mimeType: '', buffer: recording });
  await p.locator('#marks button').nth(2).waitFor();
  await p.click('#analyse');
  await p.selectOption('#over', 'at Eyes closed');
  await p.waitForFunction(() => /averaged: 21/.test(document.querySelector('eeg-viewer').shadowRoot.getElementById('labsay').textContent));
  assert.equal(await p.locator('#table tbody tr').count(), 19);
  await p.getByRole('button', { name: 'EEG O1-Ref' }).click();
  await p.locator('#plot').hover({ position: { x: 216, y: 100 } });
  assert.match(await p.textContent('#point'), /^EEG O1-Ref {2}10 Hz {2}\d+\.\d dB$/);
  await p.click('#shut');
  assert.equal(await p.locator('#lab').isVisible(), false);
  assert.deepEqual(p.faults, []);
});

test('a pause is marked, and the time of day after it is right', async () => {
  // The example, whose second half starts an hour late.
  const late = Buffer.from(recording), text = s => Buffer.from(s, 'latin1');
  late.set(text('EDF+D'), 192);
  for (let k = 60; k < 120; k++) { const at = 5632 + (k + 1) * 10304 - 64; late.fill(0, at, at + 64); late.set(text(`+${k + 3600}\x14\x14\0`), at); }
  const p = await page(new URL('eeg-viewer.html', dist).href), where = () => p.evaluate(() => document.querySelector('eeg-viewer').shadowRoot.getElementById('where').textContent);
  await p.setInputFiles('#pick', { name: 'late.edf', mimeType: 'application/octet-stream', buffer: late });
  await p.locator('#marks button', { hasText: 'Pause of 1:00:00' }).click();
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.getElementById('where').textContent.startsWith('0:00:5'));
  assert.equal(await where(), '0:00:58 (10:00:58)');
  await p.evaluate(() => document.querySelector('eeg-viewer').goTo(60));
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.getElementById('where').textContent.startsWith('0:01:00'));
  assert.equal(await where(), '0:01:00 (11:01:00)');
  if (process.env.SHOT) { await p.evaluate(() => document.querySelector('eeg-viewer').goTo(55)); await p.waitForTimeout(400); await p.screenshot({ path: process.env.SHOT }); }
  assert.deepEqual(p.faults, []);
});

test('after a pause of unknown length no time of day is made up', async () => {
  const [vhdr, vmrk, eeg] = night({ points: 10000 }), files = [vhdr, new File([await vmrk.text(), 'Mk4=New Segment,,5001,1,0\r\n'], vmrk.name), eeg];
  const p = await page(new URL('eeg-viewer.html', dist).href), where = t => p.evaluate(async t => { const v = document.querySelector('eeg-viewer'); v.goTo(t); await new Promise(ok => setTimeout(ok, 300)); return v.shadowRoot.getElementById('where').textContent; }, t);
  await p.setInputFiles('#pick', await Promise.all(files.map(async f => ({ name: f.name, mimeType: 'application/octet-stream', buffer: Buffer.from(await f.arrayBuffer()) }))));
  await p.locator('#marks button', { hasText: 'Pause of unknown length' }).waitFor();
  assert.deepEqual([await where(5), await where(25)], ['0:00:05 (10:15:05)', '0:00:25']);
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

const named = (p, name) => p.waitForFunction(name => document.querySelector('eeg-viewer').shadowRoot?.getElementById('name').textContent === name, name);
const file = (name, buffer) => ({ name, mimeType: 'application/octet-stream', buffer });

test('an element that stands after the script loads its src, unless somebody opens a file meanwhile', async () => {
  const p = await page(`${base}/early`);
  await named(p, 'slow.edf');
  const before = asked;
  await p.reload();
  await p.setInputFiles('#pick', file('own.edf', made()));
  await named(p, 'own.edf');
  await p.waitForTimeout(2000);
  assert.equal(asked, before + 1);
  assert.equal(await inner(p, 'name'), 'own.edf');
  // Made by a script, with the address before it is in the page.
  await p.evaluate(() => { document.querySelector('eeg-viewer').remove(); const v = document.createElement('eeg-viewer'); v.setAttribute('src', '/slow.edf'); document.body.append(v); });
  await named(p, 'slow.edf');
  assert.deepEqual(p.faults, []);
});

/** Forty minutes, read in two pieces, the second of them slowly. */
async function long() {
  const p = await page(new URL('eeg-viewer.html', dist).href);
  await p.evaluate(() => { const read = Blob.prototype.arrayBuffer; let n = 0; Blob.prototype.arrayBuffer = async function () { if (this.size > 3e6 && n++) await new Promise(ok => setTimeout(ok, 1500)); return read.call(this); }; });
  await p.setInputFiles('#pick', file('long.edf', made(HEADS, Array.from({ length: 800 }, (_, i) => ({ at: 2 + i * 2.9, text: i % 2 ? 'b' : 'a' })), 2400, 200)));
  await named(p, 'long.edf');
  return p;
}
test('an average waits until all annotations are read', async () => {
  const p = await long();
  await p.click('#analyse');
  await p.getByText('Average', { exact: true }).click();
  assert.match(await inner(p, 'labsay'), /still being read/);
  await settled(p);
  assert.match(await inner(p, 'labsay'), /^a: 400 epochs kept, 0 dropped/);
  assert.deepEqual(p.faults, []);
});

test('a bad file opened meanwhile takes no annotations from the recording that stays', async () => {
  const p = await long();
  await p.setInputFiles('#pick', fileURLToPath(import.meta.url));
  await p.locator('#marks button').nth(799).waitFor({ state: 'attached' });
  assert.equal(await inner(p, 'name'), 'long.edf');
  assert.match(await inner(p, 'say'), /not a recording that bleeg can read/);
});

test('missing values in one channel leave the plot, the map and the other channels alone', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href), names = ['Fz', 'Cz', 'Pz', 'C3', 'C4'], points = 2000, x = new Float32Array(points * 5);
  for (let i = 0; i < points; i++) for (let c = 0; c < 5; c++) x[i * 5 + c] = c === 1 && i >= 500 && i < 550 ? NaN : (c + 1) * Math.sin(i / 8 + c);
  const marks = [310, 510, 710, 910];
  const part = (name, text) => ({ name, mimeType: '', buffer: Buffer.from(text) });
  await p.setInputFiles('#pick', [
    part('gap.vhdr', `Brain Vision Data Exchange Header File Version 1.0\n[Common Infos]\nCodepage=UTF-8\nDataFile=gap.eeg\nMarkerFile=gap.vmrk\nDataFormat=BINARY\nDataOrientation=MULTIPLEXED\nNumberOfChannels=5\nSamplingInterval=10000\n[Binary Infos]\nBinaryFormat=IEEE_FLOAT_32\n[Channel Infos]\n${names.map((n, i) => `Ch${i + 1}=${n},,1,µV`).join('\n')}\n`),
    part('gap.vmrk', `Brain Vision Data Exchange Marker File, Version 1.0\n[Common Infos]\nDataFile=gap.eeg\n[Marker Infos]\n${marks.map((m, i) => `Mk${i + 1}=Stimulus,x,${m},1,0`).join('\n')}\n`),
    { name: 'gap.eeg', mimeType: '', buffer: Buffer.from(x.buffer) }]);
  await named(p, 'gap.vhdr');
  for (const f of ['low', 'high', 'notch']) await p.selectOption(`#${f}`, '0');
  await p.waitForTimeout(300);
  // Cz is the second of five rows; its page starts with values and has a gap from 5 to 5.5 s.
  const drawn = await p.evaluate(() => { const c = document.querySelector('eeg-viewer').shadowRoot.getElementById('traces'), h = c.height / 5, w = c.width - 118, count = (a, b) => c.getContext('2d').getImageData(118 + a * w / 10, h * 1.1, (b - a) * w / 10, h * .8).data.filter((v, i) => i % 4 === 3 && v > 60).length; return [count(1.1, 1.9), count(5.15, 5.4)]; });
  assert.ok(drawn[0] > 50, String(drawn)); assert.equal(drawn[1], 0);
  await p.click('#analyse');
  await p.getByText('Average', { exact: true }).click(); await settled(p);
  assert.match(await inner(p, 'labsay'), /4 epochs kept.*1 channel without a mean/);
  assert.deepEqual(await p.locator('#table tbody tr').nth(1).locator('td').allTextContents(), ['–', '–', '–', '–']);
  assert.ok(await near(p, [194, 19, 45]) > 100);
  assert.match(await inner(p, 'maps').then(async () => { await p.locator('#maps img').waitFor(); return inner(p, 'maps'); }), /full colour at \d*[2-9]\.?\d* µV/);
  await p.getByText('Spectrum', { exact: true }).click(); await settled(p);
  await p.selectOption('#over', 'all'); await settled(p);
  assert.match(await inner(p, 'labsay'), /1 channel without a spectrum/);
  assert.ok(await near(p, [194, 19, 45]) > 100);
  assert.deepEqual(p.faults, []);
});

test('limits, unknown places and several recordings at once are told', async () => {
  const p = await analyse('Average', made(['E1', 'E2', 'E3']));
  await p.fill('#before', '-3'); await p.locator('#before').blur(); await settled(p);
  assert.equal(await p.inputValue('#before'), '0');
  await p.selectOption('#versus', 'at b'); await p.click('#test'); await settled(p);
  assert.match(await inner(p, 'labsay'), /neighbouring times with p < 0\.05\. No two of these channels are known|No reliable difference/);
  await p.click('#shut');
  await p.setInputFiles('#pick', [file('one.edf', made()), file('two.edf', made())]);
  await named(p, 'one.edf');
  assert.match(await inner(p, 'say'), /^Only one\.edf is shown/);
  assert.deepEqual(p.faults, []);
});

test('very many channels are painted, and the bar shows annotations up to the end', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href), notes = Array.from({ length: 3000 }, (_, i) => ({ at: +(1 + i / 52).toFixed(3), text: 'x' }));
  await p.setInputFiles('#pick', file('many.edf', made(Array.from({ length: 1500 }, (_, i) => `E${i + 1}`), [], 4, 4)));
  await named(p, 'many.edf');
  await p.click('#all'); await p.waitForTimeout(1500);
  assert.ok(await p.evaluate(() => { const c = document.querySelector('eeg-viewer').shadowRoot.getElementById('traces'); return c.getContext('2d').getImageData(0, 0, c.width, 400).data.some(v => v > 0); }));
  await p.setInputFiles('#pick', file('notes.edf', made(['Cz'], notes, 60, 100)));
  await named(p, 'notes.edf');
  await p.waitForFunction(() => parseFloat(document.querySelector('eeg-viewer').shadowRoot.getElementById('ticks').lastChild?.style.left) > 95);
});

test('contacts inside the skull: electrodes as a whole, pairs, and the mean of their high gamma', async () => {
  const p = await analyse('Average', made(INSIDE, undefined, 60, 400));
  assert.equal(await p.inputValue('#sens'), '50');
  await p.selectOption('#what', '70:150'); await settled(p);
  assert.match(await inner(p, 'labsay'), /Power from 70 to 150 Hz/);
  assert.ok(await p.locator('#reject').isDisabled());
  assert.equal(await p.locator('#table tbody tr').count(), 9);
  await p.click('#shut');
  await p.selectOption('#montage', 'shafts');
  const shown = () => p.evaluate(() => document.querySelector('eeg-viewer').shadowRoot.querySelectorAll('#channels input:checked').length), all = await shown();
  await p.locator('#channels .shaft').first().click();
  assert.equal(await shown(), all - 5);
  await p.locator('#channels .shaft').first().click();
  assert.equal(await shown(), all);
  assert.equal(await p.locator('#channels .shaft').count(), 2);
  assert.ok(await ink(p) > 1000);
  assert.deepEqual(p.faults, []);
});

/** Made Files as the browser takes them. */
const taken = files => Promise.all(files.map(async f => ({ name: f.name, mimeType: '', buffer: Buffer.from(await f.arrayBuffer()) })));

test('an EEGLAB recording opens from its two files', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href), at = name => fileURLToPath(new URL(`../../tests/eeglab/${name}`, import.meta.url));
  await p.setInputFiles('#pick', [at('beside.fdt'), at('beside.set')]);
  await named(p, 'beside.set');
  assert.equal(await p.locator('#channels input').count(), 4);
  assert.ok(await ink(p) > 1000);
  assert.deepEqual(p.faults, []);
});

/** The files of the made recordings by Nihon Kohden, Persyst and EGI, and the names they get. */
const WARD = [[['ward.21E', 'ward.LOG', 'ward.EEG'], 'ward.EEG'], [['night.dat', 'night.lay'], 'night.lay'], [['info.xml', 'info1.xml', 'epochs.xml', 'coordinates.xml', 'Events_DIN.xml', 'signal1.bin'].map(n => `net.mff/${n}`), 'EGI recording']]
  .map(([names, title]) => [names.map(n => fileURLToPath(new URL(`../../tests/clinic/${n}`, import.meta.url))), title]);

test('recordings from the ward open from their files', async () => {
  for (const [files, title] of WARD) {
    const p = await page(new URL('eeg-viewer.html', dist).href);
    await p.setInputFiles('#pick', files);
    await named(p, title);
    // Three seconds on a page of ten.
    assert.ok(await ink(p) > 200);
    assert.equal(await inner(p, 'say'), '');
    assert.deepEqual(p.faults, []);
  }
});

test('MEG: one kind of sensor at a time, with the noise of the room taken out', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href);
  await p.setInputFiles('#pick', await taken([fif({ shield: true })]));
  await named(p, 'made_raw.fif');
  assert.match(await inner(p, 'say'), /MaxShield/);
  assert.deepEqual(await p.locator('#channels .shaft').allTextContents(), ['6 Magnetometers', '12 Gradiometers', '1 Electrode', '1 Other channel']);
  const ticked = () => p.locator('#channels input:checked').count();
  assert.equal(await ticked(), 6);
  assert.equal(await p.locator('#sens option:checked').textContent(), '500 fT/mm');
  assert.ok(await ink(p) > 1000);
  const drawn = await ink(p);
  await p.selectOption('#noise', '0'); await p.waitForTimeout(300);
  assert.notEqual(await ink(p), drawn);
  await p.selectOption('#noise', '1');
  // The gradiometers join them without the bad one.
  await p.locator('#channels .shaft').nth(1).click();
  assert.equal(await ticked(), 17);
  await p.click('#analyse'); await settled(p);
  await p.selectOption('#sensors', 'grad'); await settled(p);
  assert.equal(await p.locator('#table tbody tr').count(), 11);
  await p.getByText('Average', { exact: true }).click(); await p.fill('#before', '0.1'); await p.fill('#after', '0.1'); await p.selectOption('#event', 'at 1'); await settled(p);
  assert.match(await inner(p, 'labsay'), /1: 5 epochs kept/);
  await p.locator('#maps img').waitFor();
  assert.match(await inner(p, 'maps'), /fT\/cm, the two gradiometers at each place joined/);
  await p.fill('#reject', '1'); await p.locator('#reject').blur(); await settled(p);
  assert.match(await inner(p, 'labsay'), /0 epochs kept, 5 dropped \(5 over the limit\)/);
  await p.getByText('ICA', { exact: true }).click(); await p.click('#find'); await p.locator('#table tbody tr').first().waitFor();
  assert.equal(await p.locator('#table tbody tr').count(), 11);
  assert.deepEqual(p.faults, []);
});

test('a CTF recording opens from its files, also when its folder is dropped', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href), files = await taken(ctf());
  await p.setInputFiles('#pick', files);
  await named(p, 'made');
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.querySelectorAll('#marks button').length === 6);
  assert.ok(await p.locator('#noisebox').isHidden());
  assert.equal(await inner(p, 'say'), '');
  // A folder can't be dropped by a script, so this stands in for what the browser hands over: at most some of its files at a time.
  await p.reload();
  await p.evaluate(list => {
    const all = list.map(({ name, data }) => { const f = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name); return { isFile: true, file: ok => ok(f) }; });
    const folder = { isDirectory: true, createReader: () => { let k = 0; return { readEntries: ok => ok(all.slice(k, k += 2)) }; } };
    const e = new Event('drop', { bubbles: true, cancelable: true }); e.dataTransfer = { files: [], items: [{ webkitGetAsEntry: () => folder }] };
    document.querySelector('eeg-viewer').dispatchEvent(e);
  }, files.map(f => ({ name: f.name, data: f.buffer.toString('base64') })));
  await named(p, 'made');
  assert.deepEqual(p.faults, []);
});

/** The command line in the page: choose one, start it and give back what it says. */
async function command(p, task, choices = {}) {
  if (!await p.locator('#lab').isVisible()) await p.click('#analyse');
  await p.getByText('More', { exact: true }).click(); await p.selectOption('#task', task);
  for (const [id, v] of Object.entries(choices)) if (/^(early|late)$/.test(id)) { await p.fill(`#${id}`, v); await p.locator(`#${id}`).blur(); } else await p.selectOption(`#${id}`, v);
  await p.waitForFunction(() => !/still being read/.test(document.querySelector('eeg-viewer').shadowRoot.getElementById('labsay').textContent));
  await p.click('#go'); await settled(p);
  return inner(p, 'labsay');
}
const drawn = p => p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.querySelector('#result img')?.naturalWidth > 100);

test('more analyses run in the page and can be saved', async () => {
  const p = await analyse('More');
  assert.match(await inner(p, 'labsay'), /background/);
  assert.match(await command(p, 'decode', { around: 'at a', against: 'at b', early: '0.2', late: '0.8' }), /single trials tell a from b|Single trials tell a from b/);
  await drawn(p);
  const [table] = await Promise.all([p.waitForEvent('download'), p.click('[data-save=csv]')]);
  assert.equal(table.suggestedFilename(), 'decode.csv');
  assert.match(await readFile(await table.path(), 'utf8'), /^seconds,right,p\n/);
  const [picture] = await Promise.all([p.waitForEvent('download'), p.click('#savepicture')]);
  assert.match(await readFile(await picture.path(), 'utf8'), /^<svg .*<\/svg>\n$/s);
  // Another choice takes the old result away.
  await p.selectOption('#rhythm', '8:30');
  assert.equal(await p.locator('#result img').count(), 0);
  assert.ok(await p.locator('#savepicture').isHidden());
  await command(p, 'rhythms', { span: 'page' }); await drawn(p);
  await command(p, 'timefreq', { around: 'at a' }); await drawn(p);
  await command(p, 'connect', { around: '', span: 'all' }); await drawn(p);
  assert.match(await command(p, 'microstates'), /4 states explain/); await drawn(p);
  await command(p, 'repair');
  assert.equal(await p.locator('#table tbody tr').count(), HEADS.length);
  assert.match(await command(p, 'sleep'), /\w/);
  await p.setViewportSize({ width: 360, height: 640 });
  await command(p, 'rhythms'); await drawn(p);
  assert.ok(await p.evaluate(() => { const b = document.querySelector('eeg-viewer').shadowRoot.getElementById('lab'); return b.scrollWidth <= b.clientWidth; }));
  assert.deepEqual(p.faults, []);
});

test('more analyses work without workers, as an element, and on recordings of several files', async () => {
  const one = async (address, files) => {
    const p = await page(address);
    await p.locator('#pick').waitFor({ state: 'attached' }); await p.setInputFiles('#pick', files);
    await p.locator('#analyse').waitFor(); await p.waitForTimeout(200);
    return p;
  };
  const mine = { name: 'made.edf', mimeType: '', buffer: made() }, disk = new URL('eeg-viewer.html', dist).href, at = name => fileURLToPath(new URL(`../../tests/eeglab/${name}`, import.meta.url));
  for (const [address, files] of [[`${base}/strict`, mine], [`${base}/element`, mine], [disk, [at('beside.fdt'), at('beside.set')]], [disk, await taken(night())], [disk, (await taken([fif()]))], [disk, await taken(ctf())], ...WARD.map(([files]) => [disk, files])]) {
    const p = await one(address, files), said = await command(p, 'timefreq');
    assert.doesNotMatch(said, /could not read|unexpectedly|isn't beside|too much/, JSON.stringify(files).slice(0, 60));
    if (!/too short|longer|no stretch/i.test(said)) await drawn(p).catch(() => assert.fail(said));
    assert.deepEqual(p.faults, []);
    await p.close();
  }
});

test('a table of events goes with its recording', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href), file = (name, buffer) => ({ name, mimeType: '', buffer });
  const rows = Array.from({ length: 12 }, (_, i) => `${3 + i * 4}\t0\tgo`).join('\n'), table = Buffer.from(`onset\tduration\ttrial_type\n${rows}\n`);
  await p.setInputFiles('#pick', [file('sub-1_events.tsv', table), file('sub-1_eeg.edf', made())]);
  await p.locator('#marks button').nth(11).waitFor();
  assert.equal(await p.locator('#marks button').count(), 12);
  assert.equal(await inner(p, 'name'), 'sub-1_eeg.edf');
  assert.ok(await p.locator('#say').isHidden());
  assert.match(await command(p, 'timefreq', { around: 'at go' }), /The events are from sub-1_events\.tsv/); await drawn(p);
  await p.keyboard.press('Escape');
  await p.setInputFiles('#pick', [file('sub-2_events.tsv', table), file('sub-1_eeg.edf', made())]);
  await p.waitForFunction(() => /belongs to another recording/.test(document.querySelector('eeg-viewer').shadowRoot.getElementById('say').textContent));
  assert.deepEqual(p.faults, []);
});

test('what is bad is marked by eye, saved, and left out', async () => {
  const p = await page(new URL('eeg-viewer.html', dist).href), file = (name, buffer) => ({ name, mimeType: '', buffer });
  const rows = Array.from({ length: 12 }, (_, i) => `${3 + i * 4}\t0\tgo`).join('\n'), table = file('sub-1_events.tsv', Buffer.from(`onset\tduration\ttrial_type\n${rows}\n`)), eeg = file('sub-1_eeg.edf', made());
  await p.setInputFiles('#pick', [table, eeg]);
  await p.locator('#marks button').nth(11).waitFor();
  const box = await p.locator('#traces').boundingBox(), at = s => box.x + 118 + (box.width - 118) * s / 10, pull = async (a, b) => { await p.mouse.move(at(a), box.y + 80); await p.mouse.down(); await p.mouse.move(at((a + b) / 2), box.y + 90); await p.mouse.move(at(b), box.y + 90); await p.mouse.up(); };
  // Without the button a pull marks nothing, and neither does a click with it.
  await pull(2.8, 3.5);
  assert.equal(await p.locator('.mark').count(), 0);
  await p.click('#mark'); await pull(5, 5);
  assert.equal(await p.locator('.mark').count(), 0);
  await pull(3.5, 2.8);
  await p.click('#mark');
  await p.keyboard.down('Shift'); await pull(6.9, 7.4); await p.keyboard.up('Shift');
  assert.equal(await p.locator('.mark').count(), 2);
  await p.click('#analyse'); await p.click('.views :text("Average")');
  await p.selectOption('#event', 'at go');
  await p.waitForFunction(() => /go: 10 epochs kept, 2 dropped \(2 marked as bad\)/.test(document.querySelector('eeg-viewer').shadowRoot.getElementById('labsay').textContent));
  await p.keyboard.press('Escape');
  await p.locator('.mark button').nth(3).click();
  assert.equal(await p.locator('.mark').count(), 1);
  // The command line in the page hears of the marks as they are now.
  assert.match(await command(p, 'timefreq', { around: 'at go' }), /1 stretch is marked as bad in sub-1_eeg_bad\.tsv/); await drawn(p);
  await p.keyboard.press('Escape');
  const [down] = await Promise.all([p.waitForEvent('download'), p.click('#savemarks')]), saved = await readFile(await down.path());
  assert.equal(down.suggestedFilename(), 'sub-1_eeg_bad.tsv');
  const [, line] = saved.toString().split('\n'), [from, lasts, text] = line.split('\t');
  assert.ok(Math.abs(from - 2.8) < 0.03 && Math.abs(lasts - 0.7) < 0.05 && text === 'bad', line);
  assert.ok(await p.locator('#savemarks').isHidden());
  // Opened together with the recording the marks are there again, and can be taken away.
  await p.setInputFiles('#pick', [eeg, file('sub-1_eeg_bad.tsv', saved), table]);
  await p.waitForFunction(() => document.querySelector('eeg-viewer').shadowRoot.querySelectorAll('#marks button').length === 14);
  assert.equal(await inner(p, 'name'), 'sub-1_eeg.edf');
  await p.locator('.mark button').nth(1).click();
  assert.equal(await p.locator('.mark').count(), 0);
  assert.equal(await p.locator('#marks button').count(), 12);
  assert.ok(await p.locator('#savemarks').isVisible());
  // Another recording would take them away, so somebody is asked first.
  let question = '';
  p.once('dialog', d => { question = d.message(); d.dismiss(); });
  await p.setInputFiles('#pick', [file('other.edf', recording)]);
  await p.waitForTimeout(300);
  assert.match(question, /aren't saved/);
  assert.equal(await inner(p, 'name'), 'sub-1_eeg.edf');
  assert.deepEqual(p.faults, []);
});
