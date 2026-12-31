# Good to know

What bleeg does by itself, and what can trip you up. The limits of each analysis are in [bleeg next to MNE](COMPARED.md#limits).

- **Filters run forwards and backwards**, so waves don't shift in time. A cutoff therefore halves the signal; one pass would leave 71 %.
- **The average reference is the mean of all head electrodes of the recording**, whichever ones you show. In the viewer it is the mean of the ticked ones, so
  untick a bad channel there. Elsewhere name it with `--bad` or `bad`.
- **Head electrodes are recognised by name:** the 10-20, 10-10 and 10-5 systems, and caps numbered A1 to D32 (BioSemi) or E1 to E128 (EGI). Without a unit,
  such a channel is taken to be in µV. `bleeg info` shows what each channel was taken for.
- **Contacts inside the skull are recognised by name too**, as rows such as LAH1 to LAH10 or B'1 to B'12. They have an average of their own, a montage of
  neighbours along each electrode (`--montage shafts`), and `--power 70:150` gives high gamma over time in dB. [How it is told apart, and when it fails](COMPARED.md#limits).
- **MEG** is read from FIF files (Elekta, MEGIN, and whatever MNE wrote) and CTF folders, in fT and fT/cm. The codes on the trigger channel become annotations named by their number,
  channels that the file marks as bad stay out unless you name them, and `mag`, `grad` and `eeg` stand for all good channels of a kind. `--projections` takes out the outside noise that a FIF file
  describes; the viewer does so by itself and says it. [What this can't do](COMPARED.md#limits).
- **Events** come from the annotations of a file, or else from its trigger channel, such as BioSemi's Status, where they are named by their number. When a table with the events lies beside a recording named by the BIDS standard
  (`sub-01_task-x_events.tsv` for `sub-01_task-x_eeg.bdf`), they come from there instead, and bleeg says so. In the viewer open both files together. [What to know about both](COMPARED.md#limits).
- **Days of recording** go through `bleeg measures`, which writes 58 numbers per channel and 57 for all together, for every piece, about rhythms, spikes, ripples and how lines go together, and
  goes on where it stopped. [What it measures](BLOOD.md#days-of-recording).
- **Interrupted recordings** (EDF+D, breaks in BrainVision, EEGLAB, FIF and CTF) are read with their pauses. All times count recorded signal only. No filter, spectrum
  segment or epoch runs across a pause.
- **Stretches marked as bad**, by annotations that begin with "bad", stay out of epochs, spectra and ICA, as in MNE. Ask for all with `--keep-bad`, `skip_bad=False` or `skipBad: false`. An annotation that you name yourself, such as the word "bad" in an experiment, marks nothing.
- **Cleaned copies** of EDF and BDF keep their format and everything that wasn't changed. Of any other format but MEG they become BrainVision, three files that belong together.
- **De-identifying** (the header of EDF and BDF; other formats become a new BrainVision recording) clears patient, staff, equipment and date in the header, keeps the time of day, and drops anything behind the last record. Annotations stay unless you remove
  them. Channel names and filter texts always stay, so look at them before you share a file.
- **There is no source localisation**, on purpose. [Why, what else is missing, and the limits of each analysis](COMPARED.md#limits).
