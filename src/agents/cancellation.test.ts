import { describe, it, expect } from 'vitest';
import { registerRun, cancelRun, unregisterRun, raceCancel, throwIfCancelled, ReviewCancelledError } from './cancellation';

describe('review cancellation', () => {
  it('rejects a pending phase as soon as the run is cancelled', async () => {
    const signal = registerRun('c1');
    const slow = new Promise<string>((r) => setTimeout(() => r('done'), 5000));
    const raced = raceCancel(signal, slow);
    expect(cancelRun('c1')).toBe(true);
    await expect(raced).rejects.toBeInstanceOf(ReviewCancelledError);
    unregisterRun('c1');
  });

  it('passes through the result when not cancelled', async () => {
    const signal = registerRun('c2');
    await expect(raceCancel(signal, Promise.resolve(42))).resolves.toBe(42);
    expect(() => throwIfCancelled(signal)).not.toThrow();
    unregisterRun('c2');
  });

  it('reports false when there is no live run', () => {
    expect(cancelRun('nope')).toBe(false);
  });
});
