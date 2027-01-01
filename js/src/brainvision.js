import { EegError } from './engine.js';
import { bytesOf, MOST_HEADER } from './index.js';
import { gatherFif, gatherCtf } from './meg.js';
import { gatherSet } from './eeglab.js';
import { gatherShelf, isNet } from './shelf.js';

const MOST_MARKERS = 1 << 26;
const asBlob = s => s instanceof Blob ? s : new Blob([s]);
const lost = message => new EegError('missing-file', message);

/** The recording among the files, and the table with its events if that was given too. */
async function gather(engine, source) {
  const all = [source].flat(), marks = all.filter(isMarks), signals = all.filter(s => !isMarks(s));
  if (!marks.length || !signals.length) return gatherTable(engine, source);
  // Of a recording that is a folder, such as an EGI one, nobody knows the name here.
  const own = marks.find(m => signals.some(s => marksOf(s.name).toLowerCase() === m.name.toLowerCase())) ?? (signals.some(s => s.name === 'signal1.bin') ? marks[0] : undefined);
  return { ...await gatherTable(engine, signals), marks: { name: (own ?? marks[0]).name, blob: own } };
}
/** What somebody marked as bad in the viewer stands in a table that is named after the recording. */
const isMarks = s => /_bad\.tsv$/i.test(s.name ?? '');
const marksOf = (name = 'recording') => `${name.replace(/(?<=.)\.[^.]*$/, '')}_bad.tsv`;

async function gatherTable(engine, source) {
  const tables = [source].flat().filter(s => /_events\.tsv$/i.test(s.name ?? '')), rest = [source].flat().filter(s => !tables.includes(s));
  if (!tables.length || !rest.length) return gatherSignals(engine, source);
  const wanted = new Set(rest.map(s => engine.text('eeg_events_name', new TextEncoder().encode(s.name ?? '')).toLowerCase()));
  const table = tables.find(t => wanted.has(t.name.toLowerCase()));
  return { ...await gatherSignals(engine, rest), table: { name: (table ?? tables[0]).name, blob: table } };
}

/**
 * Sort out what the caller gave: one file, or the header, markers and data of a BrainVision recording in any order.
 * Files are found by the names in the header; bytes without a name by what they are.
 */
async function gatherSignals(engine, source) {
  const all = await Promise.all([source].flat().map(async s => { const blob = asBlob(s); return { blob, name: s.name ?? '', part: engine.call('eeg_part', await bytesOf(blob, 0, 200)) }; }));
  if (isNet(all) || all.some(f => f.part === 6)) return gatherShelf(engine, all);
  if (all.some(f => f.part === 5)) return gatherSet(engine, all);
  if (all.some(f => f.part === 4)) return gatherCtf(engine, all);
  if (all.some(f => f.part === 3)) return gatherFif(engine, all);
  const head = all.find(f => f.part === 1);
  if (!head) {
    const one = all.find(f => f.part === 0 && !/\.eeg$/i.test(f.name));
    if (one && /\.fdt$/i.test(one.name)) throw lost('These are the samples of an EEGLAB recording. Open them together with its .set file.');
    if (one && /meg4$/i.test(one.name)) throw lost('These are the samples of a CTF recording. Open all files of its folder together, or drop the folder here.');
    if (one) return { blob: one.blob, start: await bytesOf(one.blob, 0, MOST_HEADER) };
    if (!all.length) throw lost('There is no file to open.');
    throw lost(all.some(f => f.part === 2) ? 'These are the markers of a BrainVision recording. Open them together with its header (.vhdr) and its data (.eeg).' : 'If this is from a BrainVision recording, open it together with its header (.vhdr).');
  }
  const start = await bytesOf(head.blob, 0, MOST_HEADER), stem = new TextEncoder().encode(head.name.replace(/\.[^.]*$/, ''));
  const names = JSON.parse(engine.text('eeg_files', start, stem)), rest = all.filter(f => f !== head), same = name => f => f.name.toLowerCase() === name.toLowerCase();
  const bare = part => { const some = rest.filter(f => !f.name && f.part === part); return some.length === 1 ? some[0] : undefined; };
  const data = names.data && rest.find(same(names.data)) || bare(0), marks = names.markers && rest.find(same(names.markers)) || bare(2);
  if (!data) throw lost(names.data ? `This header belongs to ${names.data}; open both together.` : 'This header doesn\'t name the file with the samples.');
  if (marks?.blob.size > MOST_MARKERS) throw new EegError('bad-header', 'The marker file is too long.');
  const facts = marks ? JSON.parse(engine.text('eeg_markers', start, data.blob.size, await bytesOf(marks.blob, 0, MOST_MARKERS))) : { notes: [], segments: [] };
  return { blob: data.blob, start, facts: { ...facts, missing: marks || !names.markers ? undefined : names.markers } };
}

/** Records of data that hold one channel after the other: the same stretch of each, put together. */
const across = (blob, { records, size, channels }, first, count) => { const w = size / channels.length; return new Blob(channels.map((_, c) => blob.slice((c * records + first) * w, (c * records + first + count) * w))); };
export { gather, across };
