import { EegError, lookOf, unitOf } from './engine.js';

// Epochs: the same stretch of time around every event, and their average. Loads what lies around the events, not the whole recording.
const WHY = [null, 'outside', 'pause', 'too-large', 'marked-bad'];

/** Cut epochs and hand them to `take(epochs, count, lines × samples)`, one load at a time. `lines` is what the recording made of `channels`. */
async function eachEpoch(engine, recording, lines, { events, before = 0.2, after = 0.8, baseline, reject = 0, notes, skipBad = true, reference, bad, projections, low = 0, high = 0, notch = 0, power, without }, take) {
  if (!lines.length) throw new EegError('no-signals', 'There are no signals to cut epochs from.');
  const { rate } = lines[0], texts = [events ?? []].flat();
  if (lines.some(l => l.rate !== rate)) throw new EegError('mixed-rates', 'These channels have different sample rates. Choose some of one rate.');
  if (!texts.length) throw new EegError('not-found', 'Say with `events` which annotations to cut epochs around.');
  // One number is for voltages; each kind of MEG sensor needs its own.
  const { eeg = 0, mag = 0, grad = 0, ...other } = typeof reject === 'object' ? reject : { eeg: reject }, limitOf = l => l.kind === 'other' ? 0 : l.kind === 'mag' ? mag : l.kind === 'grad' ? grad : eeg;
  if (Object.keys(other).length) throw new EegError('bad-epoch', '`reject` knows eeg (every voltage), mag and grad.');
  if (![eeg, mag, grad].every(v => v >= 0)) throw new EegError('bad-epoch', 'The largest peak to peak has to be 0 or more.');
  if ((eeg || mag || grad) && power) throw new EegError('bad-epoch', '`reject` looks at voltages, so it can\'t be used with `power`.');
  if ([[eeg, l => !['mag', 'grad', 'other'].includes(l.kind)], [mag, l => l.kind === 'mag'], [grad, l => l.kind === 'grad']].some(([v, is]) => v && !lines.some(is))) throw new EegError('bad-epoch', '`reject` has a limit for a kind of channel that isn\'t among the chosen ones. For MEG give { mag: 4000, grad: 3000 }.');
  const all = notes ?? await recording.notes();
  for (const t of texts) if (!all.some(n => n.text === t)) throw new EegError('not-found', `No annotation says ${t}.`);
  const found = all.filter(n => texts.includes(n.text)).sort((a, b) => a.at - b.at).map(({ at, text }) => ({ at, text }));

  // Without a time before the event there is nothing to take as the baseline by default.
  const base = baseline === undefined ? (before > 0 ? [-before, 0] : null) : baseline;
  const how = new Float64Array([rate, before, after, base ? 1 : 0, base?.[0] ?? 0, base?.[1] ?? 0]);
  const runs = new Float64Array(recording.runs(rate).flat());
  const plan = engine.sized(Float64Array, 1 << 12, 'eeg_epochs_plan', Float64Array.from(found, n => n.at), how, runs, lines.length, lookOf({ low, high, notch, power }), await recording.bad(all, skipBad, texts));
  const [first, size, loads] = plan, samples = found.map((_, i) => plan[3 + 2 * i]), why = found.map((_, i) => plan[4 + 2 * i]);
  const limits = Float64Array.from(lines, limitOf);
  const left = [...found.keys()].filter(i => !why[i]), each = lines.length * size;
  for (let k = 0, done = 0; k < loads; k++) {
    const [from, to, count] = plan.subarray(3 + 2 * found.length + 3 * k), mine = left.slice(done, done += count);
    const got = await recording.samples({ channels: lines, reference, bad, projections, low, high, notch, power, without, from: from / rate, to: to / rate });
    const x = new Float64Array(lines.length * (to - from)), dropped = new Float64Array(count), out = new Float64Array(count * each);
    got.forEach((l, i) => x.set(l.values, i * (to - from)));
    const n = engine.call('eeg_epochs', x, from, Float64Array.from(mine, i => samples[i]), how, runs, limits, { out: dropped }, { out });
    mine.forEach((i, j) => { why[i] = dropped[j]; });
    if (n) take(out.subarray(0, n * each), n, each);
  }
  return {
    found, why, lines: lines.map(l => ({ label: l.label, unit: unitOf(l, power) })), rate, times: Float64Array.from({ length: size }, (_, i) => (first + i) / rate),
    kept: found.filter((_, i) => !why[i]), dropped: found.flatMap((n, i) => why[i] ? [{ ...n, why: WHY[why[i]] }] : []),
  };
}

async function cutEpochs(engine, recording, lines, how) {
  const parts = [];
  let length = 0;
  const { lines: names, rate, times, kept, dropped } = await eachEpoch(engine, recording, lines, how, part => { parts.push(part); length += part.length; });
  const data = new Float64Array(length);
  for (let i = 0, at = 0; i < parts.length; at += parts[i++].length) data.set(parts[i], at);
  return { lines: names, rate, times, count: kept.length, data, kept, dropped };
}

async function averageEpochs(engine, recording, lines, how) {
  let mean = null, error = null, count = 0;
  const { lines: names, rate, times, dropped } = await eachEpoch(engine, recording, lines, how, (part, _, each) => {
    mean ??= new Float64Array(each); error ??= new Float64Array(each);
    count = engine.call('eeg_epochs_mean', part, count, 0, { out: mean }, { out: error });
  });
  const none = () => new Float64Array(names.length * times.length).fill(NaN);
  if (count) engine.call('eeg_epochs_mean', new Float64Array(0), count, 1, { out: mean }, { out: error });
  return { lines: names, rate, times, count, dropped, mean: mean ?? none(), error: error ?? none() };
}

const field = s => /[",\r\n]/.test(s = /^\s*[=+\-@]/.test(s) ? `'${s}` : s) ? `"${s.replaceAll('"', '""')}"` : s;

/** One row per event with the mean of every line over each window of seconds. An event without an epoch keeps its row, so that the rows fit a list of trials from elsewhere. */
async function windowsOfTrials(engine, recording, lines, { windows, ...how }) {
  const spans = [windows ?? []].flat(), pairs = typeof spans[0] === 'number' ? [spans] : spans;
  if (!pairs.length || pairs.some(w => w?.length !== 2)) throw new EegError('bad-epoch', 'Say with `windows` over which seconds from the event to average, such as [[0.3, 0.5]].');
  const each = lines.length * pairs.length, parts = [], edges = Float64Array.from(pairs.flat());
  const given = [how.before ?? 0.2, how.after ?? 0.8];
  const means = (data, count) => { const out = new Float64Array(count * each); engine.call('eeg_epochs_windows', data, new Float64Array([lines[0].rate, ...given, 0, 0, 0]), edges, { out }); return out; };
  const { found, why, lines: names, rate } = await eachEpoch(engine, recording, lines, how, (part, count) => parts.push(means(part, count)));
  // Windows that don't fit are an error even when no epoch was left.
  if (!parts.length) means(new Float64Array(0), 0);
  const kept = parts.flatMap(p => Array.from({ length: p.length / each }, (_, i) => p.slice(i * each, (i + 1) * each)));
  const trials = found.map(({ at, text }, i) => ({ trial: i + 1, text, at, dropped: WHY[why[i]], values: why[i] ? new Float64Array(each).fill(NaN) : kept.shift() }));
  const columns = names.flatMap(l => pairs.map(([a, b]) => pairs.length > 1 ? `${l.label}_${a}_${b}` : l.label));
  const toCSV = (name = '') => [['recording', 'trial', 'event', 'at', 'dropped', ...columns.map(field)].join(','), ...trials.map(t => [field(name), t.trial, field(t.text), t.at, t.dropped ?? '', ...Array.from(t.values, v => Number.isNaN(v) ? '' : v)].join(',')), ''].join('\n');
  return { lines: names, rate, windows: pairs, columns, trials, toCSV };
}

export { cutEpochs, averageEpochs, windowsOfTrials };
