import { EegError } from './engine.js';

// A copy of a recording of any format as BrainVision: header, samples and markers.

/** Names without what recorders put around them, unless two would be the same. */
const namesOf = lines => { const names = lines.map(l => l.name ?? l.label); return new Set(names).size < names.length ? lines.map(l => l.label) : names; };

async function keep(engine, head, size, recording, lines, { name = 'recording', from = 0, to = recording.seconds, dated = true, notes, ...filters }) {
  if (!lines.length) throw new EegError('no-signals', 'There are no signals to save.');
  if (lines.some(l => l.kind === 'mag' || l.kind === 'grad')) throw new EegError('no-signals', 'MEG can\'t be written. Choose the electrodes.');
  const { rate } = lines[0], end = Math.min(to, recording.seconds);
  if (lines.some(l => l.rate !== rate)) throw new EegError('mixed-rates', 'These channels have different sample rates, and a BrainVision recording has one. Choose some of one rate.');
  if (!(from >= 0 && end > from)) throw new EegError('bad-window', 'The end has to come after the start, and the start can\'t be before 0.');
  const names = namesOf(lines), first = Math.ceil(from * rate - 1e-6), last = Math.ceil(end * rate - 1e-6), step = Math.max(1, Math.floor(60 * rate)), parts = [];
  let facts = null;
  for (let a = first; a < last; a += step) {
    const b = Math.min(a + step, last), got = await recording.samples({ ...filters, channels: lines, from: a / rate, to: b / rate }), n = got.length, x = new DataView(new ArrayBuffer(4 * n * (b - a)));
    if (got.some(l => l.values.length !== b - a)) throw new EegError('bad-window', 'That part of the recording could not be read.');
    got.forEach(({ values }, k) => { for (let i = 0; i < values.length; i++) x.setFloat32(4 * (i * n + k), values[i], true); });
    facts ??= got.map(({ unit }, i) => ({ name: names[i], unit }));
    // A Blob, because the browser can keep it outside of memory.
    parts.push(new Blob([x.buffer]));
  }
  const json = v => new TextEncoder().encode(JSON.stringify(v)), stem = name.replace(/\.vhdr$/i, '').replace(/[/\\\r\n]/g, ' ');
  const all = json((notes ?? await recording.notes()).map(({ at, lasts = 0, text }) => ({ at, lasts, text }))), text = what => engine.text('eeg_kept', head, size, what, new TextEncoder().encode(stem), json(facts), rate, first, last, all, ...[recording.date, recording.time].map(s => new TextEncoder().encode(dated ? s : '')));
  return [new File([text(0)], `${stem}.vhdr`), new File(parts, `${stem}.eeg`), new File([text(1)], `${stem}.vmrk`)];
}

export { keep };
