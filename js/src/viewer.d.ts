import type { Recording, EegError, Source } from './index.js';

/** `<eeg-viewer src="night.edf">`. Fires `eeg-open` with the recording and `eeg-error` with the error as `detail`. */
export class EegViewer extends HTMLElement {
  /** Show a File, a Blob, bytes, the files of a BrainVision or EEGLAB recording, or an opened recording. */
  open(source: Source | readonly Source[] | Recording, name?: string): Promise<Recording | undefined>;
  /** Move the window to start at this many seconds. */
  goTo(seconds: number): void;
}
declare global {
  interface HTMLElementTagNameMap { 'eeg-viewer': EegViewer; }
  interface HTMLElementEventMap { 'eeg-open': CustomEvent<Recording>; 'eeg-error': CustomEvent<EegError>; }
}
