/**
 * Streams an answer, moving to the next model if one errors or stalls before its first token.
 */

const FIRST_TOKEN_TIMEOUT_MS = 15_000;
const IDLE_TIMEOUT_MS = 30_000;
const REMEMBER_MS = 5 * 60_000;

export type StreamModel = (modelName: string, signal: AbortSignal) => Promise<AsyncIterable<{ content: unknown }>>;

// The model that last answered is tried first, so a stalled one doesn't delay every question.
let lastGood: { name: string; at: number } | null = null;

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => (part?.type === 'text' ? part.text : '')).join('')
      : '';

export function streamAnswer(models: string[], open: StreamModel, clientSignal?: AbortSignal): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const cancelled = new AbortController();
  const preferred = lastGood && Date.now() - lastGood.at < REMEMBER_MS ? lastGood.name : null;
  const ordered = preferred ? [preferred, ...models.filter((m) => m !== preferred)] : models;

  return new ReadableStream({
    async start(controller) {
      const outer = clientSignal ? AbortSignal.any([clientSignal, cancelled.signal]) : cancelled.signal;
      let sent = false;

      for (const name of ordered) {
        if (outer.aborted || sent) break;
        const stalled = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const arm = (ms: number) => {
          clearTimeout(timer);
          timer = setTimeout(() => stalled.abort(new Error(`no response for ${ms}ms`)), ms);
        };
        const signal = AbortSignal.any([outer, stalled.signal]);
        // Not every client honours the signal, so waiting is also raced against it.
        const aborted = new Promise<never>((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
        aborted.catch(() => {});

        try {
          arm(FIRST_TOKEN_TIMEOUT_MS);
          const iterator = (await Promise.race([open(name, signal), aborted]))[Symbol.asyncIterator]();
          for (;;) {
            const next = await Promise.race([iterator.next(), aborted]);
            if (next.done) break;
            const text = textOf(next.value.content);
            if (!text || outer.aborted) continue;
            controller.enqueue(encoder.encode(text));
            sent = true;
            arm(IDLE_TIMEOUT_MS);
          }
          if (sent) lastGood = { name, at: Date.now() };
        } catch (err) {
          console.warn(`[Chat] Model ${name} failed:`, String((err as Error)?.message).slice(0, 160));
          if (sent && !outer.aborted) controller.enqueue(encoder.encode('\n\n[The answer was interrupted. Please try again.]'));
        } finally {
          clearTimeout(timer);
        }
      }

      if (cancelled.signal.aborted) return; // the reader is gone
      if (!sent && !outer.aborted) {
        controller.enqueue(encoder.encode('The AI model is not responding right now. Please try again in a moment.'));
      }
      controller.close();
    },
    cancel() {
      cancelled.abort();
    },
  });
}
