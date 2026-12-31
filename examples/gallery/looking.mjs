// Seeing, measured inside the skull. 9 people with epilepsy, BrainVision, electrodes on and in the brain.
//
//   node looking.mjs FOLDER
//
// Data: OpenNeuro ds004194 (Visual ECoG dataset), CC0, https://doi.org/10.18112/openneuro.ds004194.v3.0.0
// Groen et al. (2022), The Journal of Neuroscience 42(40):7562-7580, https://doi.org/10.1523/JNEUROSCI.1812-21.2022
// Patterns are shown for half a second, 36 in each run. The electrodes were placed for medical reasons, so few of them see anything: the first
// run picks, for each person, the five contacts whose high gamma power (70 to 150 Hz) rises most reliably from 0.1 to 0.5 s after a picture
// appears, and the second run measures them. Reference is the average of all contacts but those that the dataset marks as bad.
import { tTest } from '../../js/dist/index.js';
import { againstZero, band, BONE, figure, files, GREY, middle, numbers, opened, RED, row, rows, run, save, sum, table, within } from './common.mjs';

const BEFORE = .3, AFTER = .9, PICKED = 5;

const events = path => rows(path.replace('_ieeg.vhdr', '_events.tsv')).map(r => ({ at: +r.onset, lasts: +r.duration, text: 'picture' }));

/** The contacts to use and those to leave out, by the dataset's own list, which has the order of the recording. */
function lines(path, recording) {
  const listed = rows(path.replace('_ieeg.vhdr', '_channels.tsv'));
  if (listed.length !== recording.channels.length) throw new Error(`${path} and its list of channels don't fit together`);
  const good = c => ['ECOG', 'SEEG'].includes(listed[c.index].type) && listed[c.index].status === 'good', inside = recording.channels.filter(c => c.kind === 'contact');
  return [inside.filter(good), inside.filter(c => !good(c))];
}

/** Per contact: its name, its index, and the course of every epoch. */
async function response(path) {
  const recording = await opened(path), [channels, bad] = lines(path, recording);
  const { times, data, count } = await recording.epochs({ events: 'picture', channels, before: BEFORE, after: AFTER, notes: events(path), reference: 'average', bad, power: [70, 150] });
  return { times, contacts: channels.map((c, l) => ({ name: c.name, index: c.index, epochs: Array.from({ length: count }, (_, e) => row(data, times.length, e * channels.length + l)) })) };
}

async function person([one, two]) {
  const first = await response(one), again = await response(two), { times } = again, score = {};
  for (const c of first.contacts) score[c.name] = (await tTest(table(c.epochs.map(e => [within(times, e, .1, .5)])))).t[0];
  const best = first.contacts.map(c => c.name).filter(n => again.contacts.some(c => c.name === n)).sort((a, b) => score[a] - score[b]).slice(-PICKED);
  const course = some => middle(again.contacts.filter(some).map(c => middle(c.epochs)));
  return { times, seen: course(c => best.includes(c.name)), rest: course(c => !best.includes(c.name)), best, contacts: again.contacts.length, check: first.contacts.slice(0, 10).map(c => ({ index: c.index, mean: middle(c.epochs) })), good: first.contacts.map(c => c.index) };
}

/** Values at other times, in a straight line between the nearest. */
const at = (times, values, wanted) => wanted.map(t => { const i = Math.min(Math.max(times.findIndex(v => v > t) - 1, 0), times.length - 2), s = (t - times[i]) / (times[i + 1] - times[i]); return values[i] + s * (values[i + 1] - values[i]); });

await run(import.meta.url, {
  person, jobs() { const all = files('ds004194/*/*/ieeg/*_run-0[12]_ieeg.vhdr'); return all.filter((_, i) => i % 2 === 0).map((p, i) => [p, all[2 * i + 1]]); },
  async main(got, paths) {
    // Not everyone was recorded at the same sample rate.
    const t = Array.from({ length: 240 }, (_, i) => -BEFORE + i * (AFTER - .01 + BEFORE) / 239), [seen, rest] = ['seen', 'rest'].map(k => got.map(g => at(g.times, g[k], t))), rise = x => within(t, x, .1, .5);
    console.log(`${got.length} people, ${sum(got.map(g => g.contacts))} contacts`);
    got.forEach((g, i) => console.log(`  ${g.best.join(', ')}: ${rise(seen[i]).toFixed(1)} dB`));
    await againstZero('the five picked contacts, in the other run', seen.map(rise), 'dB');
    await againstZero('all other contacts', rest.map(rise), 'dB');
    await againstZero('the difference', seen.map((x, i) => rise(x) - rise(rest[i])), 'dB');
    numbers([{ path: paths[0][0], events: events(paths[0][0]), before: BEFORE, after: AFTER, good: got[0].good, values: got[0].check.map(c => c.mean) }]);
    save(figure([{ xlabel: 'Seconds from the picture, which stays for half a second', zero: true, marks: [[0, .5]], xlim: [t[0], t.at(-1)],
      draw: [...await band(t, rest, GREY, 'all other contacts'), ...await band(t, seen, RED, 'five contacts picked in another run')] }], { ylabel: 'High gamma power, dB', legend: 'top right' }), 'looking');
  },
});
