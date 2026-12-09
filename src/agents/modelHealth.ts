/**
 * Remembers models that just failed, so every agent doesn't pay for the same dead model again.
 */

const g = globalThis as unknown as { __modelCooldowns?: Map<string, number> };
const cooldowns = (g.__modelCooldowns ??= new Map());

/** Failures that retrying the same model straight away is unlikely to fix. */
export const isStalledOrExhausted = (err: unknown) =>
  /429|quota|rate.?limit|resource.?exhausted|timed out/i.test(String((err as Error)?.message || err));

export function coolDown(model: string, err: unknown, now = Date.now()): void {
  const message = String((err as Error)?.message || err);
  const minutes = /404|not found|no longer available/i.test(message) ? 60 : 3;
  cooldowns.set(model, now + minutes * 60_000);
  console.warn(`[Models] Skipping ${model} for ${minutes} min: ${message.slice(0, 120)}`);
}

/** Same models, with the ones cooling down moved to the end. None is dropped. */
export function healthyFirst(models: string[], now = Date.now()): string[] {
  const cooling = (m: string) => Number((cooldowns.get(m) ?? 0) > now);
  return [...models].sort((a, b) => cooling(a) - cooling(b));
}

export const resetModelHealth = () => cooldowns.clear();
