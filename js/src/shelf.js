import { EegError } from './engine.js';
import { bytesOf } from './index.js';

// Recordings by Nihon Kohden, Persyst and EGI: the engine says which parts of which files it wants to see.

/** The files of a folder by EGI (.mff). */
const isNet = files => ['signal1.bin', 'info.xml'].every(n => files.some(f => f.name === n));

/** Read what the engine asks for until it knows where the samples are. */
async function gatherShelf(engine, all) {
  // Files beside the samples of Nihon Kohden begin like those.
  const net = isNet(all), six = all.filter(f => f.part === 6), known = six.filter(f => !/\.(log|pnt|21e|11d|cmt|cn2)$/i.test(f.name)), mains = known.length ? known : six, main = net ? '' : mains[0].name || 'recording', parts = [], sizes = [];
  if (!net && mains.length > 1) throw new EegError('missing-file', 'These files belong to several recordings. Open one at a time.');
  const named = n => !net && n === main ? mains[0] : all.find(f => f.name === n) ?? all.find(f => f.name.toLowerCase() === n.toLowerCase());
  const names = new TextEncoder().encode(JSON.stringify([main, ...net ? all.map(f => f.name) : []]));
  for (;;) {
    const facts = JSON.parse(engine.text('eeg_shelf', names, Float64Array.from(sizes), await bytesOf(new Blob(parts)))), w = facts.want;
    if (!w) return { blob: named(facts.data).blob, start: new TextEncoder().encode(facts.head), facts: { files: net ? ['EGI recording'] : facts.files } };
    const blob = named(w.file)?.blob;
    if (!blob) { sizes.push(-1, 0); if (/\.dat$/i.test(w.file) && all.length === 1) throw new EegError('missing-file', `This header belongs to ${w.file}; open both together.`); continue; }
    const got = new Blob(Array.from({ length: w.times }, (_, i) => blob.slice(w.at + i * w.step, w.at + i * w.step + w.long)));
    parts.push(got); sizes.push(blob.size, got.size);
  }
}

export { gatherShelf, isNet };
