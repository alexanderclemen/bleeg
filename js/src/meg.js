import { EegError } from './engine.js';
import { bytesOf } from './index.js';

// MEG recordings: finding the samples in FIF files and CTF folders, which stand in many places, and what the trigger channel says.

/** The longest contents of a tag that are read; the engine relies on the same number. */
const MOST_KEPT = 1 << 20, MOST_RES4 = 1 << 27;
const missing = message => new EegError('missing-file', message);
const join = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

/** The tags of one FIF file without the samples, each with the place of its contents; see core/src/fif.blood. */
async function chain(blob, before, out) {
  let at = 0, held = new Uint8Array(0), from = 0, long = 1 << 16;
  while (at + 16 <= blob.size) {
    if (at < from || at + 16 > from + held.length) { held = await bytesOf(blob, at, at + long); from = at; }
    const i = at - from, view = new DataView(held.buffer, held.byteOffset + i, 16);
    const kind = view.getUint32(0), size = view.getUint32(8), next = view.getUint32(12), body = at + 16, keep = kind !== 300 && size <= MOST_KEPT;
    // A copy that broke off.
    if (keep && body + size > blob.size) break;
    const place = new Uint8Array(8); new DataView(place.buffer).setBigUint64(0, BigInt(before + body));
    out.push(held.slice(i, i + 16), place);
    if (keep) out.push(i + 16 + size <= held.length ? held.slice(i + 16, i + 16 + size) : await bytesOf(blob, body, body + size));
    // After samples come more of them, and only their tag is of interest.
    long = kind === 300 ? 16 : 1 << 16;
    if (next === 0) at = body + size; else if (next > at && next < 2 ** 31) at = next; else break;
  }
}

/** One FIF recording from the files that were given: the first of them, and those in which it goes on. */
async function gatherFif(engine, all) {
  const files = all.filter(f => f.part === 3), read = [];
  for (const f of files) { const own = []; await chain(f.blob, 0, own); read.push(engine.text('eeg_fif_next', join([new TextEncoder().encode('BLEEGFIF'), ...own]))); }
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  // The first file is the one in which no other goes on.
  let now = files.findIndex(f => !read.some(next => next && same(next, f.name)));
  if (now < 0) now = 0;
  const parts = [new TextEncoder().encode('BLEEGFIF')], used = [], blobs = [];
  let size = 0, gone;
  while (now >= 0 && !used.includes(now)) {
    used.push(now); blobs.push(files[now].blob);
    await chain(files[now].blob, size, parts); size += files[now].blob.size;
    const next = read[now];
    if (!next) break;
    now = files.findIndex(f => same(f.name, next));
    if (now < 0) gone = next === '?' ? 'another file' : next;
  }
  return { blob: new Blob(blobs), start: join(parts), facts: { continues: gone, files: used.map(k => files[k].name) } };
}

/** One CTF recording from the files of its folder. */
async function gatherCtf(engine, all) {
  const heads = all.filter(f => f.part === 4), head = heads[0], stem = head.name.replace(/\.res4$/i, '');
  if (heads.length > 1) throw missing('These files belong to several CTF recordings. Open one at a time.');
  const named = n => all.find(f => f.name.toLowerCase() === n.toLowerCase())?.blob, data = [];
  for (let k = 0; ; k++) { const b = named(`${stem}.${k ? `${k}_` : ''}meg4`); if (!b) break; data.push(b); }
  if (!data.length) throw missing(`This header belongs to ${stem}.meg4. Open all files of the folder together, or drop the folder here.`);
  if (head.blob.size > MOST_RES4) throw new EegError('bad-header', 'The header is too long.');
  const bad = named('BadChannels'), marks = named('MarkerFile.mrk'), blob = new Blob(data);
  let start = engine.sized(Uint8Array, 1 << 20, 'eeg_ctf_head', await bytesOf(head.blob), Float64Array.from(data, b => b.size), bad ? await bytesOf(bad, 0, MOST_KEPT) : new Uint8Array(0)).slice();
  const facts = JSON.parse(engine.text('eeg_open', start, blob.size));
  if (facts.clock !== null) {
    const clock = await bytesOf(rowOf(blob, facts, facts.clock));
    start = engine.sized(Uint8Array, start.length + (1 << 16), 'eeg_ctf_clock', start, blob.size, clock).slice();
  }
  const markers = marks ? JSON.parse(engine.text('eeg_ctf_markers', start, blob.size, await bytesOf(marks, 0, 1 << 26))) : [];
  return { blob, start, facts: { markers } };
}

/** Where records stand in a file that keeps them in blocks, as pairs of the first byte and how many: records, or with one channel after the other samples of each of `channels`. */
function partsOf({ blocks, stretch, records, across, size, channels }, first, count, chosen = across ? channels.map((_, c) => c) : [0]) {
  const out = [], wide = size / channels.length, end = first + count, n = blocks.length / 2;
  let a = 0, b = n;
  while (b - a > 1) { const m = (a + b) >> 1; blocks[2 * m] <= first ? a = m : b = m; }
  for (const c of chosen) for (let k = a; k < n && blocks[2 * k] < end; k++) {
    const from = Math.max(blocks[2 * k], first), to = Math.min(blocks[2 * k + 2] ?? records, end);
    if (to > from) out.push([across ? blocks[2 * k + 1] + (c * (stretch || (blocks[2 * k + 2] ?? records) - blocks[2 * k]) + from - blocks[2 * k]) * wide : blocks[2 * k + 1] + (from - blocks[2 * k]) * size, to - from]);
  }
  return out;
}
/** All of one channel, where a file keeps one after the other. */
const rowOf = (blob, facts, c) => { const wide = facts.size / facts.channels.length; return new Blob(partsOf(facts, 0, facts.records, [c]).map(([at, n]) => blob.slice(at, at + n * wide))); };
/** Those records as one piece. */
async function fromBlocks(blob, facts, first, count) {
  const { across, size, channels, blocks } = facts, n = channels.length, wide = size / n;
  if (!across) return bytesOf(new Blob(partsOf(facts, first, count).map(([at, m]) => blob.slice(at, at + m * size))));
  const out = new Uint8Array(count * size), all = partsOf(facts, first, count), each = all.length / n;
  await Promise.all(all.slice(0, each).map(async ([at, m], k) => {
    const row = n > 1 ? all[each + k][0] - at : 0, long = m * wide, before = all.slice(0, k).reduce((sum, p) => sum + p[1], 0) * wide, put = (c, x) => out.set(x, c * count * wide + before);
    // A browser takes about as long for a small piece of a file as for a large one, so one piece with some samples too many is faster.
    if (long * 8 >= row) { const got = await bytesOf(blob, at, at + (n - 1) * row + long); for (let c = 0; c < n; c++) put(c, got.subarray(c * row, c * row + long)); }
    else await Promise.all(channels.map(async (_, c) => put(c, await bytesOf(blob, at + c * row, at + c * row + long))));
  }));
  return out;
}

export { gatherFif, gatherCtf, fromBlocks, rowOf };
