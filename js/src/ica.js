import { boot, EegError } from './engine.js';

// Independent components: which samples take part, and what the engine makes of them.

/** Every `step`th run of `run` samples of these lines without the `gone` seconds, line after line. */
async function thinned(recording, { from, to, gone, ...window }, step, run) {
  // Two minutes at a time, or more where samples are so rare that this would be next to nothing.
  const parts = [], long = Math.max(120, 2000 / window.channels[0].rate);
  let size = 0, start = null;
  for (let a = from; a < to; a += long) {
    const got = (await recording.samples({ ...window, from: a, to: Math.min(a + long, to) })).map(({ start: at, rate, values }) => {
      const first = Math.round(at * rate) - (start ??= Math.round(at * rate));
      if (step === 1 && !gone.length) return values;
      const own = Math.round(at * rate), good = Uint8Array.from(values, (_, i) => Math.floor((first + i) / run) % step === 0 ? 1 : 0);
      for (let k = 0; k < gone.length; k += 2) good.fill(0, ...[gone[k], gone[k + 1]].map(t => Math.min(Math.max(Math.ceil(t * rate - 1e-6) - own, 0), good.length)));
      return values.filter((_, i) => good[i]);
    });
    parts.push(got); size += got[0].length;
  }
  const out = new Float64Array(window.channels.length * size);
  let at = 0;
  for (const got of parts) { got.forEach((v, k) => out.set(v, k * size + at)); at += got[0].length; }
  return out;
}

async function takeApart(recording, lines, { reference, bad, projections, from = 0, to = recording.seconds, components = 0, low = 1, high = 0, notch = 0, seed = 1, eog, ecg, notes, skipBad = true }) {
  const engine = await boot(), n = lines.length, { rate } = lines[0] ?? {}, window = { channels: lines, reference, bad, projections, from, to: Math.min(to, recording.seconds), gone: await recording.bad(notes, skipBad) };
  if (!n) throw new EegError('no-signals', 'There are no signals to take apart.');
  if (lines.some(l => l.plus)) throw new EegError('no-such-channel', 'An ICA takes single channels, not differences. What it leaves can be shown in any montage.');
  if (lines.some(l => l.rate !== rate) || [eog, ecg].some(list => list?.some(l => l.rate !== rate))) throw new EegError('mixed-rates', 'These channels have different sample rates. Choose some of one rate.');
  if (!(from >= 0 && window.to > from)) throw new EegError('bad-window', 'The end has to come after the start, and the start can\'t be before 0.');
  const step = engine.call('eeg_ica_step', (window.to - from) * rate, n);
  const got = new Float64Array(3 + n + 2 * n * n);
  engine.call('eeg_ica', await thinned(recording, { ...window, low, high, notch }, step, 1), n, components, seed, { out: got });
  const count = got[0], unmixing = got.slice(3 + n, 3 + n + count * n);

  // The filter took the electrodes' constant voltages away. They belong to no component and have to stay when one goes.
  const whole = await thinned(recording, window, step, 1), size = whole.length / n;
  const mean = Float64Array.from({ length: n }, (_, i) => whole.subarray(i * size, (i + 1) * size).reduce((a, b) => a + b, 0) / size);

  const compare = async (named, heart, look) => {
    let who = named, brain = named?.some(l => l.kind === 'scalp' || l.kind === 'contact' || l.kind === 'bipolar' || l.kind === 'mag' || l.kind === 'grad') ? 1 : 0;
    if (!who) {
      const there = [...lines, ...recording.signals.filter(c => c.kind === 'volts' && c.rate === rate && !lines.includes(c))];
      const [sees, ...places] = engine.sized(Uint32Array, 64, 'eeg_ica_find', new TextEncoder().encode(JSON.stringify(there.map(c => c.label))), heart);
      who = places.map(i => there[i]); brain = sees;
    }
    const scores = new Float64Array(count), found = [];
    if (!who.length) return { against: [], scores, found };
    const run = Math.max(Math.floor(rate), 1), x = await thinned(recording, { ...window, ...look }, step, run), long = x.length / n;
    const others = new Float64Array(who.length * long);
    // A channel that is one of the lines is taken with their reference, any other as it was recorded.
    for (const [i, c] of who.entries()) others.set(lines.includes(c) ? x.subarray(lines.indexOf(c) * long, (lines.indexOf(c) + 1) * long) : await thinned(recording, { ...window, ...look, channels: [c], reference: undefined, projections: false }, step, run), i * long);
    const out = new Float64Array(count * (who.length + 1));
    engine.call('eeg_ica_compare', x, others, rate, unmixing, n, heart, brain, { out });
    for (let k = 0; k < count; k++) {
      scores[k] = out.subarray(k * who.length, (k + 1) * who.length).reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a, 0);
      if (out[count * who.length + k]) found.push(k);
    }
    return { against: who.map(c => c.label), scores, found };
  };
  return {
    channels: lines.map(l => l.index), labels: lines.map(l => l.label), reference, bad, projections, components: count, mean, unmixing, mixing: got.slice(3 + n + count * n, 3 + n + 2 * count * n),
    rounds: got[1], settled: got[2] === 1, step, blinks: await compare(eog, 0, { low: 1, high: 10 }), heartbeats: await compare(ecg, 1, { low: 8, high: 16 }),
  };
}

export { takeApart };
