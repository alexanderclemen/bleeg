import type { Recording, EegError } from './index.js';

/** `<eeg-viewer src="night.edf">`. Fires `eeg-open` with the recording and `eeg-error` with the error as `detail`. */
export class EegViewer extends HTMLElement {
  /** Show a File, a Blob, bytes or an opened recording. */
  open(source: Blob | ArrayBuffer | ArrayBufferView | Recording, name?: string): Promise<Recording | undefined>;
  /** Move the window to start at this many seconds. */
  goTo(seconds: number): void;
}
declare global {
  interface HTMLElementTagNameMap { 'eeg-viewer': EegViewer; }
  interface HTMLElementEventMap { 'eeg-open': CustomEvent<Recording>; 'eeg-error': CustomEvent<EegError>; }
}
