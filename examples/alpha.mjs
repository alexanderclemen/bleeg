// How strong is the 8 to 12 Hz rhythm at the back of the head, second by second?
//   node examples/alpha.mjs [recording.edf]
import { openAsBlob } from 'node:fs';
import { open, openSample } from '../js/dist/index.js';

const file = process.argv[2], recording = file ? await open(await openAsBlob(file)) : await openSample();
for (const { label, rate, values } of await recording.samples({ channels: ['O1', 'O2'], low: 8, high: 12 })) {
  const n = Math.round(rate), bars = [];
  for (let i = 0; i + n <= values.length; i += n) bars.push(Math.sqrt(values.subarray(i, i + n).reduce((s, x) => s + x * x, 0) / n));
  console.log(label.padEnd(12), bars.map(b => '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor(b / 4))]).join(''));
}
