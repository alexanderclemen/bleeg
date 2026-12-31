import { EegError } from './engine.js';
import { bytesOf } from './index.js';

// EEGLAB recordings: a MATLAB file (.set) that holds the samples, or names the file (.fdt) with them.

/** Read what the engine asks for until it knows where the samples are. */
async function gatherSet(engine, all) {
  const sets = all.filter(f => f.part === 5), { blob, name } = sets[0], parts = [], places = [], open = new Map();
  if (sets.length > 1) throw new EegError('missing-file', 'These files belong to several EEGLAB recordings. Open one at a time.');
  const cut = () => new EegError('cut-short', 'The file ends inside its own header.');
  // Each packed part is unpacked once and stays, because the samples may be in it.
  const unpacked = async (at, size) => {
    if (!open.has(at)) { if (at + size > blob.size) throw cut(); open.set(at, new Blob([await unzip(engine, await bytesOf(blob, at, at + size))])); }
    return open.get(at);
  };
  let facts;
  for (;;) {
    const known = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => { known.set(p, at); return at + p.length; }, 0);
    facts = JSON.parse(engine.text('eeg_set', blob.size, Float64Array.from(places), known));
    const w = facts.want;
    if (!w) break;
    const got = await bytesOf(w.pack ? await unpacked(w.pack, w.packed) : blob, w.at, w.at + w.long);
    if (got.length < w.least) throw cut();
    parts.push(got); places.push(w.pack, w.at, got.length);
  }
  const start = new TextEncoder().encode(facts.head), more = { markers: facts.notes, files: [name ?? ''] };
  if (facts.samples === 'here') return { blob, start, facts: more };
  if (facts.samples === 'packed') return { blob: await unpacked(facts.pack, facts.packed), start, facts: more };
  if (facts.samples === 'pieces') return { blob: await together(engine, blob, facts.array), start, facts: more };
  const own = name.replace(/\.set$/i, '.fdt'), named = n => all.find(f => n && f.name.toLowerCase() === n.toLowerCase());
  // Renaming both files leaves the old name inside.
  const data = named(facts.file) ?? named(own) ?? (all.length === 2 ? all.find(f => f.part !== 5 && /\.(fdt|dat)$/i.test(f.name)) : undefined);
  if (!data) throw new EegError('missing-file', `The samples of this recording are in ${facts.file || own}; open both files together.`);
  return { blob: data.blob, start, facts: { ...more, files: [name, data.name] } };
}

const unzip = (engine, d) => engine.sized(Uint8Array, 8 * d.length, 'eeg_unpack', d);

/** The samples of a MATLAB 7.3 file, which stand in pieces that are packed one by one. */
async function together(engine, blob, { width, shape, each, zipped, sorted, pieces }) {
  const total = shape.reduce((a, b) => a * b, 1), n = each.reduce((a, b) => a * b, 1);
  let out;
  try { out = new Uint8Array(total * width); } catch (e) { throw new EegError('no-memory', 'This recording is packed and too large to unpack in a browser. The command line can read it.', e); }
  for (const p of pieces) {
    const d = await bytesOf(blob, p.at, p.at + p.size), x = engine.sized(Uint8Array, n * width, 'eeg_set_piece', d, p.packed && zipped ? 1 : 0, p.packed && sorted ? 1 : 0, n, width);
    if (p.from[0] >= shape[0]) continue;
    const run = Math.min(each[0], shape[0] - p.from[0]) * width;
    for (let r = 0; r < n / each[0]; r++) {
      let to = p.from[0], step = shape[0], left = r, inside = true;
      for (let i = 1; i < shape.length; i++) { const c = p.from[i] + left % each[i]; left = Math.floor(left / each[i]); inside &&= c < shape[i]; to += c * step; step *= shape[i]; }
      if (inside) out.set(x.subarray(r * each[0] * width, r * each[0] * width + run), to * width);
    }
  }
  return new Blob([out]);
}

export { gatherSet };
