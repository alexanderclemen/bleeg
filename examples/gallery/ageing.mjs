// The alpha rhythm slows down with age. 150 people from 20 to 70 with closed eyes, EDF.
//
//   node ageing.mjs FOLDER
//
// Data: OpenNeuro ds005385 (Dortmund Vital Study), CC0, https://doi.org/10.18112/openneuro.ds005385.v1.0.3
// Alpha frequency is the centre of gravity of the power from 7 to 13 Hz, the mean of O1, Oz and O2.
import { correlation, DATA, figure, files, INK, mean, middle, numbers, opened, RED, rows, run, save, short, sum } from './common.mjs';

async function person(path) {
  const all = await (await opened(path)).spectrum({ channels: ['O1', 'Oz', 'O2'], reference: 'average' }), power = middle(all.map(s => s.power));
  const alpha = Array.from(all[0].hz, (hz, i) => [hz, power[i]]).filter(([hz]) => hz >= 7 && hz <= 13);
  return sum(alpha.map(([hz, p]) => hz * p)) / sum(alpha.map(([, p]) => p));
}

await run(import.meta.url, {
  person, jobs: () => files('ds005385/*/ses-1/eeg/*.edf'),
  main(hz, paths) {
    const ages = Object.fromEntries(rows(`${DATA}/ds005385/participants.tsv`).map(r => [r.participant_id, +r.age])), age = paths.map(p => ages[p.split('/').at(-4)]);
    for (let low = 20; low < 70; low += 10) {
      const high = low === 60 ? 70 : low + 9, some = hz.filter((_, i) => age[i] >= low && age[i] <= high);
      console.log(`${low} to ${high}: ${some.length} people, ${mean(some).toFixed(2)} Hz`);
    }
    const c = correlation(age, hz);
    console.log(`r = ${c.r.toFixed(2)} (95 % interval ${c.low.toFixed(2)} to ${c.high.toFixed(2)}), p = ${short(c.p)}, ${(c.slope * 10).toFixed(3)} Hz per ten years`);
    numbers(paths.map((path, i) => ({ path, values: hz[i] })).filter((_, i) => i % 10 === 0));
    save(figure([{ title: `Each dot is a person; r = ${c.r.toFixed(2)}`, xlabel: 'Age in years', draw: [{ x: age, y: hz, color: RED, dots: true }, { x: [20, 70], y: [20, 70].map(a => c.start + c.slope * a), color: INK }] }], { ylabel: 'Alpha frequency, Hz' }), 'ageing');
  },
});
