/**
 * Cooperative cancellation for review runs.
 *
 * Each running review registers an AbortController. Cancelling aborts it, and the
 * pipeline stops waiting on its current phase (see raceCancel) and cleans up.
 * Work already in flight inside a phase (e.g. an LLM request) is abandoned and its
 * result discarded; it is not forcibly interrupted.
 */

export class ReviewCancelledError extends Error {
  constructor() {
    super('Review cancelled by user');
    this.name = 'ReviewCancelledError';
  }
}

const g = globalThis as unknown as { __reviewRuns?: Map<string, AbortController> };
const runs: Map<string, AbortController> = (g.__reviewRuns ??= new Map());

export function registerRun(reviewId: string): AbortSignal {
  const controller = new AbortController();
  runs.set(reviewId, controller);
  return controller.signal;
}

export function unregisterRun(reviewId: string): void {
  runs.delete(reviewId);
}

/** Returns true if a live run was found and signalled. */
export function cancelRun(reviewId: string): boolean {
  const controller = runs.get(reviewId);
  if (!controller) return false;
  controller.abort();
  return true;
}

export function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new ReviewCancelledError();
}

/** Resolve with `promise`, or reject immediately with ReviewCancelledError if the run is cancelled first. */
export function raceCancel<T>(signal: AbortSignal, promise: Promise<T>): Promise<T> {
  if (signal.aborted) {
    promise.catch(() => {}); // avoid an unhandled rejection from the abandoned work
    return Promise.reject(new ReviewCancelledError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new ReviewCancelledError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      }
    );
  });
}
