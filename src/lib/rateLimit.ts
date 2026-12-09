/**
 * In-memory fixed-window limits. Enough for a single server; the counters reset on restart.
 */
import { NextResponse } from 'next/server';

const g = globalThis as unknown as { __rateLimits?: Map<string, { count: number; resetAt: number }> };
const windows = (g.__rateLimits ??= new Map());

/** Returns 0 if allowed, otherwise the seconds to wait. */
export function consume(key: string, limit: number, windowMs: number, now = Date.now()): number {
  let entry = windows.get(key);
  if (!entry || now >= entry.resetAt) {
    if (windows.size > 10_000) windows.clear();
    entry = { count: 0, resetAt: now + windowMs };
    windows.set(key, entry);
  }
  if (entry.count >= limit) return Math.ceil((entry.resetAt - now) / 1000);
  entry.count++;
  return 0;
}

export const tooMany = (retryAfter: number, message = 'Too many requests. Please wait a moment and try again.') =>
  NextResponse.json({ error: message }, { status: 429, headers: { 'Retry-After': String(retryAfter) } });

// Team-wide limits that protect the API quota, per minute.
const LIMITS = { chat: 20, review: 6, optimize: 6, fixes: 6 };

export function limit(action: keyof typeof LIMITS): NextResponse | null {
  const wait = consume(action, LIMITS[action], 60_000);
  return wait ? tooMany(wait) : null;
}
