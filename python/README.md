# bleeg for Python

Read, filter, analyse, draw and de-identify EEG recordings (EDF, EDF+, BDF, BrainVision, Nihon Kohden, Persyst and EGI) and MEG recordings (FIF and CTF), NumPy arrays in and out. The work is done by the same
WebAssembly engine that [the JavaScript library](../README.md) uses, so both give the same numbers to the last bit.

**Not for diagnosis.** This is not a medical device, and it is young software.

## Install

Python 3.10 or newer. The package isn't on PyPI, so pip gets it from GitHub (this needs git):

```
pip install "bleeg @ git+https://github.com/alexanderclemen/bleeg#subdirectory=python"
```

NumPy and wasmtime come with it; nothing has to be compiled. To hand recordings to MNE, install `bleeg[mne] @ ...` instead.

## Start

`open_sample()` gives a made-up recording, so this runs as it is:

```python
import bleeg

rec = bleeg.open_sample()                # or bleeg.open("night.edf"), or bleeg.open("night.vhdr")
print(rec)                               # <EDF recording: 20 signals, 120 s, 01.01.26 10.00.00>
print([c.name for c in rec.signals])     # names, also .label .unit .rate .kind
print(rec.notes())                       # annotations: [Note(at=0.5, lasts=0.0, text='Eyes open'), ...]

s = rec.samples(["O1", "O2"], start=30, stop=40, low=0.5, high=40, notch=50)
print(s.data.shape)                      # (2, 2560), lines × samples in µV; also s.times, s.rate

closed = rec.spectrum("O1", during="Eyes closed").bands["alpha"]
opened = rec.spectrum("O1", during="Eyes open").bands["alpha"]
print(closed / opened)                   # [11.99533789]

with open("page.svg", "w", encoding="utf-8") as f:
    f.write(rec.svg(rec.montages["longitudinal"], start=25))
```

Every method takes `low`, `high`, `notch` (Hz) and `reference`: `"average"`, `"ears"`, or the names of electrodes. The average is that of all head
electrodes of the recording, also when you ask for a few channels. `bad=["T3"]` leaves channels out of it.

## Inside the skull

Contacts of depth electrodes, strips and grids are recognised by their names. They have an average of their own.

```py
rec = bleeg.open("ieeg.vhdr")
rec.channels[0].shaft                                                # "LAH" for LAH1
rec.samples(rec.montages["shafts"], notch=(50, 100, 150))            # every contact against the next one on its electrode
rec.average("picture", reference="average", bad=["LAH3"], power=(70, 150))     # high gamma over time, in dB
rec.spectrum().band(70, 150)                                         # its power as one number per line, in µV²
```

## MEG

```py
rec = bleeg.open("sub-01_meg.fif")                                    # or the folder of a CTF recording, "sub-01.ds"
rec.notes()                                                           # also the codes on the trigger channel, as texts: "5"
rec.average("5", ["mag", "grad"], projections=True, reject={"mag": 4000, "grad": 3000})      # in fT and fT/cm
mags = [c for c in rec.signals if c.kind == "mag" and not c.bad]
bleeg.topography(values, mags), bleeg.neighbours(mags)                # the channels know where they are
```

`projections` takes out the outside noise that the file describes. `rec.shielded` says that MaxShield was on: then run a Maxwell filter first.

## Following a story

How the brain follows the loudness of a sound, at every delay (a temporal response function):

```python
loud = bleeg.smooth(bleeg.loudness("story.wav", 256), 256, low=1, high=15)     # at the recording's 256 samples per second
brain = rec.samples(start=12.5, stop=12.5 + len(loud) / 256, low=1, high=15, reference="average").data
f = bleeg.follow(loud[::2], brain[:, ::2], 128)                                # 100 samples per second are enough
f.times, f.weights, f.fit, f.p                                                 # delays, responses, and how well they predict
```

Give several signals, such as one with a peak at the start of each word, and each gets a response of its own. `bleeg follow` on the command line does all this from the files.

## Days of recording

`measures` goes through a recording piece by piece and tells for each what every line does and how lines go together. It is made for searching hundreds of
hours, for example for what comes before a seizure.

```python
m = rec.measures(length=20, every=60, saved="night.measures")     # 20 seconds of every minute; saved piece by piece
m.times, m["alpha_db"], m["alpha_coherence"]                      # pieces × lines, and one number per piece for what lines share
m.names, m.shared_names                                           # 58 measures of each line, 57 of all together
```

A run that stopped goes on where it was when you call it again with the same file. `length=60, every=600` looks at one minute out of ten, in a
tenth of the time. `pairs=True` keeps the values of every two lines. `bleeg.measures(array, rate)` takes one piece from anywhere.

`tangents=True` adds what helped win the [seizure prediction contest of Melbourne University](https://github.com/epilepsyecosystem/1stplace_notsorandomanymore):
every 20 seconds, how each line goes on from its own past and how its rhythms go together, as logarithms of matrices, so that differences between them can be added up.

[What each measure tells](../docs/BLOOD.md#days-of-recording). `bleeg measures` on the command line gives the same numbers.

## Does it foretell seizures?

```py
f = bleeg.foretell_seizures(m.each.reshape(len(m.times), -1), m.times, seizures, length=20, clock=22.5)      # seizures: [(start, end), ...] in seconds
f.auc, f.warned                          # 0.5 and 0.25 are a coin flip
f.chance, f.p                            # the same with random quiet hours in place of those before seizures
f.rivals                                 # {"recent": ..., "clock": ...}: what the last seizure and the time of day tell without any EEG
```

It learns from the past of one person only: after each seizure anew, to be used until the next. It needs two or more seizures that come long after the one before. On made-up
recordings without any sign it found one in 3.5 % of 1,000 cases, where 5 % are allowed. `bleeg.score_forecast(risk, happened)` scores any forecast you already have, day by day for example.
For several people compare their `auc` with 0.5, by `bleeg.t_test`. Research only: this is no warning device.

## Without blinks

```python
ica = rec.ica()                          # independent components of the head electrodes
print(ica.blinks.found)                  # [1], counted from 0
clean = dict(without=(ica, ica.blinks.found))
rec.samples("Fp1", **clean)              # also spectrum, epochs, average, svg and to_mne
```

Look at the components before you trust the choice: `ica.mixing[:, k]` is the map of component k, and `bleeg.topography(ica.mixing[:, 1], names)` with
`names = [rec.channels[i].name for i in ica.channels]` draws it. `ica.settled` is False when the search ended before the components stood still. That
happens with this made-up recording, because its noise has no components to find; its blink is found all the same.

## Epochs, averages and tests

```python
a = rec.epochs("Eyes open", before=0.2, after=0.3)       # .data is epochs × lines × samples, .dropped says why some are missing
erp = rec.average("Eyes open", before=0.2, after=0.3)    # .mean and .error, lines × samples
```

```python
words = rec.trials("Eyes open", (0.1, 0.3), ["O1", "O2"])   # one row per event: the mean from 0.1 to 0.3 s
words.to_csv("person1.csv", "person 1")                     # for mixed models in R; words.rows() is for pandas
```

With epochs of two conditions, `bleeg.t_test(a.data, b.data)` tests every value and `bleeg.fdr(p)` adjusts for their number.
`bleeg.cluster_test(a.data, b.data, neighbours=bleeg.neighbours(names))` is the cluster permutation test, and
`bleeg.effect_size(a.data, b.data)` tells how large the differences are (Cohen's d, with intervals).

Three or more conditions, or groups of people, need an analysis of variance. It takes a list with one array per group, people × conditions × lines × samples:

```python
import numpy as np
young, old = np.random.default_rng(1).normal(size=(2, 12, 2, 4, 50))        # averages of 12 people each, in 2 conditions
effects = bleeg.anova([young, old], within={"word": 2})                     # "group", "word" and "group:word"
effects["group:word"].p                                                     # 4 × 50; also .f, .eta and .p_corrected
bleeg.anova_cluster_test([young, old], within={"word": 2}, effect="group:word").clusters
```

Without `within`, the arrays are people (or epochs) × lines × samples. These and `bleeg.spectrum(array, rate)` take
arrays from anywhere. MNE's are in volts, so for a spectrum in µV²: `bleeg.spectrum(raw.get_data() * 1e6, raw.info["sfreq"])`.

## Good to know

- **Copies:** `rec.save("clean.vhdr", without=(ica, ica.blinks.found))` writes any recording but MEG as BrainVision, with the options of `samples`.
- **Stretches marked as bad** by annotations that begin with "bad" stay out of epochs, spectra and ICA, unless you give `skip_bad=False`.
- **BrainVision** is three files. Open the header (`.vhdr`) by its path; the samples and markers have to lie beside it under the names that the header
  gives. Without the marker file there is a warning, and no annotations and no date.
- **Events** come from the annotations of a file, or else from its trigger channel (BioSemi's Status), as texts: "5". A table named by the BIDS standard beside the
  recording (`sub-01_task-x_events.tsv` for `sub-01_task-x_eeg.bdf`) goes before both; `rec.events` is then its name. `bleeg.open(path, events=False)` leaves it alone.
- **One call, one sample rate.** `{rate: rec.samples(lines) for rate, lines in rec.by_rate().items()}` reads a recording that has several.
- **Interrupted recordings** count recorded time, without the pauses. `rec.pauses` lists them and `rec.elapsed(t)` gives the time that had really
  passed. Filters, spectra and epochs never reach across a pause. A BrainVision file may not tell how long one was; then `lasts` is NaN.
- **MNE:** `rec.to_mne()` gives a `RawArray` in volts with channel types, annotations and date. MNE isn't told about filters or a new reference,
  and the start time is given as UTC, because EDF doesn't name a time zone.
- **De-identified copies:** `rec.deidentify("shared.edf", remove_notes=True)`, for EDF and BDF only. Channel names stay, so look at them.
- **Errors** about a recording are `bleeg.EegError` with a `code`; wrong arguments are the usual `ValueError` and `TypeError`.
- **Memory:** WebAssembly has at most 4 GB. When a filter or an ICA would need more, the error says so; take a shorter part or fewer channels.
- The compiled engine is kept in your user cache (`~/.cache/bleeg` on Linux), which makes the next start faster.

Tested on Linux with Python 3.10 and 3.13, against MNE and against the JavaScript library. In a clone of the repository:
`pip install -e "python[mne,test]"`, then `pytest python/tests`.
