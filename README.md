<h1 align="center"><img src="docs/banner.png" alt="bleeg: a head with electrodes sends eight brain waves into a drop of blood"></h1>

<p align="center">
<a href="https://alexanderclemen.github.io/bleeg/js/dist/eeg-viewer.html"><img src="docs/front/button-recording.png" height="34" alt="Open a recording"></a>
<a href="examples/gallery/README.md"><img src="docs/front/button-examples.png" height="34" alt="Ten examples"></a>
<a href="#command-line"><img src="docs/front/button-terminal.png" height="34" alt="Command line"></a>
<a href="docs/API.md"><img src="docs/front/button-javascript.png" height="34" alt="JavaScript"></a>
<a href="python/README.md"><img src="docs/front/button-python.png" height="34" alt="Python"></a>
</p>

<p align="center"><b>Bleeg is blood and EEG: a viewer and a library for recordings of the brain, written in <a href="https://github.com/anomalyco/blood">Blood</a>.</b><br>
For everyone who wants to look at EEG, MEG or iEEG and work with it, in the browser, in the terminal or in code.</p>

<a href="examples/gallery/README.md#a-seizure-from-far-away"><img src="docs/front/moving.gif" width="100%" alt="A map of the head whose colours change through a seizure, next to the power of 22 people over the same time"></a>

*[Move through it by hand](https://alexanderclemen.github.io/bleeg/examples/gallery/figures/seizure-moving.html) and choose one of 22 seizures.*

**Not for diagnosis.** This is not a medical device. bleeg is young and Blood is pre-alpha, so check results that matter with another tool.

## What it can show

<p align="center">
<a href="examples/gallery/README.md#noticing-a-mistake"><img src="docs/front/tile-mistake.png" width="49%" alt="Response to wrong and right presses. The two part within a tenth of a second. 27 people"></a>
<a href="examples/gallery/README.md#a-letter-that-matters"><img src="docs/front/tile-letter.png" width="49%" alt="Response to the letter that people wait for and to all others. 30 people"></a>
<a href="examples/gallery/README.md#propofol-brings-alpha-to-the-front"><img src="docs/front/tile-sedation.png" width="49%" alt="Map of the head: alpha power grows most at the front under propofol. 20 people"></a>
<a href="docs/BLOOD.md#the-command-line"><img src="docs/front/tile-connections.png" width="49%" alt="Lines between electrodes whose beta waves go together. 1 person"></a>
<a href="examples/gallery/README.md#how-a-mouse-sleeps"><img src="docs/front/tile-mouse.png" width="49%" alt="Spectra of REM sleep, NREM sleep and awake. 9 mice"></a>
<a href="examples/gallery/README.md#seeing-from-inside-the-skull"><img src="docs/front/tile-seeing.png" width="49%" alt="High gamma power after a picture appears: up at five chosen places, hardly at the others. 9 people"></a>
</p>

Click a picture for its axes, numbers and script. All [eleven worked examples](examples/gallery/README.md) use public recordings.

## Open a recording

**[Start the viewer](https://alexanderclemen.github.io/bleeg/js/dist/eeg-viewer.html)** in your browser. There is nothing to install, and your files stay on your computer. To use it offline, download [`eeg-viewer.html`](js/dist/eeg-viewer.html).

<a href="https://alexanderclemen.github.io/bleeg/js/dist/eeg-viewer.html"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/viewer-dark.png">
<img src="docs/viewer.png" alt="Eighteen channels in the viewer while an epileptic seizure begins">
</picture></a>

*The start of a seizure, one of [three real recordings](examples/recordings/README.md) to try in the viewer. The others: a person reading words that fit or don't, and one falling asleep.*

| | |
|---|---|
| **Reads** | EDF, EDF+, BDF, BrainVision, EEGLAB, Nihon Kohden, Persyst, EGI, and MEG as FIF or CTF |
| **Analyses** | spectra, averages, statistics, head maps, time-frequency maps, ICA, rhythms apart from the background, connections, decoding, microstates, stages of sleep, how the brain follows speech |
| **Cleans** | filters, references, broken electrodes, blinks, and the person's name in EDF and BDF |

In the viewer all of these are under **Analyse**. The [command line](docs/BLOOD.md#the-command-line) has the same with more to choose, and tests over people. [A whole study](docs/STUDY.md) runs in one go: a short recipe and a folder of recordings in, averages, tests and a page with pictures out.

A BrainVision recording has three files: open them together. The same goes for an EEGLAB `.set` with its `.fdt`, a Persyst `.lay` with its `.dat`, and a Nihon Kohden `.EEG` with its `.21E` and `.LOG`, which hold names and events. Of a CTF (.ds) or EGI (.mff) recording drop the whole folder. Events come from the annotations, the trigger channel, or a table (BIDS `events.tsv`) that you open together with the recording.

## Command line

One file for Linux (x86-64, such as Ubuntu 22.04 or later). On other systems [build it](docs/BLOOD.md#building).

```
curl -o bleeg https://raw.githubusercontent.com/alexanderclemen/bleeg/main/cli/dist/bleeg-linux-x86_64
chmod +x bleeg
```

Try it on one person with open and with closed eyes:

```
P=https://physionet-open.s3.amazonaws.com
curl -O $P/eegmmidb/1.0.0/S001/S001R01.edf -O $P/eegmmidb/1.0.0/S001/S001R02.edf
./bleeg bands S001R01.edf open.csv --channels O1,Oz,O2
./bleeg bands S001R02.edf closed.csv --channels O1,Oz,O2
```

Alpha power at the back of the head (Oz) is 233 µV² with open eyes and 2885 µV² with closed eyes. `./bleeg connect S001R02.edf net.svg --reference average` draws which
electrodes go together. [More examples](examples/README.md) · [all commands](docs/BLOOD.md#the-command-line)

## In your code

<details>
<summary><b>JavaScript</b>, in the browser or Node 20 and later</summary>

With the folder [`js/dist`](js/dist):

```js
import { open } from './dist/index.js';
const recording = await open(file);                                    // a File, Blob or bytes
const [o1] = await recording.samples({ channels: ['O1'], from: 30, to: 40, low: 0.5, high: 40, notch: 50 });
const erp = await recording.average({ events: 'T1', reference: 'average', low: 1, high: 30 });
const clean = await recording.deidentify({ removeNotes: true });        // a Blob without the person
```

[Everything it can do](docs/API.md)
</details>

<details>
<summary><b>Python</b> 3.10 and later, also to hand data over to MNE</summary>

```
pip install "bleeg @ git+https://github.com/alexanderclemen/bleeg#subdirectory=python"
```
```python
import bleeg
rec = bleeg.open("S001R04.edf")
erp = rec.average("T1", reference="average", low=1, high=30)            # erp.mean is a NumPy array
raw = rec.to_mne()                                                      # needs MNE
```

[Everything it can do](python/README.md)
</details>

<details>
<summary><b>The viewer in a web page</b> of your own</summary>

```html
<script src="viewer.script.js"></script>
<eeg-viewer src="night.edf" style="height: 90vh"></eeg-viewer>
```

[More on the viewer](docs/API.md#viewer)
</details>

## Good to know

- **The average reference is the mean of all head electrodes**, whichever ones you show. In the viewer it is the mean of the ticked ones, so untick a bad channel there.
- **De-identifying leaves some things in:** the time of day, annotations unless you remove them, channel names and filter texts. Look at them before you share a file.
- **Filters run forwards and backwards**, so waves don't shift in time. A cutoff therefore halves the signal.
- **There is no source localisation**, on purpose. [Why, and the limits of each analysis](docs/COMPARED.md#limits).

[More of this](docs/DETAILS.md), on channel names, iEEG, MEG, days of recording and pauses.

## Next to MNE

Filters and spectra of an hour take a bit less than half of MNE's time, averages about a sixth. Loading a long file and ICA are about equal. MNE does far more analysis and has
years of use behind it. Results were compared with MNE, SciPy, R, pyedflib or edfio: [what agrees, how closely, and what differs](docs/COMPARED.md).

The viewer was tried in Chromium only, the Python package on Linux only.

MIT, see [LICENSE](LICENSE) and [NOTICE](NOTICE). The seizures, also the one in the viewer, are from the [CHB-MIT Scalp EEG Database](https://physionet.org/content/chbmit/1.0.0/) and the connections from the
[EEG Motor Movement/Imagery Dataset](https://physionet.org/content/eegmmidb/1.0.0/) (PhysioNet, ODC-BY 1.0). [Where all other recordings come from](examples/gallery/README.md#where-the-recordings-come-from).
