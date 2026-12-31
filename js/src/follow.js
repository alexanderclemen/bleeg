import { boot, EegError, lookOf } from './engine.js';

// How the brain follows something that goes on, such as the loudness of speech (temporal response functions).

const bad = why => new EegError('bad-shape', why);
/** Lines of samples behind each other. */
function rows(x) {
  const list = typeof x[0] === 'number' ? [x] : x, n = list[0]?.length, out = new Float64Array((n || 0) * list.length);
  if (!n || list.some(l => l.length !== n)) throw bad('This needs one or more lines with the same number of samples.');
  list.forEach((l, i) => out.set(l, i * n));
  return [out, list.length, n];
}

/**
 * How `lines` follow `signals`, each a list of samples or several of these, by a ridge regression on the signals at every delay from
 * `before` seconds ahead of them to `after` seconds behind. Each tenth of the time is predicted from the others.
 */
export async function follow(signals, lines, { rate, before = 0.1, after = 0.5, spans, ridge = 0, permutations = 200, seed = 1 }) {
  const engine = await boot(), [x, many, n] = rows(signals), [y, count, same] = rows(lines);
  if (n !== same) throw bad(`Signals and lines need the same samples, but there are ${n} and ${same}.`);
  if (!(rate > 0) || !(before + after > 0)) throw bad('`rate` has to be above 0, and `after` later than `before`.');
  const first = -Math.floor(before * rate + 1e-6), lags = Math.floor(after * rate + 1e-6) - first + 1, out = new Float64Array(2 + 2 * count + count * many * lags);
  engine.call('eeg_follow', x, many, y, count, Uint32Array.from((spans ?? [[0, n]]).flat()), Float64Array.of(first, lags, ridge, permutations, seed), { out });
  const weight = 2 + 2 * count;
  return {
    times: Float64Array.from({ length: lags }, (_, i) => (first + i) / rate), fit: out.slice(2, 2 + count), p: out.slice(2 + count, weight), ridge: out[0], parts: out[1],
    weights: Array.from({ length: count }, (_, l) => Array.from({ length: many }, (_, s) => out.slice(weight + (l * many + s) * lags, weight + (l * many + s + 1) * lags))),
  };
}

/** How loud a WAV file (a File, a Blob or bytes) is, `rate` times in a second from `from` on: the root mean square over 10 ms to the power of 0.6. */
export async function loudness(sound, { rate, from = 0, seconds }) {
  const engine = await boot(), blob = sound instanceof Blob ? sound : new Blob([sound]), read = async (a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
  if (!(rate > 0 && from >= 0)) throw bad('`rate` has to be above 0, and `from` can\'t be before 0.');
  const head = await read(0, 1 << 20), facts = new Float64Array(5);
  engine.call('eeg_sound', head, blob.size, { out: facts });
  const [at, frame, frames, , own] = facts, n = Math.max(0, Math.ceil((seconds ?? frames / own - from) * rate - 1e-6)), out = new Float64Array(n), step = Math.max(1, Math.floor(30 * rate));
  for (let k = 0; k < n; k += step) {
    const part = out.subarray(k, k + step), first = Math.min(Math.max(0, Math.floor((from + (k - 1) / rate - 0.01) * own)), frames), last = Math.min(Math.ceil((from + (k + part.length) / rate + 0.01) * own), frames);
    if (last > first) engine.call('eeg_loudness', head, blob.size, await read(at + first * frame, at + last * frame), first, from + k / rate, rate, { out: part });
  }
  return out;
}

/** Filter samples as those of a recording are filtered: `low`, `high` and `notch` in Hz. */
export async function smooth(samples, { rate, low, high, notch }) {
  const engine = await boot(), out = Float64Array.from(samples);
  engine.call('eeg_smooth', rate, lookOf({ low, high, notch }), { out });
  return out;
}
