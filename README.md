<h1 align="center"><img src="docs/banner.png" alt="bleeg: a head with electrodes sends eight brain waves into a drop of blood"></h1>

<p align="center"><b>Bleeg is blood and EEG: an EEG library and viewer, written in <a href="https://github.com/anomalyco/blood">Blood</a>.</b></p>

<p align="center">
<a href="#use-it">Use it</a> ·
<a href="examples/gallery/README.md">Ten worked examples</a> ·
<a href="docs/BLOOD.md">Command line and Blood</a> ·
<a href="docs/API.md">JavaScript and the viewer</a> ·
<a href="python/README.md">Python</a> ·
<a href="docs/COMPARED.md">Next to MNE</a>
</p>

Read, show, filter, analyse, convert and de-identify EEG recordings (EDF, EDF+, BDF, BrainVision and EEGLAB) and MEG recordings (FIF and CTF, all but de-identifying) in the browser, from the
command line, in Node and from Blood. None of it needs Python, though there is a Python package for those who work there. The analyses are power spectra, epochs and averages, t-tests, analysis of variance, cluster tests, effect sizes, head maps, time-frequency maps and ICA. Recordings from inside the skull (iEEG) have montages along each electrode and high gamma power. The project is
laid out like [3Bloodicom](https://github.com/threebdev/3Bloodicom), which does this for DICOM.

<picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/viewer-dark.png">
<img src="docs/viewer.png" alt="Twenty channels of the made-up example, eyes closing at 30 seconds">
</picture>

*The built-in example. It is made up; no person was measured.*

**Not for diagnosis.** This is not a medical device. bleeg is young and Blood is pre-alpha, so check results that matter with another tool.

## Use it

**Just look at a recording:** download [`js/dist/eeg-viewer.html`](js/dist/eeg-viewer.html) and open it. Nothing to install, and files stay on
your computer. Open the three files of a BrainVision recording together, an EEGLAB `.set` together with its `.fdt` if it has one, and drop the folder (.ds) of a CTF recording. "Analyse" has spectra, averages and ICA.

**From the command line**, on Linux (x86-64, such as Ubuntu 22.04 or later): one file of 1.7 MB, nothing to install. On other systems [build it](docs/BLOOD.md#building).

```
curl -o bleeg https://raw.githubusercontent.com/alexanderclemen/bleeg/main/cli/dist/bleeg-linux-x86_64
chmod +x bleeg
```

Two one-minute recordings of one person, with open and with closed eyes:

```
P=https://physionet-open.s3.amazonaws.com
curl -O $P/eegmmidb/1.0.0/S001/S001R01.edf -O $P/eegmmidb/1.0.0/S001/S001R02.edf
./bleeg bands S001R01.edf open.csv --channels O1,Oz,O2
./bleeg bands S001R02.edf closed.csv --channels O1,Oz,O2
```

Alpha power at Oz is 233 µV² with open eyes and 2885 µV² with closed eyes. [More examples with their numbers](examples/README.md) show a night by sleep
stage, an averaged response to tones, and taking blinks out.

For days of recording, `measures` writes down what the brain does piece by piece, and `foretell` tests whether that would have foretold seizures
([how](docs/BLOOD.md#days-of-recording)):

```
./bleeg measures days.edf days.csv --length 60 --every 600
./bleeg foretell days.csv risk.csv --seizures seizures.csv
```

**In JavaScript**, with the folder [`js/dist`](js/dist), in the browser or Node 20 and later:

```js
import { open } from './dist/index.js';
const recording = await open(file);                                    // a File, Blob or bytes
const [o1] = await recording.samples({ channels: ['O1'], from: 30, to: 40, low: 0.5, high: 40, notch: 50 });
const erp = await recording.average({ events: 'T1', reference: 'average', low: 1, high: 30 });
const clean = await recording.deidentify({ removeNotes: true });        // a Blob without the person
```

**In Python** 3.10 and later, if you like, for example to hand data over to MNE:

```
pip install "bleeg @ git+https://github.com/alexanderclemen/bleeg#subdirectory=python"
```
```python
import bleeg
rec = bleeg.open("S001R04.edf")
erp = rec.average("T1", reference="average", low=1, high=30)            # erp.mean is a NumPy array
raw = rec.to_mne()                                                      # needs MNE
```

**In a web page:** `<script src="viewer.script.js"></script>` and `<eeg-viewer src="night.edf" style="height: 90vh"></eeg-viewer>`.

<picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/ica-dark.png">
<img src="docs/ica.png" alt="ICA in the viewer: component 2 has a forehead map and is ticked as a blink">
</picture>

*ICA of subject 1, run 4 of the [EEG Motor Movement/Imagery Dataset](https://physionet.org/content/eegmmidb/1.0.0/) (Schalk et al. 2004; Goldberger et
al. 2000, PhysioNet), [ODC-BY 1.0](https://opendatacommons.org/licenses/by/1-0/). The viewer proposes component 2 as blinks.*

## What it can show

| | |
|---|---|
| [![Response to wrong and right presses](examples/gallery/figures/errors.svg)](examples/gallery/README.md#noticing-a-mistake) | [![Response to target letters and others](examples/gallery/figures/oddball.svg)](examples/gallery/README.md#a-letter-that-matters) |
| **Noticing a mistake**, within 100 ms of a wrong press. 27 people | **A letter that matters** among others that don't. 30 people |
| [![A head from above whose colours change through a seizure](examples/gallery/figures/seizure-moving.gif)](examples/gallery/README.md#a-seizure-from-far-away) | [![Spectra of three stages of sleep](examples/gallery/figures/mice.svg)](examples/gallery/README.md#how-a-mouse-sleeps) |
| **A seizure spreading over the head.** [Download the page](examples/gallery/figures/seizure-moving.html) to move through this one and 21 others by hand | **How a mouse sleeps.** 9 mice |
| [![High gamma power after a picture appears](examples/gallery/figures/looking.svg)](examples/gallery/README.md#seeing-from-inside-the-skull) | [![All frequencies over time around the start of a seizure](docs/timefreq.svg)](docs/BLOOD.md#the-command-line) |
| **Seeing, from inside the skull.** 9 people | **All frequencies of a seizure over time.** 1 child, mean of 23 channels |

All [ten worked examples](examples/gallery/README.md) use public recordings and come with their scripts, from ageing to flickering lights.

## Good to know

- **Filters run forwards and backwards**, so waves don't shift in time. A cutoff therefore halves the signal; one pass would leave 71 %.
- **The average reference is the mean of all head electrodes of the recording**, whichever ones you show. In the viewer it is the mean of the ticked ones, so
  untick a bad channel there. Elsewhere name it with `--bad` or `bad`.
- **Head electrodes are recognised by name:** the 10-20, 10-10 and 10-5 systems, and caps numbered A1 to D32 (BioSemi) or E1 to E128 (EGI). Without a unit,
  such a channel is taken to be in µV. `bleeg info` shows what each channel was taken for.
- **Contacts inside the skull are recognised by name too**, as rows such as LAH1 to LAH10 or B'1 to B'12. They have an average of their own, a montage of
  neighbours along each electrode (`--montage shafts`), and `--power 70:150` gives high gamma over time in dB. [How it is told apart, and when it fails](docs/COMPARED.md#limits).
- **MEG** is read from FIF files (Elekta, MEGIN, and whatever MNE wrote) and CTF folders, in fT and fT/cm. The codes on the trigger channel become annotations named by their number,
  channels that the file marks as bad stay out unless you name them, and `mag`, `grad` and `eeg` stand for all good channels of a kind. `--projections` takes out the outside noise that a FIF file
  describes; the viewer does so by itself and says it. [What this can't do](docs/COMPARED.md#limits).
- **Days of recording** go through `bleeg measures`, which writes 58 numbers per channel and 57 for all together, for every piece, about rhythms, spikes, ripples and how lines go together, and
  goes on where it stopped. [What it measures](docs/BLOOD.md#days-of-recording).
- **Interrupted recordings** (EDF+D, breaks in BrainVision, EEGLAB, FIF and CTF) are read with their pauses. All times count recorded signal only. No filter, spectrum
  segment or epoch runs across a pause.
- **De-identifying** (EDF and BDF only) clears patient, staff, equipment and date in the header, keeps the time of day, and drops anything behind the last record. Annotations stay unless you remove
  them. Channel names and filter texts always stay, so look at them before you share a file.
- **There is no source localisation**, on purpose. [Why, what else is missing, and the limits of each analysis](docs/COMPARED.md#limits).

## Speed, and next to MNE

![Time for five jobs on a one-hour recording: bleeg next to MNE, pyedflib and edfio](docs/speed.svg)

Filters and spectra of an hour take a bit less than half of MNE's time, averages about a sixth. Loading a long file and ICA are about equal. The command line is ready in
18 ms, where MNE needs one to two seconds to start.
MNE does far more analysis and has years of use behind it. [All numbers and what each tool can do](docs/COMPARED.md).

## Checked against

Samples, filters, references, spectra, epochs, averages, statistics and electrode places were compared with MNE, SciPy, R, pyedflib or edfio.
[What agrees, how closely, and what differs](docs/COMPARED.md#same-numbers), and [how to repeat it](docs/BLOOD.md#tests). The viewer was tried in Chromium
only, the Python package on Linux only.

MIT, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
