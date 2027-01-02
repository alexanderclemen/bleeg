# A whole study in one go

`bleeg study` takes a recipe and the recordings of many people. It cleans and averages every person by the same steps, tests over the people, and writes a page with the pictures. The recordings stay as they are.

```
bleeg study words.txt results recordings/
```

`recordings/` is a folder, searched with the folders in it, or name the files one after the other. Each person has one recording. In the folder `results` you find:

| | |
|---|---|
| `study.html` | the page: means over people, the test, maps of the head, who was left out and why, and the recipe |
| `results.csv` | the test, a row for each place and window |
| `pairs.csv` | with three or more conditions: which of them differ, a row for every two |
| `measures.csv` | a row for each person, condition, place and window, for R or SPSS, with the peak if the recipe asks for it |
| `people.csv` | trials kept and dropped, trials without a right answer, time to the answer, electrodes that were made up |
| `clusters.csv` | with `clusters`: the search over all channels and moments |
| `people/` | everybody's averages, as `bleeg average` writes them |

## A recipe

A recipe is a text file with a step on each line. This is [the one](../examples/studies/words.txt) for a public study, in which people read pairs of words that go together or don't:

```
low 0.1
high 30
reference TP9+TP10
repair
eyes regression
eog VEOG L-FP2, HEOG R-HEOG L
condition unrelated = 221, 222 then 201 not 202     # right is 201, wrong is 202
condition related = 211, 212 then 201 not 202
answer 0.2:1.5
before 0.2
after 0.8
reject 150
least 15
region centre = Cz, CPz, Pz
window N400 = 0.3:0.5 negative
clusters
```

`bleeg notes FILE` lists the events of a recording, whose names the conditions need.

| Line | |
|---|---|
| `condition NAME = A, B` | the events of a condition |
| `... then RIGHT not WRONG` | take only trials that a right answer follows. The first of these answers counts |
| `answer 0.2:1.5` | the seconds after the event in which an answer counts; otherwise 0.1 to 2 |
| `window NAME = 0.3:0.5` | the seconds that are averaged and tested; with `negative` or `positive` behind them the peak is measured too |
| `region NAME = Cz, Pz` | electrodes that are averaged; without a region every channel is tested by itself |
| `low`, `high`, `notch`, `reference`, `channels`, `before`, `after`, `baseline`, `reject` | as the options of [`average`](BLOOD.md#the-command-line) |
| `eyes regression` | take blinks and eye movements out with the channels that show the eyes, after Gratton, Coles and Donchin |
| `eyes ica` | take out the independent components that go with the eyes |
| `eog VEOG, HEOG` | the channels that show the eyes, if their names don't say EOG. A difference such as `VEOG-Fp2` works too |
| `repair` | make up electrodes that look broken from the others |
| `bad PERSON = Cz, Pz` | electrodes that you know are broken |
| `skip PERSON` | leave somebody out |
| `least 10` | people with fewer trials than this in a condition are left out |
| `clusters` | search all channels and moments as well; `permutations` and `seed` as in `group` |

What stands behind `#` is a remark. People have the names of their files, or of the BIDS standard (`sub-01`).

## Marking trials by eye

Open a recording in the [viewer](https://alexanderclemen.github.io/bleeg/js/dist/eeg-viewer.html), press **Mark bad** and drag over what is bad, or hold Shift and drag. **Save marks** gives a small table, `NAME_bad.tsv`. Put it beside the recording: `study` and all other commands then drop the trials that touch a mark, and so does Python. To go on marking, open the recording and its table together.

## What to know

- **Two conditions** are compared by a paired t-test, one condition is tested against 0, and three or more by an analysis of variance with the correction of Greenhouse and Geisser. That says only that they differ, not which ones.
- **Which conditions differ** is under the test on the page and in `pairs.csv`: with three or more, every two are compared by a paired t-test. `p_holm` is corrected after Holm for the number of pairs in one place and window, so look at this one and not at `p`. It stands by itself and doesn't need a small p of the analysis of variance first. The intervals and d are those of each pair alone.
- `clusters` takes one or two conditions. No p is corrected for the number of windows and places.
- **Choose windows and places before you look at the data**, or the effect comes out too large.
- **The peak** is the lowest or highest point inside the window that is lower or higher than its neighbours. Where the curve only rises or falls through the window there is none, and the cell stays empty.
- **Regression** uses the same factors for blinks and eye movements; the original method has factors of its own for each. They are learned from the trials after the mean of each condition is taken away. Brain waves that reach the eye channels are lost in part.
- **Order:** broken electrodes stay out of everything, eyes are taken out, broken electrodes are made up, then come the reference, the filters and the trials.
- **Who is left out:** people whose recording can't be used, who have too few trials, or of whose electrodes more than a quarter are broken. An electrode that came loose for a while isn't noticed by `repair`, which looks at half of the time or more; `reject` and marks made by eye catch it.

## Checked

[`compare_study.py`](../tests/compare_study.py) repeats the study for six people with MNE, SciPy and NumPy, with regression and without anything about the eyes. The same trials are left, averages agree to 0.0001 µV, and t and p to one part in a million. In one person an electrode came loose and jumped by 400 mV; its averages agree to 0.001 µV, because bleeg filters each trial with 30 seconds around it and not with the whole recording.

The same script cuts one of the two conditions in two and compares the pairs of the three with SciPy: t, intervals, p and `p_holm` agree to 14 digits.

In 29 of the 30 people that we tried, unrelated words are 6.7 µV more negative from 0.3 to 0.5 s with regression (95 % 5.5 to 7.9) and 7.7 µV with ICA (6.3 to 9.1). The thirtieth has almost no right answers and is left out.

*Data: PURSUE N400 Word Processing, Couperus, Bukach and Reed, [OpenNeuro ds007052](https://doi.org/10.18112/openneuro.ds007052.v1.1.2), CC0.*
