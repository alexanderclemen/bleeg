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
  const count = engine.call('eeg_cluster_test', tableOf(a), tableOf(b), n, how, lines, pairsOf(neighbours, lines), new Float64Array([threshold, permutations, seed]), { out });
  const { map, ...found } = clustersOf(out, count, n, samples);
  return { t: map, ...found };
}

/**
 * The same test without a threshold (threshold-free cluster enhancement): every value gets a score, from how high it and its surroundings
 * stand and how far they reach, and a `p` of its own that holds for the whole map.
 */
export async function tfce(a, b, { lines = 1, neighbours = [], permutations = 1000, seed = 1, paired = false } = {}) {
  const engine = await boot(), how = designOf(a, b, paired), n = a.size, out = new Float64Array(2 + 3 * n), part = k => out.slice(2 + k * n, 2 + (k + 1) * n);
  engine.call('eeg_tfce', tableOf(a), tableOf(b), n, how, lines, pairsOf(neighbours, lines), new Float64Array([0, permutations, seed]), { out });
  return { t: part(0), score: part(1), p: part(2), permutations: out[0], exact: out[1] === 1 };
}

const pairsOf = (neighbours, lines) => {
  if (!Number.isInteger(lines) || lines < 1) throw new EegError('bad-shape', 'lines has to be a whole number from 1.');
  // Other numbers would turn into valid line numbers on their way into the engine.
  if (!neighbours.every(p => p.length === 2 && p.every(l => Number.isInteger(l) && l >= 0 && l < lines))) throw new EegError('bad-shape', 'Neighbours are pairs of line numbers from 0.');
  return Uint32Array.from(neighbours.flatMap(p => [...p]));
};
/** What the engine wrote about `count` clusters. */
function clustersOf(out, count, n, samples) {
  const members = Array.from({ length: count }, () => []);
  for (let i = 0; i < n; i++) if (out[3 + n + i]) members[out[3 + n + i] - 1].push(i);
  const clusters = members.map((m, k) => {
    let from = samples, to = 0;
    for (const i of m) { from = Math.min(from, i % samples); to = Math.max(to, i % samples + 1); }
    return { mass: out[3 + 2 * n + 2 * k], p: out[4 + 2 * n + 2 * k], lines: [...new Set(m.map(i => Math.floor(i / samples)))], from, to, members: Uint32Array.from(m) };
  });
  return { map: out.slice(3, 3 + n), clusters, threshold: out[0], permutations: out[1], exact: out[2] === 1 };
}

/**
 * How large the differences are that `tTest` tests, each with the interval that holds the true one with the probability
 * `level`: `difference` in the unit of the data, and Cohen's `d`, for pairs over the spread of the differences and for
 * two groups over the pooled one. `g` is d corrected for small groups after Hedges.
 */
export async function effectSize(a, b, { paired = false, level = 0.95 } = {}) {
  const engine = await boot(), how = designOf(a, b, paired), n = a.size, out = new Float64Array(7 * n), part = k => out.slice(k * n, (k + 1) * n);
  engine.call('eeg_effects', tableOf(a), tableOf(b), n, how, level, { out });
  return { difference: part(0), low: part(1), high: part(2), d: part(3), dLow: part(4), dHigh: part(5), g: part(6) };
}

/** Groups as one table of persons × conditions × values, and the effects that this design has. */
function designed(groups, within) {
  const names = Object.keys(within), levels = Object.values(within), bad = why => new EegError('bad-shape', why);
  if (names.length > 2 || !levels.every(l => Number.isInteger(l) && l > 1)) throw bad('`within` names up to two factors, each with its number of levels, such as { word: 2 }.');
  if (names.some(n => n === 'group' || n.includes(':') || n === '')) throw bad("A factor can't be called group or have a colon in its name.");
  const conditions = levels.reduce((p, l) => p * l, 1), cells = groups.map(g => [g].flat());
  if (!cells.length || cells.some(g => g.length !== conditions)) throw bad(`Every group needs ${conditions === 1 ? 'one table' : `a list of ${conditions} tables, one per condition`}.`);
  const size = cells[0][0]?.size;
  for (const g of cells) for (const t of g) if (!t || t.size !== size || t.count !== g[0].count) throw bad('All tables need the same number of values per measurement, and those of one group the same persons.');
  const x = new Float64Array(cells.reduce((s, g) => s + g[0].count, 0) * conditions * size);
  let at = 0;
  for (const g of cells) {
    const data = g.map(tableOf);
    for (let u = 0; u < g[0].count; u++) for (const d of data) { x.set(d.subarray(u * size, (u + 1) * size), at); at += size; }
  }
  const effects = new Map(), some = [groups.length > 1 && ['group', 1], ...names.map((n, i) => [n, 2 << i])].filter(Boolean);
  for (let bits = 1; bits < 1 << some.length; bits++) { const own = some.filter((_, i) => bits >> i & 1); effects.set(own.map(([n]) => n).join(':'), own.reduce((s, [, b]) => s + b, 0)); }
  if (!effects.size) throw bad('This needs two groups or more, or a factor in `within`.');
  return { x, size, effects, how: new Uint32Array([levels[0] ?? 1, levels[1] ?? 1, ...cells.map(g => g[0].count)]) };
}

/**
 * Analysis of variance for every value. `groups` lists one table per group of persons. With `within`, such as
 * { word: 2, side: 3 }, every group is a list of tables instead, one per condition with the same persons in the same
 * order; the last factor changes fastest. Gives an entry for every effect: `group`, `word`, `group:word` and so on.
 */
export async function anova(groups, { within = {} } = {}) {
  const engine = await boot(), { x, size: n, effects, how } = designed(groups, within), all = {};
  for (const [name, which] of effects) {
    const out = new Float64Array(2 + 5 * n), part = k => out.slice(2 + k * n, 2 + (k + 1) * n);
    engine.call('eeg_anova', x, n, how, which, { out });
    all[name] = { f: part(0), p: part(1), df: [out[0], out[1]], eta: part(2), epsilon: part(3), pCorrected: part(4) };
  }
  return all;
}

/** The cluster permutation test of one effect of `anova`. `mass` is the sum of F. */
export async function anovaClusterTest(groups, { within = {}, effect, lines = 1, neighbours = [], threshold = 0, permutations = 1000, seed = 1 } = {}) {
  const engine = await boot(), { x, size: n, effects, how } = designed(groups, within), out = new Float64Array(3 + 4 * n), names = [...effects.keys()];
  const which = effects.get(effect ?? (names.length === 1 ? names[0] : undefined));
  if (!which) throw new EegError('bad-shape', `Choose with \`effect\` one of ${names.join(', ')}.`);
  const count = engine.call('eeg_anova_clusters', x, n, how, which, lines, pairsOf(neighbours, lines), new Float64Array([threshold, permutations, seed]), { out });
  const { map, ...found } = clustersOf(out, count, n, n / lines);
  return { f: map, ...found };
}
