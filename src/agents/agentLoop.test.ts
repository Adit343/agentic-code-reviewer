import { describe, it, expect, beforeEach } from 'vitest';
import { coolDown, healthyFirst, isStalledOrExhausted, resetModelHealth } from './modelHealth';

beforeEach(resetModelHealth);

describe('model health', () => {
  it('moves a failing model to the back until its cooldown ends', () => {
    coolDown('a', new Error('429 Too Many Requests'), 0);
    expect(healthyFirst(['a', 'b', 'c'], 1_000)).toEqual(['b', 'c', 'a']);
    expect(healthyFirst(['a', 'b', 'c'], 4 * 60_000)).toEqual(['a', 'b', 'c']);
  });

  it('treats quota errors and stalls as not worth retrying at once', () => {
    expect(isStalledOrExhausted(new Error('Model call timed out after 60s'))).toBe(true);
    expect(isStalledOrExhausted(new Error('You exceeded your current quota'))).toBe(true);
    expect(isStalledOrExhausted(new Error('503 overloaded'))).toBe(false);
  });
});
