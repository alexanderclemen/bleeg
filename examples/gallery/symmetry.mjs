// Symmetry shows at the back of the head: the sustained posterior negativity. 24 people, BDF with BioSemi triggers.
//
//   node symmetry.mjs FOLDER
//
// Data: OpenNeuro ds004347, CC0, https://doi.org/10.18112/openneuro.ds004347.v1.0.0; Makin et al. 2012, https://doi.org/10.1016/j.neuropsychologia.2012.10.003
// Trigger 1 is a pattern with symmetry, 3 a random one. Window (300 to 1000 ms) and electrodes (PO7, PO8) were set beforehand.
import { clusterTest, neighbours, topography } from '../../js/dist/index.js';
import { againstZero, band, BONE, figure, files, middle, numbers, opened, range, RED, row, run, save, saveMap, short, table, triggers, within } from './common.mjs';

const HOW = { reference: 'average', low: 0.1, high: 25, before: 0.2, after: 1, reject: 150 };

async function person(path) {
  const recording = await opened(path), notes = await triggers(recording), head = recording.signals.filter(c => c.kind === 'scalp'), two = [], wide = [];
  // Rejection looks at every channel that is asked for: here all 64 electrodes, whose noise would cost most epochs. So first the two.
  for (const events of ['1', '3']) {
    two.push(await recording.average({ events, notes, channels: ['PO7', 'PO8'], ...HOW }));
    wide.push(await recording.average({ events, notes, channels: head, ...HOW, reject: 0 }));
  }
  const { times } = two[0];
  return { times, means: two.map(a => middle([0, 1].map(l => row(a.mean, times.length, l)))), counts: two.map(a => a.count), names: head.map(c => c.name), difference: wide[0].mean.map((v, i) => v - wide[1].mean[i]) };
}

const median = x => { const s = [...x].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };

await run(import.meta.url, {
  person, jobs: () => files('ds004347/*/eeg/*.bdf'),
  async main(got, paths) {
    const { times, names } = got[0], [symmetric, random] = [0, 1].map(k => got.map(g => g.means[k])), size = times.length;
    console.log(`${got.length} people; epochs kept per person: symmetric ${range(got.map(g => g.counts[0]))}, random ${range(got.map(g => g.counts[1]))}`);
    await againstZero('symmetric minus random at PO7 and PO8, 300 to 1000 ms', got.map(g => within(times, g.means[0], .3, 1) - within(times, g.means[1], .3, 1)), 'µV');
    // Every fourth sample is plenty after a 25 Hz filter.
    const fewer = times.filter((_, i) => i % 4 === 0);
    const { clusters } = await clusterTest(table(got.map(g => g.difference.filter((_, i) => i % size % 4 === 0))), null, { lines: names.length, neighbours: await neighbours(names), permutations: 1000 });
    for (const c of clusters.slice(0, 3)) console.log(`cluster from ${Math.round(fewer[c.from] * 1000)} to ${Math.round(fewer[c.to - 1] * 1000)} ms, ${c.mass > 0 ? 'above' : 'below'} 0, p = ${short(c.p)}, ${c.lines.length} electrodes`);
    numbers([0, 12].map(i => ({ path: paths[i], values: got[i].means })));
    const ms = times.map(t => t * 1000);
    save(figure([{ title: `Mean of ${got.length} people and its 95 % confidence interval`, xlabel: 'Time after the pattern, ms', zero: true,
      draw: [...await band(ms, symmetric, RED, 'Symmetric pattern'), ...await band(ms, random, BONE, 'Random pattern')] }], { ylabel: 'PO7 and PO8, µV', legend: 'top right' }), 'symmetry');
    // The median, because a single noisy electrode of one person would shape a mean.
    const each = names.map((_, l) => median(got.map(g => within(times, row(g.difference, size, l), .3, 1))));
    saveMap(await topography(each, names, { title: `Symmetric minus random, median of ${got.length} people`, unit: 'µV' }), 'symmetry-map');
  },
});
