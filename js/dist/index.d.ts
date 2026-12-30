// Types for the library. Kept by hand; checked with `tsc` against js/test/types.ts.

export type ErrorCode = 'not-edf' | 'cut-short' | 'bad-header' | 'interrupted' | 'no-data' | 'bad-window' | 'too-small' | 'no-such-channel' | 'no-signals' | 'not-found' | 'no-memory' | 'engine';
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
export interface Channel { readonly index: number; readonly label: string; readonly unit: string; /** What the recorder had filtered. */ readonly filters: string; readonly kind: Kind; /** Samples per second. */ readonly rate: number; }
/** A channel, its index from 0, or its name. "O1" also finds "EEG O1-Ref". */
export type Which = Channel | number | string;
export interface Filters {
  /** Remove what is slower or faster than this, in Hz. 0 is off. */
  low?: number; high?: number;
  /** Remove mains hum: 50 or 60. 0 is off. */
  notch?: number;
  /** Subtract the average of the chosen head electrodes. */
  average?: boolean;
}
export interface Window extends Filters { /** Default: every signal. */ channels?: readonly Which[]; /** Seconds from the first sample. */ from?: number; to?: number; }
export interface Samples { label: string; unit: string; rate: number; /** Time of the first value in seconds. */ start: number; values: Float64Array; }
export interface Line { channel: Channel; pairs: boolean; /** Seconds from the window's start to the first value. */ start: number; /** Seconds per value, or per pair. */ step: number; values: Float32Array; }
export interface Note { at: number; lasts: number; text: string; }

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
  /** Samples from one time up to, not including, another; voltages in microvolts. */
  samples(window?: Window): Promise<Samples[]>;
  /** Lines for painting: plain samples, or with `pairs` the lowest and highest value of each column of pixels. */
  lines(window: Window & { from: number; to: number; columns: number }): Promise<{ electrodes: number; lines: Line[] }>;
  /** All annotations. `found` hears of them piece by piece and may return false to stop. */
  notes(found?: (all: Note[]) => boolean | void): Promise<Note[]>;
  /** A page of traces as SVG. `scale` is microvolts per row. */
  toSVG(page?: Window & { width?: number; row?: number; scale?: number; negativeUp?: boolean }): Promise<string>;
  /** A copy without patient, staff, equipment and date in the header. Annotations stay unless `removeNotes`. */
  deidentify(how?: { keepDate?: boolean; removeNotes?: boolean }): Promise<Blob>;
}
