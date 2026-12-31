# Three real recordings

The viewer offers them on its start page, and the command line and the libraries read them like any other file. They are shortened copies of public recordings.
**They are not under bleeg's MIT licence; each keeps its own.**

| File | What it holds | Source | Licence |
|---|---|---|---|
| [`words.edf`](words.edf) | One person reads 120 pairs of words. In half of them the second word doesn't fit the first. 6 minutes, 21 channels | [PURSUE N400 Word Processing](https://doi.org/10.18112/openneuro.ds007052.v1.1.2), Couperus, Bukach and Reed, OpenNeuro ds007052, sub-1010 | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [`seizure.edf`](seizure.edf) | An epileptic seizure of 115 seconds, with 30 seconds before it. 3 minutes, 18 channels | [CHB-MIT Scalp EEG Database](https://doi.org/10.13026/C2K01R), Guttag 2010; Shoeb 2009, PhD thesis, MIT; PhysioNet, chb05_06 | [ODC-BY 1.0](https://opendatacommons.org/licenses/by/1-0/) |
| [`sleep.edf`](sleep.edf) | From awake to the first REM sleep, with the stages that an expert saw. 109 minutes, 3 channels | [Sleep-EDF Database Expanded](https://physionet.org/content/sleep-edfx/1.0.0/), Kemp et al. 2000, IEEE-BME 47(9):1185-1194; PhysioNet, SC4001E0 | [ODC-BY 1.0](https://opendatacommons.org/licenses/by/1-0/) |

## Words that fit and words that don't

```
bleeg compare words.edf n400.csv --events "Word that doesn't fit,Word that fits" --low 0.1 --high 30 --before 0.2 --after 0.8 --reject 150
```

From 0.3 seconds on the voltage is more negative after a word that doesn't fit, over most of the head (cluster test, p = 0.001). This is the N400. At CPz it is 7.3 µV from 0.3 to 0.5 seconds.
This person was chosen from the first 16 of the dataset because the difference is about the mean of these 16 (7.2 µV), not because it is the largest. The file doesn't say which words were shown.

## What was changed

- **All:** cut to the part that matters, and the header written anew: no name, sex, age or date. Annotations have plain names.
- **`words.edf`:** 19 electrodes and two eye channels of 32, 200 instead of 500 samples a second, without drifts below 0.05 Hz, measured against the mean of TP9 and TP10 behind the ears.
- **`seizure.edf`, `sleep.edf`:** the first 18 of 23 and the first 3 of 7 channels. Their samples are the stored numbers, unchanged.

[`make.py`](make.py) does all of it. These files are for trying things out, not for diagnosis.
