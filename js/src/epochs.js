import { EegError } from './engine.js';

// Epochs: the same stretch of time around every event, and their average. Loads what lies around the events, not the whole recording.
const WHY = [null, 'outside', 'pause', 'too-large'];

/** Cut epochs and hand them to `take(epochs, count, lines × samples)`, one load at a time. `lines` is what the recording made of `channels`. */
async function eachEpoch(engine, recording, lines, { events, before = 0.2, after = 0.8, baseline, reject = 0, notes, reference, low = 0, high = 0, notch = 0, without }, take) {
  if (!lines.length) throw new EegError('no-signals', 'There are no signals to cut epochs from.');
  const { rate } = lines[0], texts = [events ?? []].flat();
  if (lines.some(l => l.rate !== rate)) throw new EegError('mixed-rates', 'These channels have different sample rates. Choose some of one rate.');
  if (!texts.length) throw new EegError('not-found', 'Say with `events` which annotations to cut epochs around.');
  if (!(reject >= 0)) throw new EegError('bad-epoch', 'The largest peak to peak has to be 0 or more.');
  const all = notes ?? await recording.notes();
  for (const t of texts) if (!all.some(n => n.text === t)) throw new EegError('not-found', `No annotation says ${t}.`);
  const found = all.filter(n => texts.includes(n.text)).sort((a, b) => a.at - b.at).map(({ at, text }) => ({ at, text }));

  // Without a time before the event there is nothing to take as the baseline by default.
  const base = baseline === undefined ? (before > 0 ? [-before, 0] : null) : baseline;
  const how = new Float64Array([rate, before, after, base ? 1 : 0, base?.[0] ?? 0, base?.[1] ?? 0]);
  const runs = new Float64Array(recording.runs(rate).flat());
  const plan = engine.sized(Float64Array, 1 << 12, 'eeg_epochs_plan', Float64Array.from(found, n => n.at), how, runs, lines.length, new Float64Array([low, high, notch, 0]));
  const [first, size, loads] = plan, samples = found.map((_, i) => plan[3 + 2 * i]), why = found.map((_, i) => plan[4 + 2 * i]);
  // The limit is in microvolts, so it can't say anything about other units.
  const limits = Float64Array.from(lines, l => l.unit === 'µV' ? reject : 0);
  const left = [...found.keys()].filter(i => !why[i]), each = lines.length * size;
  for (let k = 0, done = 0; k < loads; k++) {
    const [from, to, count] = plan.subarray(3 + 2 * found.length + 3 * k), mine = left.slice(done, done += count);
    const got = await recording.samples({ channels: lines, reference, low, high, notch, without, from: from / rate, to: to / rate });
    const x = new Float64Array(lines.length * (to - from)), dropped = new Float64Array(count), out = new Float64Array(count * each);
    got.forEach((l, i) => x.set(l.values, i * (to - from)));
    const n = engine.call('eeg_epochs', x, from, Float64Array.from(mine, i => samples[i]), how, runs, limits, { out: dropped }, { out });
    mine.forEach((i, j) => { why[i] = dropped[j]; });
    if (n) take(out.subarray(0, n * each), n, each);
  }
  return {
    lines: lines.map(({ label, unit }) => ({ label, unit })), rate, times: Float64Array.from({ length: size }, (_, i) => (first + i) / rate),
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

export { cutEpochs, averageEpochs };
