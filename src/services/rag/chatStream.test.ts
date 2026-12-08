import { describe, it, expect, vi } from 'vitest';
import { streamAnswer, type StreamModel } from './chatStream';

const answer = (text: string) => (async function* () { yield { content: text }; })();
const read = (stream: ReadableStream) => new Response(stream).text();

describe('streamAnswer', () => {
  it('moves on from a model that stalls or errors', async () => {
    vi.useFakeTimers();
    const open: StreamModel = async (name) => {
      if (name === 'stalls') return new Promise<never>(() => {});
      if (name === 'errors') throw new Error('503');
      return answer('hello');
    };
    const result = read(streamAnswer(['stalls', 'errors', 'works'], open));
    await vi.advanceTimersByTimeAsync(16_000);
    expect(await result).toBe('hello');
    vi.useRealTimers();
  });

  it('does not leak provider errors to the client', async () => {
    const out = await read(streamAnswer(['a'], async () => { throw new Error('key=secret-detail'); }));
    expect(out).toContain('not responding');
    expect(out).not.toContain('secret-detail');
  });
});
