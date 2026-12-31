// Under propofol, alpha grows, and most at the front of the head. 20 people, eyes closed, awake and sedated, BrainVision.
//
//   node sedation.mjs FOLDER
//
// Data: OpenNeuro ds005620, CC0, https://doi.org/10.18112/openneuro.ds005620.v1.0.0. The first 75 seconds of each recording.
import { clusterTest, neighbours, topography } from '../../js/dist/index.js';
import { againstZero, files, mean, middle, numbers, opened, run, saveMap, short, table } from './common.mjs';

const FRONT = ['F3', 'Fz', 'F4'], BACK = ['O1', 'Oz', 'O2'], awake = () => files('ds005620/*/eeg/*awake*.vhdr');

/** log10 of the alpha power of every electrode, against the average reference. */
async function person(path) {
  const recording = await opened(path), channels = recording.signals.filter(c => c.kind === 'scalp');
  const all = await recording.spectrum({ channels, reference: 'average' });
  return Object.fromEntries(all.map(s => [s.label, Math.log10(s.bands.alpha)]));
}

await run(import.meta.url, {
  person, jobs: () => [...awake(), ...awake().map(p => p.replace('awake_acq-EC', 'sed_acq-rest_run-1'))],
  async main(got, paths) {
    // Not everyone has the same electrodes.
    const n = got.length / 2, names = Object.keys(got[0]).filter(e => got.every(g => e in g));
    const change = got.slice(0, n).map((a, i) => names.map(e => got[n + i][e] - a[e]));
    const at = sites => change.map(c => mean(sites.map(s => c[names.indexOf(s)]))), front = at(FRONT), back = at(BACK);
    console.log(`${n} people, ${names.length} electrodes that all have; change of alpha power as log10, sedated against awake`);
    await againstZero('front', front, '');
    await againstZero('back', back, '');
    await againstZero('front minus back', front.map((v, i) => v - back[i]), '');
    const { clusters } = await clusterTest(table(change), null, { lines: names.length, neighbours: await neighbours(names), permutations: 5000 });
    for (const c of clusters.slice(0, 3)) console.log(`cluster of ${c.lines.length} electrodes, ${c.mass > 0 ? 'more' : 'less'} alpha, p = ${short(c.p)}: ${c.lines.map(i => names[i]).join(' ')}`);
    numbers([{ path: paths[0], values: got[0] }]);
    saveMap(await topography(middle(change).map(v => v * 10), names, { title: 'Alpha power, sedated against awake', unit: 'dB', kind: 'signed' }), 'sedation');
  },
});
