import { boot, EegError } from './engine.js';

/** Tables are { data, count, size }: `count` measurements with `size` values each, one measurement after the other. */
const tableOf = x => {
  if (!x) return new Float64Array(0);
  if (!(x.count >= 0 && x.size > 0) || x.data.length !== x.count * x.size) throw new EegError('bad-shape', 'The data have to hold count times size numbers.');
  return x.data instanceof Float64Array ? x.data : Float64Array.from(x.data);
};
const designOf = (a, b, paired) => {
  if (b && b.size !== a.size) throw new EegError('bad-shape', 'Both tables need the same number of values per measurement.');
  if (paired && b?.count !== a.count) throw new EegError('bad-shape', 'Pairs need two tables with the same number of measurements.');
  return b ? paired ? 1 : 2 : 0;
};

/**
 * A t-test for every value: is the mean of `a` 0, or do `a` and `b` differ, as pairs or as two groups after Welch?
 * p is two-sided. A value that never varies has no t; it gets NaN.
 */
export async function tTest(a, b, { paired = false } = {}) {
  const engine = await boot(), how = designOf(a, b, paired), n = a.size, out = new Float64Array(3 * n);
  engine.call('eeg_t_test', tableOf(a), tableOf(b), n, how, { out });
  return { t: out.slice(0, n), p: out.slice(n, 2 * n), df: out.slice(2 * n) };
}

/** p-values adjusted for their number after Benjamini and Hochberg. NaN stays NaN and doesn't count. */
export async function fdr(p) {
  const engine = await boot(), out = new Float64Array(p.length);
  engine.call('eeg_fdr', p instanceof Float64Array ? p : Float64Array.from(p), { out });
  return out;
}

/**
 * The cluster permutation test after Maris and Oostenveld. The values of a measurement are lines × samples;
 * `neighbours` are pairs of line numbers. `mass` is the sum of t, `to` the sample after the last, and `members` are
 * line * samples + sample.
 */
export async function clusterTest(a, b, { lines = 1, neighbours = [], threshold = 0, permutations = 1000, seed = 1, paired = false } = {}) {
  const engine = await boot(), how = designOf(a, b, paired), n = a.size, samples = n / lines, out = new Float64Array(3 + 4 * n);
  if (!Number.isInteger(lines) || lines < 1) throw new EegError('bad-shape', 'lines has to be a whole number from 1.');
  // Other numbers would turn into valid line numbers on their way into the engine.
  if (!neighbours.every(p => p.length === 2 && p.every(l => Number.isInteger(l) && l >= 0 && l < lines))) throw new EegError('bad-shape', 'Neighbours are pairs of line numbers from 0.');
  const count = engine.call('eeg_cluster_test', tableOf(a), tableOf(b), n, how, lines, Uint32Array.from(neighbours.flatMap(p => [...p])), new Float64Array([threshold, permutations, seed]), { out });
  const members = Array.from({ length: count }, () => []);
  for (let i = 0; i < n; i++) if (out[3 + n + i]) members[out[3 + n + i] - 1].push(i);
  const clusters = members.map((m, k) => {
    let from = samples, to = 0;
    for (const i of m) { from = Math.min(from, i % samples); to = Math.max(to, i % samples + 1); }
    return { mass: out[3 + 2 * n + 2 * k], p: out[4 + 2 * n + 2 * k], lines: [...new Set(m.map(i => Math.floor(i / samples)))], from, to, members: Uint32Array.from(m) };
  });
  return { t: out.slice(3, 3 + n), clusters, threshold: out[0], permutations: out[1], exact: out[2] === 1 };
}
