// A rare letter that matters gives a P3 wave. 30 people, BrainVision.
//
//   node oddball.mjs FOLDER
//
// Data: OpenNeuro ds006018, CC0, https://doi.org/10.18112/openneuro.ds006018.v1.2.2; Isbell et al. 2025, https://doi.org/10.1038/s41597-025-05209-z
// Five letters appear equally often, and one of them is the target of the block. Marker S 23 means target B, letter C.
// Window (300 to 600 ms), electrode (Pz) and filters were set beforehand, after ERP CORE (Kappenman et al. 2021).
import { againstZero, band, BONE, figure, files, numbers, opened, range, RED, run, save, within } from './common.mjs';

const FIVE = [1, 2, 3, 4, 5], HOW = { channels: ['Pz'], reference: ['LM', 'RM'], low: 0.1, high: 30, before: 0.2, after: 0.8, reject: 150 };
const KINDS = [FIVE.map(k => `Stimulus/S ${k}${k}`), FIVE.flatMap(a => FIVE.filter(b => b !== a).map(b => `Stimulus/S ${a}${b}`))];

async function person(path) {
  const recording = await opened(path), all = [];
  for (const events of KINDS) all.push(await recording.average({ events, ...HOW }));
  return { times: all[0].times, means: all.map(a => a.mean), counts: all.map(a => a.count) };
}

await run(import.meta.url, {
  person, jobs: () => files('ds006018/*/eeg/*visualoddball_eeg.vhdr'),
  async main(got, paths) {
    const { times } = got[0], [target, other] = [0, 1].map(k => got.map(g => g.means[k]));
    console.log(`epochs kept per person: target ${range(got.map(g => g.counts[0]))}, other ${range(got.map(g => g.counts[1]))}`);
    await againstZero('P3: target minus other at Pz, 300 to 600 ms', got.map(g => within(times, g.means[0], .3, .6) - within(times, g.means[1], .3, .6)), 'µV');
    numbers([0, 10, 20].map(i => ({ path: paths[i], values: got[i].means })));
    const ms = times.map(t => t * 1000);
    save(figure([{ title: `Mean of ${got.length} people and its 95 % confidence interval`, xlabel: 'Time after the letter, ms', zero: true,
      draw: [...await band(ms, target, RED, 'Target letter (1 in 5)'), ...await band(ms, other, BONE, 'Other letters')] }], { ylabel: 'Pz, µV', legend: 'bottom right' }), 'oddball');
  },
});
