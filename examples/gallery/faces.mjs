// Faces give a larger N170 than scrambled faces. 18 people, BDF, events from a table.
//
//   node faces.mjs FOLDER
//
// Data: OpenNeuro ds003645, CC0, https://doi.org/10.18112/openneuro.ds003645.v2.1.0; Wakeman and Henson 2015, https://doi.org/10.1038/sdata.2015.1
// The first of six runs. EEG065 lies at the lower right of the back of the head, where the N170 is known to be large in these data.
// Window (150 to 190 ms) set beforehand. EEG061 to 064 are eyes and heart, so the reference names the other 70.
import { againstZero, band, BONE, figure, files, numbers, opened, range, RED, rows, run, save, within } from './common.mjs';

const HEAD = Array.from({ length: 74 }, (_, i) => i + 1).filter(i => i < 61 || i > 64).map(i => `EEG${String(i).padStart(3, '0')}`);
const HOW = { channels: ['EEG065'], reference: HEAD, low: 0.1, high: 30, before: 0.2, after: 0.6, reject: 150 };

const events = path => rows(path.replace('_eeg.bdf', '_events.tsv')).filter(r => r.event_type.startsWith('show_face')).map(r => ({ at: +r.onset, lasts: 0, text: r.face_type.startsWith('scrambled') ? 'scrambled' : 'face' }));

async function person(path) {
  const recording = await opened(path), notes = events(path), all = [];
  for (const k of ['face', 'scrambled']) all.push(await recording.average({ events: k, notes, ...HOW }));
  return { times: all[0].times, means: all.map(a => a.mean), counts: all.map(a => a.count) };
}

await run(import.meta.url, {
  person, jobs: () => files('ds003645/*/eeg/*.bdf'),
  async main(got, paths) {
    const { times } = got[0], [face, scrambled] = [0, 1].map(k => got.map(g => g.means[k]));
    console.log(`${got.length} people; epochs kept per person: faces ${range(got.map(g => g.counts[0]))}, scrambled ${range(got.map(g => g.counts[1]))}`);
    await againstZero('N170: faces minus scrambled at EEG065, 150 to 190 ms', got.map(g => within(times, g.means[0], .15, .19) - within(times, g.means[1], .15, .19)), 'µV');
    numbers([0, 9].map(i => ({ path: paths[i], values: got[i].means })));
    const ms = times.map(t => t * 1000);
    save(figure([{ title: `Mean of ${got.length} people and its 95 % confidence interval`, xlabel: 'Time after the picture, ms', zero: true,
      draw: [...await band(ms, face, RED, 'Faces'), ...await band(ms, scrambled, BONE, 'Scrambled faces')] }], { ylabel: 'EEG065, µV', legend: 'top right' }), 'faces');
  },
});
