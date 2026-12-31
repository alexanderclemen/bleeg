// The brain notices a mistake at once: the error-related negativity. 27 people, BrainVision.
//
//   node errors.mjs FOLDER
//
// Data: OpenNeuro ds006018 as in oddball.mjs, flanker task: press left or right for the arrow in the middle.
// Marker S212 is the right hand, compatible arrows, target to the right: a correct press. Three of the first 30 people are left out:
// fewer than 65 % of their presses count as correct (sub-001 seems to have used the buttons the other way round).
// Window (0 to 100 ms after the press) and baseline (400 to 200 ms before it) are those of ERP CORE. There is no FCz here, so FC1 and FC2 are used.
import { againstZero, band, BONE, figure, files, middle, numbers, opened, range, RED, row, run, save, within } from './common.mjs';

const KINDS = [[112, 122, 211, 221], [111, 121, 212, 222]].map(list => list.map(k => `Stimulus/S${k}`));
const HOW = { channels: ['FC1', 'FC2'], reference: ['LM', 'RM'], low: 0.1, high: 30, before: 0.6, after: 0.4, baseline: [-0.4, -0.2], reject: 150 };

async function person(path) {
  const recording = await opened(path), there = (await recording.notes()).map(n => n.text);
  const [wrong, right] = KINDS.map(k => there.filter(t => k.includes(t)).length);
  if (right < .65 * (wrong + right)) return null;
  const all = [];
  for (const k of KINDS) all.push(await recording.average({ events: k.filter(t => there.includes(t)), ...HOW }));
  return { times: all[0].times, means: all.map(a => middle([0, 1].map(l => row(a.mean, a.times.length, l)))), counts: all.map(a => a.count) };
}

await run(import.meta.url, {
  person, jobs: () => files('ds006018/*/eeg/*flanker_eeg.vhdr'),
  async main(all, jobs) {
    const paths = jobs.filter((_, i) => all[i]), got = all.filter(Boolean), { times } = got[0], [wrong, right] = [0, 1].map(k => got.map(g => g.means[k]));
    console.log(`${got.length} people; epochs kept per person: wrong ${range(got.map(g => g.counts[0]))}, right ${range(got.map(g => g.counts[1]))}`);
    await againstZero('ERN: wrong minus right at FC1 and FC2, 0 to 100 ms', got.map(g => within(times, g.means[0], 0, .1) - within(times, g.means[1], 0, .1)), 'µV');
    numbers([0, 10, 20].map(i => ({ path: paths[i], values: got[i].means })));
    const ms = times.map(t => t * 1000);
    save(figure([{ title: `Mean of ${got.length} people and its 95 % confidence interval`, xlabel: 'Time after the press, ms', zero: true, xlim: [-400, 400],
      draw: [...await band(ms, wrong, RED, 'Wrong press'), ...await band(ms, right, BONE, 'Right press')] }], { ylabel: 'FC1 and FC2, µV', legend: 'top left' }), 'errors');
  },
});
