// Types for the library. Kept by hand; checked with `tsc` against js/test/types.ts.

export type ErrorCode = 'not-edf' | 'cut-short' | 'bad-header' | 'interrupted' | 'no-data' | 'bad-window' | 'too-small' | 'mixed-rates' | 'too-short' | 'no-such-channel' | 'no-signals' | 'not-found' | 'no-memory' | 'engine';
/** The only error that the library throws for a file it can't handle. `message` is fit to show to a person. */
export class EegError extends Error { readonly code: ErrorCode; }

/** Start the engine. `open` does this by itself. */
export function load(): Promise<void>;
/** Open a recording. Of a File or Blob only the parts that are needed are read. */
export function open(source: Blob | ArrayBuffer | ArrayBufferView): Promise<Recording>;
/** A made-up recording to try things with. No person was measured. */
export function openSample(): Promise<Recording>;

/** scalp: head electrode; bipolar: difference of two, made by the recorder; volts: ECG, EOG, EMG; other: not a voltage. */
export type Kind = 'scalp' | 'bipolar' | 'volts' | 'other' | 'notes';
export interface Channel { readonly index: number; readonly label: string; /** The electrode alone: "O1" for "EEG O1-Ref". */ readonly name: string; readonly unit: string; /** What the recorder had filtered. */ readonly filters: string; readonly kind: Kind; /** Samples per second. */ readonly rate: number; }
/** The difference of two electrodes. */
export interface Difference { readonly label: string; readonly name: string; readonly unit: string; readonly kind: 'bipolar'; readonly rate: number; readonly plus: Channel; readonly minus: Channel; }
/** A channel, a difference, a channel's index from 0, or a name. "O1" also finds "EEG O1-Ref", and "Fp1-F7" is a difference unless a channel has that name. */
export type Which = Channel | Difference | number | string;
export interface Filters {
  /** Remove what is slower or faster than this, in Hz. 0 is off. */
  low?: number; high?: number;
  /** Remove mains hum: 50 or 60. 0 is off. */
  notch?: number;
  /** Measure the head electrodes against the average of those chosen, both ears, or the mean of these electrodes. Differences don't change. */
  reference?: 'average' | 'ears' | string | Channel | readonly (string | number | Channel)[];
}
export interface Window extends Filters { /** Default: every signal. */ channels?: readonly Which[]; /** Seconds from the first sample. */ from?: number; to?: number; }
export interface Samples { label: string; unit: string; rate: number; /** Time of the first value in seconds. */ start: number; values: Float64Array; }
export interface Line { channel: Channel | Difference; pairs: boolean; /** Seconds from the window's start to the first value. */ start: number; /** Seconds per value, or per pair. */ step: number; values: Float32Array; }
export interface Note { at: number; lasts: number; text: string; }

export type Band = 'delta' | 'theta' | 'alpha' | 'beta' | 'gamma';
/** The edges of the bands in Hz. */
export const BANDS: Readonly<Record<Band, readonly [number, number]>>;
export interface Spectrum { label: string; unit: string; rate: number; /** How many segments were averaged. */ segments: number; hz: Float64Array; /** Per frequency, in µV²/Hz. */ power: Float64Array; /** In µV². */ bands: Record<Band, number>; }

export class Recording {
  private constructor();
  readonly format: 'EDF' | 'BDF';
  /** As written in the file: dd.mm.yy and hh.mm.ss. */
  readonly date: string; readonly time: string;
  readonly seconds: number;
  /** The file holds less than its header promises. */
  readonly cutShort: boolean;
  readonly channels: readonly Channel[];
  /** The channels that hold signals and not annotations. */
  readonly signals: readonly Channel[];
  /** Bipolar montages to give as `channels`; empty when the file doesn't have the electrodes. */
  readonly montages: { readonly longitudinal: readonly Difference[]; readonly transverse: readonly Difference[] };
  /** Both ear or mastoid electrodes, or none. */
  readonly ears: readonly Channel[];
  /** Samples from one time up to, not including, another; voltages in microvolts. */
  samples(window?: Window): Promise<Samples[]>;
  /** Lines for painting: plain samples, or with `pairs` the lowest and highest value of each column of pixels. */
  lines(window: Window & { from: number; to: number; columns: number }): Promise<{ electrodes: number; lines: Line[] }>;
  /** All annotations. `found` hears of them piece by piece and may return false to stop. */
  notes(found?: (all: Note[]) => boolean | void): Promise<Note[]>;
  /** When annotations with this text hold, as [start, end]: for their own length, or until the next annotation. */
  stretches(text: string, notes?: readonly Note[]): Promise<[number, number][]>;
  /** Power per frequency (Welch, Hamming window, half overlap), by default of every voltage and the whole recording. */
  spectrum(how?: Window & { /** Only while this annotation holds. */ during?: string; /** Annotations from elsewhere, such as a scoring file. */ notes?: readonly Note[]; /** Seconds, 4 by default. */ segment?: number }): Promise<Spectrum[]>;
  /** A page of traces as SVG. `scale` is microvolts per row. */
  toSVG(page?: Window & { width?: number; row?: number; scale?: number; negativeUp?: boolean }): Promise<string>;
  /** A copy without patient, staff, equipment and date in the header. Annotations stay unless `removeNotes`. */
  deidentify(how?: { keepDate?: boolean; removeNotes?: boolean }): Promise<Blob>;
}
