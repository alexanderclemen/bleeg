// Types for the library. Kept by hand; checked with `tsc` against js/test/types.ts.

export type ErrorCode = 'not-edf' | 'cut-short' | 'bad-header' | 'interrupted' | 'no-data' | 'bad-window' | 'too-small' | 'mixed-rates' | 'bad-epoch' | 'no-places' | 'bad-map' | 'too-few' | 'bad-shape' | 'overlap' | 'flat' | 'not-signals' | 'odd-layout' | 'averages' | 'wrong-length' | 'not-markers' | 'only-edf' | 'bad-band' | 'no-raw' | 'odd-fif' | 'not-ctf' | 'odd-matlab' | 'not-eeglab' | 'not-events' | 'late-events' | 'not-sound' | 'mixed-parts' | 'odd-parts' | 'no-samples' | 'no-projections' | 'missing-file' | 'no-such-component' | 'too-short' | 'no-such-channel' | 'no-signals' | 'not-found' | 'no-memory' | 'engine';
/** The only error that the library throws for a file it can't handle. `message` is fit to show to a person. */
export class EegError extends Error { readonly code: ErrorCode; }

/** Start the engine. `open` does this by itself. */
export function load(): Promise<void>;
export type Source = Blob | ArrayBuffer | ArrayBufferView;
/** Open a recording. Of a File or Blob only the parts that are needed are read. A BrainVision recording is a list of its header (.vhdr), data (.eeg) and markers (.vmrk), in any order; an EEGLAB recording is its .set file, with the .fdt file if there is one; a Persyst recording is its .lay and .dat file, one by Nihon Kohden its .EEG with the .21E (names) and .LOG (events); a CTF (.ds) or EGI (.mff) recording is a list of the files in its folder, and a FIF recording that goes on in further files a list of these. */
export function open(source: Source | readonly Source[]): Promise<Recording>;
/** A made-up recording to try things with. No person was measured. */
export function openSample(): Promise<Recording>;

/** scalp: head electrode; contact: of a depth electrode, strip or grid inside the skull; bipolar: difference of two, made by the recorder; volts: ECG, EOG, EMG; mag, grad: magnetometer or gradiometer (MEG); other: not a voltage. */
export type Kind = 'scalp' | 'contact' | 'bipolar' | 'volts' | 'mag' | 'grad' | 'other' | 'notes';
/** Metres from the middle of the head: to the right, the front and up. */
export interface Place { x: number; y: number; z: number; }
export interface Channel { readonly index: number; readonly label: string; /** The electrode alone: "O1" for "EEG O1-Ref". */ readonly name: string; readonly unit: string; /** What the recorder had filtered. */ readonly filters: string; readonly kind: Kind; /** The electrode that a contact belongs to: "LAH" for LAH3. Empty for any other channel. */ readonly shaft: string; /** Samples per second. */ readonly rate: number; /** The file marks it as bad. Such channels only take part when they are named. */ readonly bad: boolean; /** Where the sensor of a MEG recording is. */ readonly place: Place | null; }
/** The difference of two electrodes. */
export interface Difference { readonly label: string; readonly name: string; readonly unit: string; readonly kind: 'bipolar'; readonly rate: number; readonly plus: Channel; readonly minus: Channel; }
/** A channel, a difference, a channel's index from 0, or a name. "O1" also finds "EEG O1-Ref", and "Fp1-F7" is a difference unless a channel has that name. In a list "mag", "grad" and "eeg" stand for all good channels of a kind of a MEG recording. */
export type Which = Channel | Difference | number | string;
export interface Filters {
  /** Remove what is slower or faster than this, in Hz. 0 is off. */
  low?: number; high?: number;
  /** Remove mains hum: 50 or 60, or up to eight frequencies such as [50, 100, 150]. 0 is off. */
  notch?: number | readonly number[];
  /** Channels to leave out of the average, and of the channels when none are named. */
  bad?: Which | readonly Which[];
  /** Measure the electrodes against the average of all of their kind (on the head, or inside the skull), both ears, or the mean of these electrodes. Differences don't change. */
  reference?: 'average' | 'ears' | string | Channel | readonly (string | number | Channel)[];
  /** Take out the patterns of outside noise that a MEG recording describes, see `Recording.projections`. */
  projections?: boolean;
  /** Leave components of an ICA out, before montage and filters: `{ ica, components: ica.blinks.found }`. */
  without?: { ica: Ica; components: readonly number[] };
}
/** Instead of the voltage, how strong these frequencies are from moment to moment, in dB of 1 µV²: [70, 150] is high gamma. The band is cut into parts of about 10 Hz that count the same. */
export interface Power { power?: readonly [number, number]; }
export interface Window extends Filters { /** Default: every signal. */ channels?: readonly Which[]; /** Seconds from the first sample. */ from?: number; to?: number; }
export interface Samples { label: string; unit: string; rate: number; /** Time of the first value in seconds. */ start: number; values: Float64Array; }
export interface Line { channel: Channel | Difference; pairs: boolean; /** Seconds from the window's start to the first value. */ start: number; /** Seconds per value, or per pair. */ step: number; values: Float32Array; }
export interface Note { at: number; lasts: number; text: string; }
/** A place where an interrupted recording (EDF+D) stood still. */
export interface Pause { /** Recorded time, like all times here: the seconds of signal before it. */ readonly at: number; /** Seconds that are missing. */ readonly lasts: number; }

export type Band = 'delta' | 'theta' | 'alpha' | 'beta' | 'gamma';
/** The edges of the bands in Hz. */
export const BANDS: Readonly<Record<Band, readonly [number, number]>>;
export interface Spectrum { label: string; unit: string; rate: number; /** How many segments were averaged. */ segments: number; hz: Float64Array; /** Per frequency, in µV²/Hz, or for MEG the square of fT or fT/cm; see `unit`. */ power: Float64Array; /** In µV²; NaN for a band above half the sample rate. */ bands: Record<Band, number>; }
/** The power of a spectrum from one frequency up to, not including, another, in µV²; NaN when it doesn't reach that far. */
export function bandPower(spectrum: Pick<Spectrum, 'hz' | 'power'>, low: number, high: number): number;

export interface EpochWindow extends Filters, Power, Marks {
  /** Default: every voltage. They have to share one sample rate. */
  channels?: readonly Which[];
  /** The text of the annotations to cut around; several texts are taken together. */
  events: string | readonly string[];
  /** Seconds before and after the event, 0.2 and 0.8. Both ends are included. */
  before?: number; after?: number;
  /** Its mean is taken away from every line: seconds from the event, both ends included. Default: [-before, 0]. */
  baseline?: readonly [number, number] | null;
  /** Drop an epoch in which a voltage varies by more than this from peak to peak, in µV. 0 is off. Each kind of MEG sensor needs its own limit, in fT and fT/cm: { mag: 4000, grad: 3000 }. */
  reject?: number | { eeg?: number; mag?: number; grad?: number };
  /** Annotations from elsewhere, such as a scoring file. */
  notes?: readonly Note[];
}
/** Annotations whose text begins with "bad" (BAD_muscle) mark stretches that stay out. */
export interface Marks { /** Default: true. With `false` these stretches are used as well. */ skipBad?: boolean; }
export interface EpochEvent { at: number; text: string; }
/** outside: past the recording's start or end; pause: across a pause of the recording; too-large: above `reject`; marked-bad: it touches a stretch that an annotation marks as bad. */
export interface DroppedEvent extends EpochEvent { why: 'outside' | 'too-large' | 'pause' | 'marked-bad'; }
export interface EpochLine { label: string; unit: string; }
export interface Epochs { lines: EpochLine[]; rate: number; /** Seconds from the event. */ times: Float64Array; count: number; /** epochs × lines × samples */ data: Float64Array; kept: EpochEvent[]; dropped: DroppedEvent[]; }
export interface Average { lines: EpochLine[]; rate: number; times: Float64Array; count: number; dropped: DroppedEvent[]; /** lines × samples; NaN when no epoch was left. */ mean: Float64Array; /** Standard error (n - 1), lines × samples; NaN with fewer than two epochs. */ error: Float64Array; }
/** How the components go along with channels that show the eyes or the heart. */
export interface Likeness { /** Labels of these channels; empty when there are none. */ against: string[]; /** Per component its strongest correlation, -1 to 1. */ scores: Float64Array; /** The components that look like it. */ found: number[]; }
/** A recording taken apart. Components are numbered from 0, those with the most power first. */
export interface Ica {
  /** The channels that took part: indices and labels. */
  channels: number[]; labels: string[]; reference: Filters['reference']; bad?: Filters['bad']; projections?: boolean;
  /** How many there are: fewer than channels when some follow from the others, as with an average reference. */
  components: number;
  /** Per channel, without filters. */ mean: Float64Array;
  /** Components × channels, row after row: a source is its row times (samples - mean), and varies by 1 over the fit. */ unmixing: Float64Array;
  /** Channels × components, row after row: µV per 1 of the source, so a column is a component's map. */ mixing: Float64Array;
  rounds: number;
  /** False when the search ended before the components stood still. */ settled: boolean;
  /** The fit took one sample out of so many. */ step: number;
  blinks: Likeness; heartbeats: Likeness;
}

export class Recording {
  private constructor();
  readonly format: 'EDF' | 'BDF' | 'BrainVision' | 'EEGLAB' | 'Nihon Kohden' | 'Persyst' | 'EGI' | 'FIF' | 'CTF';
  /** As written in the file: dd.mm.yy and hh.mm.ss. Empty when a BrainVision recording doesn't tell. */
  readonly date: string; readonly time: string;
  readonly seconds: number;
  /** What was opened, to open it once more elsewhere, such as in a worker. */
  readonly source: Blob | ArrayBuffer | ArrayBufferView;
  /** The file holds less than its header promises. */
  readonly cutShort: boolean;
  /** The name of a BrainVision recording's marker file when it wasn't given: then there are no annotations and no date. */
  readonly missing?: string;
  /** The names of the files that make up a FIF recording, and the next one when it wasn't given: then this is only the part before it. */
  readonly files?: readonly string[]; readonly continues?: string;
  /** Recorded with MaxShield, which distorts the signals until MaxFilter or the like has been at them. */
  readonly shielded: boolean;
  /** Patterns of outside noise that a MEG recording describes, to take out with `projections: true`; `channels` are indices, and with `done` the file is without them already. */
  readonly projections: readonly { readonly name: string; readonly channels: readonly number[]; readonly done: boolean }[];
  /** The channel whose codes mark the events of an EDF, BDF or MEG recording, such as BioSemi's Status. */
  readonly trigger?: Channel;
  /** The name of the table (BIDS `events.tsv`) from which the annotations come, if they do. */
  readonly events?: string;
  /** What the viewer's table of marks (`NAME_bad.tsv`) calls bad, if it was opened too. `notes()` has it as well. */
  readonly marks: readonly Note[];
  /** Why such a table that was given isn't used. */
  readonly unused?: string;
  readonly channels: readonly Channel[];
  /** The channels that hold signals and not annotations. */
  readonly signals: readonly Channel[];
  /** Bipolar montages to give as `channels`; empty when the file doesn't have the electrodes. */
  readonly montages: { readonly longitudinal: readonly Difference[]; readonly transverse: readonly Difference[]; /** Inside the skull: every contact against the next one on its electrode. More than 18 contacts are taken for a grid with rows of eight. */ readonly shafts: readonly Difference[] };
  /** Both ear or mastoid electrodes, or none. */
  readonly ears: readonly Channel[];
  /** Empty for a continuous recording. */
  readonly pauses: readonly Pause[];
  /** The continuous runs between the pauses as [start, end): in seconds, or with a sample rate in samples. */
  runs(rate?: number): [number, number][];
  /** Seconds that had really passed at this recorded time since the start time in the header, pauses included. After a pause of unknown length it is a guess, as if nothing was missing. */
  elapsed(seconds: number): number;
  /** Samples from one time up to, not including, another; voltages in microvolts, magnetometers in fT, gradiometers in fT/cm. */
  samples(window?: Window & Power): Promise<Samples[]>;
  /** Lines for painting: plain samples, or with `pairs` the lowest and highest value of each column of pixels. */
  lines(window: Window & { from: number; to: number; columns: number }): Promise<{ electrodes: number; lines: Line[] }>;
  /** All annotations, at the recorded time where their samples are. `found` hears of them piece by piece and may return false to stop. */
  notes(found?: (all: Note[]) => boolean | void): Promise<Note[]>;
  /** What annotations beginning with "bad" mark, of the file or of `notes`, as start and end one after the other. Those in `asked` don't count. */
  bad(notes?: readonly Note[], skip?: boolean, asked?: readonly string[]): Promise<Float64Array>;
  /** When annotations with this text hold, as [start, end]: for their own length, or until the next annotation. */
  stretches(text: string, notes?: readonly Note[]): Promise<[number, number][]>;
  /** Power per frequency (Welch, Hamming window, half overlap), by default of every voltage and the whole recording. */
  spectrum(how?: Window & Marks & { /** Only while this annotation holds. */ during?: string; /** Annotations from elsewhere, such as a scoring file. */ notes?: readonly Note[]; /** Seconds, 4 by default. */ segment?: number }): Promise<Spectrum[]>;
  /** The time around every annotation with one of these texts. */
  epochs(how: EpochWindow): Promise<Epochs>;
  /** The mean of those epochs (ERP). Only a part of them is in memory at a time. */
  average(how: EpochWindow): Promise<Average>;
  /** The mean of every line over `windows` of seconds from the event, both ends included, such as [[0.3, 0.5]]: one row per event, for mixed models in R and the like. */
  trials(how: EpochWindow & { windows: readonly [number, number] | readonly (readonly [number, number])[] }): Promise<Trials>;
  /**
   * Take the recording apart into independent components (FastICA), by default all head electrodes above 1 Hz, or without any the contacts inside the skull; of a MEG recording the magnetometers, or without any the gradiometers.
   * `eog` and `ecg` name channels that show the eyes and the heart; without them the names decide.
   */
  ica(how?: Window & Marks & { /** Annotations from elsewhere, for the stretches that they mark as bad. */ notes?: readonly Note[]; /** At most so many. */ components?: number; seed?: number; eog?: Which | readonly Which[]; ecg?: Which | readonly Which[] }): Promise<Ica>;
  /** A page of traces as SVG. `scale` is microvolts per row. */
  toSVG(page?: Window & { width?: number; row?: number; scale?: number; negativeUp?: boolean }): Promise<string>;
  /**
   * A copy as BrainVision with these channels, filters and reference, whatever format this has: header (.vhdr), samples (.eeg) and markers (.vmrk).
   * By default every channel but MEG sensors. `name` is that of the files without an ending; `dated: false` leaves out when it was recorded; `notes` go in place of its own annotations.
   */
  toBrainVision(how?: Window & Power & { name?: string; dated?: boolean; notes?: readonly Note[] }): Promise<File[]>;
  /** A copy without patient, staff, equipment and date in the header. Annotations stay unless `removeNotes`. EDF and BDF only. */
  deidentify(how?: { keepDate?: boolean; removeNotes?: boolean }): Promise<Blob>;
}

/** One event. Dropped ones keep their row, with NaN as `values`, so that the rows fit a list of trials from elsewhere. */
export interface Trial { /** From 1, in order of time. */ trial: number; text: string; at: number; dropped: 'outside' | 'pause' | 'too-large' | 'marked-bad' | null; /** One per column. */ values: Float64Array; }
export interface Trials {
  lines: { label: string; unit: string }[]; rate: number; windows: [number, number][];
  /** What `values` hold: the line, with several windows followed by the window, as in Cz_0.3_0.5. */ columns: string[];
  trials: Trial[];
  /** A table with a row per event. `recording` fills its first column, to tell persons apart when tables are joined. */ toCSV(recording?: string): string;
}

/** Where an electrode of the 10-20 or 10-10 system sits, in metres from the middle of the head: to the right, to the front, up. */
export function place(name: string): Promise<Place | null>;
/** Which electrodes are next to each other, as pairs of indices into `names`. Names without a place are in no pair. */
export function neighbours(names: readonly (string | Channel | Difference)[]): Promise<[number, number][]>;
export interface TopographyOptions {
  title?: string; unit?: string;
  /** signed: blue below 0, red above. power: one hue from light to dark. */
  kind?: 'signed' | 'power';
  /** The end of the colour scale, to make maps comparable: from -limit to limit, or for power from 0 to limit or from the first to the second. Default: what the electrodes reach. */
  limit?: number | readonly [number, number];
  /** Width in pixels, 320 by default. */
  size?: number;
}
/** A map of the head seen from above as SVG, from one value per electrode. NaN leaves an electrode out. */
export function topography(values: ArrayLike<number>, names: readonly (string | Channel | Difference)[], options?: TopographyOptions): Promise<string>;
/** `count` measurements (epochs or persons) with `size` values each, one measurement after the other. */
export interface Table { data: ArrayLike<number>; count: number; size: number; }
/** One entry per value. NaN where the value is the same in every measurement, so that there is no t. */
export interface Tests { t: Float64Array; /** Two-sided. */ p: Float64Array; /** Degrees of freedom. */ df: Float64Array; }
/** t-tests: `a` against 0, `a` and `b` as two groups after Welch, or as pairs. */
export function tTest(a: Table, b?: Table | null, how?: { paired?: boolean }): Promise<Tests>;
/** What `follow` finds. */
export interface Follow {
  /** For each line and each signal the response at every delay: what one standard deviation of the signal adds, in the unit of the line. */ weights: Float64Array[][];
  /** The delays in seconds. */ times: Float64Array;
  /** For every line the correlation of the prediction with parts that it wasn't learned from. */ fit: Float64Array;
  /** How often luck predicts any of the lines as well; NaN without permutations. */ p: Float64Array;
  /** How strongly the weights were held back, per sample. */ ridge: number; parts: number;
}
/**
 * How lines of samples follow signals such as the `loudness` of a story (temporal response functions): a ridge regression on the signals at every delay from
 * `before` (0.1) seconds ahead of them to `after` (0.5) behind. Each tenth of the time is predicted from the others, which also chooses the ridge. `spans` are
 * the stretches to use, as first sample and the one after the last. Filter both sides alike with `smooth`.
 */
export function follow(signals: ArrayLike<number> | readonly ArrayLike<number>[], lines: ArrayLike<number> | readonly ArrayLike<number>[], how: { rate: number; before?: number; after?: number; spans?: readonly (readonly [number, number])[]; ridge?: number; permutations?: number; seed?: number }): Promise<Follow>;
/** How loud a WAV file is, `rate` times in a second: the root mean square over 10 ms to the power of 0.6. */
export function loudness(sound: Blob | BufferSource, how: { rate: number; from?: number; seconds?: number }): Promise<Float64Array>;
/** Filter samples as those of a recording are filtered. */
export function smooth(samples: ArrayLike<number>, how: { rate: number; low?: number; high?: number; notch?: number }): Promise<Float64Array>;
/** p-values adjusted after Benjamini and Hochberg: compare them with the share of false alarms to allow. NaN doesn't count. */
export function fdr(p: ArrayLike<number>): Promise<Float64Array>;
/** Each with the interval that holds the true value with the probability `level`. NaN where the values never vary. */
export interface EffectSizes {
  /** The mean of `a` minus that of `b` or 0, in the unit of the data. */ difference: Float64Array; low: Float64Array; high: Float64Array;
  /** Cohen's d: over the standard deviation of the differences for pairs, over the pooled one for two groups. */ d: Float64Array; dLow: Float64Array; dHigh: Float64Array;
  /** d corrected for small groups after Hedges. */ g: Float64Array;
}
/** The cluster test without a threshold (threshold-free cluster enhancement): a score for every value, and a p of its own that holds for the whole map. */
export function tfce(a: Table, b?: Table | null, how?: Omit<ClusterOptions, 'threshold'>): Promise<{ t: Float64Array; score: Float64Array; p: Float64Array; permutations: number; exact: boolean }>;
/** How large the differences are that `tTest` tests. `level` is 0.95 by default. */
export function effectSize(a: Table, b?: Table | null, how?: { paired?: boolean; level?: number }): Promise<EffectSizes>;
/** One table per group of persons, or with factors within persons a list of tables per group: one per condition, the last factor changing fastest. */
export type Groups = readonly (Table | readonly Table[])[];
/** Up to two factors within persons, each with its number of levels, such as { word: 2, side: 3 }. */
export type Within = Readonly<Record<string, number>>;
export interface Anova {
  f: Float64Array; p: Float64Array; /** Of the effect and of the error. */ df: [number, number];
  /** Partial eta squared. */ eta: Float64Array;
  /** Greenhouse and Geisser's epsilon, 1 when the conditions vary alike. */ epsilon: Float64Array; /** p with both degrees of freedom times epsilon. */ pCorrected: Float64Array;
}
/** Analysis of variance for every value, with type III sums of squares. One entry per effect: `group`, the names in `within`, and their interactions, such as `group:word`. */
export function anova(groups: Groups, how?: { within?: Within }): Promise<Record<string, Anova>>;
/** The cluster permutation test of one effect of `anova`. `effect` can be left out when there is only one. `mass` is the sum of F. */
export function anovaClusterTest(groups: Groups, how?: Omit<ClusterOptions, 'paired'> & { within?: Within; effect?: string }): Promise<{ f: Float64Array; /** Heaviest first. */ clusters: Cluster[]; threshold: number; permutations: number; exact: boolean }>;
export interface Cluster {
  /** The sum of t (or F) over the members. */ mass: number;
  /** How often shuffled data had a cluster at least this heavy. */ p: number;
  /** Line numbers from 0. */ lines: number[];
  /** The first sample, and the one after the last. */ from: number; to: number;
  /** line * samples + sample, ascending. */ members: Uint32Array;
}
export interface ClusterOptions {
  /** The values of a measurement are lines × samples. 1 by default. */ lines?: number;
  /** Pairs of line numbers. Without them clusters grow only in time. */ neighbours?: readonly (readonly [number, number])[];
  /** The t from which values form clusters; by default the one with p = 0.05. */ threshold?: number;
  /** How many orders to compare, the measured one included: 1000 by default. */ permutations?: number;
  seed?: number; paired?: boolean;
}
/** The cluster permutation test after Maris and Oostenveld (2007), against 0, for two groups or for pairs. */
export function clusterTest(a: Table, b?: Table | null, how?: ClusterOptions): Promise<{ t: Float64Array; /** Heaviest first. */ clusters: Cluster[]; threshold: number; /** Orders compared. */ permutations: number; /** All possible orders were compared, so p isn't an estimate. */ exact: boolean }>;
