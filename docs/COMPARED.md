# bleeg next to MNE and other readers

Measured on 30 December 2026 with bleeg 0.1.0, MNE 1.13.2, pyedflib 0.1.42 and edfio 0.4.18 (Python 3.13, NumPy 2.6, SciPy 1.18) on a Linux
machine with four cores of a 2.1 GHz Xeon.

## Same numbers

On two recordings bleeg's samples equal MNE's to within rounding, and with the same Butterworth filters they differ by less than 0.0001 µV (50 s of 23
channels around a seizure, 20 s of 64 channels). References and bipolar montages agree to within rounding too
([`tests/compare_mne.py`](../tests/compare_mne.py)).

## Speed

![Four jobs on a one-hour recording with 23 channels](speed.svg)

*chb01_03 of the [CHB-MIT Scalp EEG Database](https://physionet.org/content/chbmit/1.0.0/): one hour, 23 channels, 256 Hz. Shorter is better.*

Milliseconds, the median of seven runs with the file in the disk cache:

| | bleeg | MNE | pyedflib | edfio |
|---|---:|---:|---:|---:|
| **One hour, 23 channels, 256 Hz** | | | | |
| ten seconds from the middle | 0.7 | 2.7 | 2.7 | 0.7 |
| the whole recording | 123 | 122 | 848 | 124 |
| the whole recording, filtered | 299 | 909 | | |
| start, filter ten seconds, save CSV | 17 | 1068 | | |
| **Two minutes, 64 channels, 160 Hz** | | | | |
| ten seconds from the middle | 1.0 | 6.2 | 5.3 | 1.3 |
| the whole recording | 2.8 | 11 | 55 | 7.6 |
| the whole recording, filtered | 13 | 80 | | |
| start, filter ten seconds, save CSV | 17 | 1202 | | |

What that means:

- **Filtering is three to six times as fast** as the same filters in MNE. MNE's own default, a long FIR filter, takes 617 ms for the hour and 58 ms
  for the two minutes, so against that bleeg is two to four times as fast.
- **Loading a long recording is no faster** than in MNE or edfio. On the short one it is.
- **Starting is where most of the difference is.** MNE spends about a second on being loaded. Inside a running notebook that second is gone.
- In the browser a page of ten filtered seconds takes about 4 ms to compute (the engine as WebAssembly, measured in Node).

A third file, a [22-hour sleep recording](https://physionet.org/content/sleep-edfx/1.0.0/), isn't in the table: its channels have different sample rates.
MNE brings them all to the highest one and bleeg keeps them as they are, so the two do different work.
The numbers for it, and all peaks of memory, are in [`bench/results.jsonl`](../bench/results.jsonl).

Repeat it with [`bench/compare.py`](../bench/compare.py). EDFbrowser and EEGLAB weren't measured: one is a desktop program and the other needs MATLAB.

## What each can do

| | bleeg | MNE | pyedflib | edfio |
|---|---|---|---|---|
| Read EDF, EDF+ and BDF | yes | yes | yes | yes |
| Open interrupted recordings (EDF+D) | no | yes | no | yes |
| Read other EEG formats | no | 30 readers | no | no |
| Band-pass, notch | yes | yes | no | no |
| Average, ear or any other reference; bipolar montages | yes | yes | no | no |
| Look at traces | in any browser, one 170 KB file | window from Python | no | no |
| Remove the patient | yes | yes | by hand | yes |
| Use it without Python | browser, Node, command line | no | no | no |
| Power spectrum, frequency bands | no | yes | no | no |
| Epochs, averages, evoked potentials | no | yes | no | no |
| Artefact removal (ICA) | no | yes | no | no |
| Source localisation, statistics | no | yes | no | no |
| Years of use in published research | no | yes | yes | some |

So today bleeg competes with MNE at opening, looking, filtering, converting and cleaning files. It doesn't compete at analysis.

## The gaps that matter most

1. **Interrupted EDF+D and BrainVision files**, so that more recordings open at all.
2. **Spectrum and band power**, the first thing most analyses need.
3. **Epochs and averages** around annotations.
4. **A Python package**, so that people can use bleeg next to MNE instead of having to choose.

ICA, source localisation and statistics are what MNE is best at. Handing clean data over to it is worth more than rebuilding them.
