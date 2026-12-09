/**
 * Single shared password (APP_PASSWORD). Sessions are signed with it, so changing it signs everyone out.
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';

export const SESSION_COOKIE = 'reviewer_session';
export const SESSION_SECONDS = 7 * 24 * 60 * 60;
export const MIN_PASSWORD_CHARS = 12;

/** 'open' only outside production; a production server without a usable password refuses requests. */
export function authMode(): 'password' | 'open' | 'misconfigured' {
  const password = process.env.APP_PASSWORD || '';
  if (password.length >= MIN_PASSWORD_CHARS) return 'password';
  return process.env.NODE_ENV === 'production' || password ? 'misconfigured' : 'open';
}

const digest = (value: string) => createHash('sha256').update(value).digest();
const sign = (payload: string) => createHmac('sha256', process.env.APP_PASSWORD || '').update(payload).digest('base64url');
const equal = (a: string, b: string) => timingSafeEqual(digest(a), digest(b)); // hashing makes lengths equal

export const isPassword = (candidate: string) => authMode() === 'password' && equal(candidate, process.env.APP_PASSWORD!);

export function createSession(now = Date.now()): string {
  const expires = String(now + SESSION_SECONDS * 1000);
  return `${expires}.${sign(expires)}`;
}

export function isValidSession(token: string | undefined, now = Date.now()): boolean {
  if (authMode() !== 'password' || !token) return false;
  const [expires, signature] = token.split('.');
  return !!signature && equal(signature, sign(expires)) && Number(expires) > now;
}
