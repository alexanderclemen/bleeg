// A sentence that ends in nonsense gives an N400, as in Kutas and Hillyard 1980. 19 people, BDF, and `events.tsv`.
//
//   node nonsense.mjs FOLDER
//
// The experiment: Kutas and Hillyard 1980, Science 207:203-205, https://doi.org/10.1126/science.7350657. Its recordings aren't public. These are of the same idea, but spoken and not read:
// Data: OpenNeuro ds004940, CC0, https://doi.org/10.18112/openneuro.ds004940.v1.0.1; Toffolo, Freedman and Foxe 2024, https://doi.org/10.1016/j.neuroscience.2024.10.008
// Electrodes (Fz, Cz, Pz), baseline (100 ms), window (300 to 600 ms) and leaving out trials with blinks are those of 1980 and were set beforehand. The reference of 1980, both
// mastoids, wasn't recorded: the lowest electrodes behind the ears take its place. Three of the 22 people are left out because
// their recordings are in two parts with a single table for both.
import { clusterTest, neighbours, topography } from '../../js/dist/index.js';
import { againstZero, band, BONE, figure, files, middle, numbers, opened, range, RED, row, rows, run, save, saveMap, short, table, within } from './common.mjs';

// BioSemi's names for Fz, Cz and Pz, and for Fp1 and Fp2, which sit above the eyes and show the blinks.
const MIDLINE = { Fz: 'C21', Cz: 'A1', Pz: 'A19' }, EYES = ['C29', 'C16'], HOW = { reference: ['D32', 'B10'], low: 0.1, high: 30, before: 0.1, after: 0.9 };

// The cap numbers its electrodes. These are the ones that sit at places with a name.
const NAMED = 'C29=Fp1 C17=Fpz C16=Fp2 C30=AF7 C19=AFz C8=AF8 D7=F7 C21=Fz C7=F8 D8=FT7 C23=FCz B27=FT8 D23=T7 D21=C5 D19=C3 D14=C1 A1=Cz B20=C2 B22=C4 B24=C6 B26=T8 '
  + 'D24=TP7 A3=CPz B14=TP8 D31=P7 A19=Pz B11=P8 A10=PO7 A21=POz B7=PO8 A15=O1 A23=Oz A28=O2 A25=Iz';
const channels = NAMED.split(' ').map(n => n.split('=')[0]), places = NAMED.split(' ').map(n => n.split('=')[1]);

async function person(path) {
  const recording = await opened(path), names = Object.keys(MIDLINE);
  // The table tells when the last word of each sentence begins. NPC are sentences that end as they should, NPI end in nonsense.
  const notes = rows(path.replace('_eeg.bdf', '_events.tsv')).filter(e => e.trial_type === 'NPC' || e.trial_type === 'NPI').map(e => ({ at: +e.onset, lasts: 0, text: e.trial_type }));
  const few = [], wide = [];
  for (const events of ['NPC', 'NPI']) {
    const e = await recording.epochs({ events, notes, channels: [...Object.values(MIDLINE), ...EYES], ...HOW, reject: 100 }), size = e.times.length, mean = new Float64Array(names.length * size);
    for (let k = 0; k < e.count; k++) for (let l = 0; l < names.length; l++) for (let i = 0; i < size; i++) mean[l * size + i] += e.data[(k * e.lines.length + l) * size + i] / e.count;
    few.push({ times: e.times, count: e.count, lines: names.map((_, l) => row(mean, size, l)) });
    // The same sentences at the electrodes of the map.
    wide.push((await recording.average({ events, notes: e.kept.map(k => ({ ...k, lasts: 0 })), channels, ...HOW })).mean);
  }
  return { times: few[0].times, counts: few.map(f => f.count), means: few.map(f => f.lines), difference: wide[1].map((v, i) => v - wide[0][i]) };
}

// The median, because electrodes were loose here and there, each time in another person.
const median = x => { const s = [...x].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };

await run(import.meta.url, {
  person,
  jobs: () => files('ds004940/*/eeg/*_task-N400Active_eeg.bdf'),
  async main(got, paths) {
    const { times } = got[0], size = times.length, names = Object.keys(MIDLINE), ms = times.map(t => t * 1000);
    const less = g => names.map((_, l) => g.means[1][l].map((v, i) => v - g.means[0][l][i])), change = got.map(less);
    console.log(`${got.length} people; sentences kept per person: sense ${range(got.map(g => g.counts[0]))}, nonsense ${range(got.map(g => g.counts[1]))}`);
    for (const [l, name] of names.entries()) {
      await againstZero(`sense minus nonsense at ${name}, 300 to 600 ms`, change.map(d => -within(times, d[l], .3, .6)), 'µV');
      const d = middle(change.map(c => c[l])), lowest = [...times.keys()].filter(i => times[i] >= .3 && times[i] <= .6).reduce((a, i) => d[i] < d[a] ? i : a);
      console.log(`  lowest point of the mean difference: ${d[lowest].toFixed(1)} µV after ${Math.round(ms[lowest])} ms`);
    }
    const some = [...times.keys()].filter(i => i % 5 === 0);
    const { clusters } = await clusterTest(table(got.map(g => places.flatMap((_, l) => some.map(i => g.difference[l * size + i])))), null, { lines: places.length, neighbours: await neighbours(places), permutations: 5000 });
    for (const c of clusters.filter(c => c.p <= .05)) console.log(`cluster from ${Math.round(ms[some[c.from]])} to ${Math.round(ms[some[c.to - 1]])} ms, ${c.mass > 0 ? 'above' : 'below'} 0, p = ${short(c.p)}, ${c.lines.length} of ${places.length} electrodes`);
    numbers(got.slice(0, 4).map((g, i) => ({ path: paths[i], values: g.means.flat() })));
    const panels = await Promise.all(names.map(async (title, l) => ({ title, xlabel: 'Time, ms', xticks: [0, 300, 600, 900], zero: true, marks: [[300, 600]],
      draw: [...await band(ms, got.map(g => g.means[1][l]), RED, 'Nonsense'), ...await band(ms, got.map(g => g.means[0][l]), BONE, 'Sense')] })));
    save(figure(panels, { ylabel: 'Voltage, µV', legend: 'bottom left' }), 'nonsense');
    saveMap(await topography(places.map((_, l) => median(got.map(g => within(times, row(g.difference, size, l), .3, .6)))), places, { title: `Nonsense minus sense, median of ${got.length} people`, unit: 'µV' }), 'nonsense-map');
  },
});
