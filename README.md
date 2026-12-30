# bleeg

**Bleeg is blood and EEG: an EEG library and viewer, written in [Blood](https://github.com/anomalyco/blood).**

Read, show, filter, convert and de-identify EEG recordings (EDF, EDF+ and BDF) in the browser, in Node, from the command line and from
Blood. No dependencies. The reading, filters and drawing data are Blood; a thin layer of JavaScript connects them to the page. The project is
laid out like [3Bloodicom](https://github.com/threebdev/3Bloodicom), which does this for DICOM.

![Twenty channels of the made-up example, eyes closing at 30 seconds](docs/viewer.png)

*The built-in example. It is made up; no person was measured.*

**Not for diagnosis.** This is not a medical device.

## Use it

**Just look at a recording:** download [`js/dist/eeg-viewer.html`](js/dist/eeg-viewer.html) and open it. Nothing to install, and files stay on
your computer.

**In a web page:**

```html
<!doctype html>
<script src="viewer.script.js"></script>
<eeg-viewer src="night.edf" style="height: 90vh"></eeg-viewer>
```

**As a library**, with the folder [`js/dist`](js/dist), in the browser or Node 20 and later:

```js
import { open } from './dist/index.js';
const recording = await open(file);                                    // a File, Blob or bytes
recording.signals;                                                      // names, units, sample rates
const [o1] = await recording.samples({ channels: ['O1'], from: 30, to: 40, low: 0.5, high: 40, notch: 50 });
const notes = await recording.notes();                                  // [{ at: 30, lasts: 0, text: 'Eyes closed' }]
const clean = await recording.deidentify({ removeNotes: true });        // a Blob without the person
```

**From the command line:**

```
bleeg info night.edf
bleeg csv night.edf o1.csv --channels O1,O2 --from 30 --seconds 10 --low 0.5
bleeg svg night.edf page.svg --from 30 --average
bleeg clean night.edf shared.edf --remove-notes
```

More: [the JavaScript API and the viewer](docs/API.md) · [Blood, the command line and building](docs/BLOOD.md) · [examples](examples/)

## Good to know

- **Filters run forwards and backwards**, so waves don't shift in time. Because they pass twice, a cutoff halves the signal there; one pass would
  leave 71 %.
- **The average reference** uses the head electrodes that are chosen. Leave a bad channel out and it no longer counts.
- **Head electrodes are found by name** (10-20 and 10-10 places). In a file without any such name, as from BioSemi caps, every voltage counts
  unless it is called ECG, EOG, EMG or the like.
- **De-identifying** clears patient, staff, equipment and date in the header, and keeps the time of day. Annotations stay unless you remove them.
  Channel names and filter texts always stay, so look at them before you share a file.
- **Interrupted recordings (EDF+D) are refused**, because their pauses aren't supported yet. Bipolar montages and saving edits aren't there either.

## Checked against

[pyedflib](https://github.com/holgern/pyedflib) and SciPy on the example and three public test files (16 and 24 bit, 11 to 139 channels): samples,
annotations and filtered signals agree. [How to repeat it](docs/BLOOD.md#tests). The viewer was tried in Chromium only.

MIT, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
