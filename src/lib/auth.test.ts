import { describe, it, expect, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { authMode, createSession, isValidSession, SESSION_COOKIE, SESSION_SECONDS } from './auth';
import { consume } from './rateLimit';
import { proxy } from '@/proxy';

const PASSWORD = 'a-long-test-password';
const request = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`http://app.test${path}`, { ...init, headers: { host: 'app.test', ...init.headers } });

afterEach(() => vi.unstubAllEnvs());

describe('sessions', () => {
  it('rejects tampered, expired and re-keyed sessions', () => {
    vi.stubEnv('APP_PASSWORD', PASSWORD);
    const token = createSession(1_000);
    expect(isValidSession(token, 2_000)).toBe(true);
    expect(isValidSession(token.replace(/^\d/, '9'), 2_000)).toBe(false);
    expect(isValidSession(token, 1_000 + SESSION_SECONDS * 1000 + 1)).toBe(false);
    vi.stubEnv('APP_PASSWORD', 'another-long-password');
    expect(isValidSession(token, 2_000)).toBe(false);
  });

  it('fails closed in production without a password', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_PASSWORD', '');
    expect(authMode()).toBe('misconfigured');
    expect(proxy(request('/api/reviews')).status).toBe(503);
    expect(proxy(request('/api/health')).status).toBe(200);
  });
});

describe('proxy', () => {
  it('requires a session or bearer password', () => {
    vi.stubEnv('APP_PASSWORD', PASSWORD);
    expect(proxy(request('/api/reviews')).status).toBe(401);
    expect(proxy(request('/')).headers.get('location')).toBe('http://app.test/login');
    expect(proxy(request('/api/reviews', { headers: { authorization: `Bearer ${PASSWORD}` } })).status).toBe(200);
    expect(proxy(request('/api/reviews', { headers: { cookie: `${SESSION_COOKIE}=${createSession()}` } })).status).toBe(200);
  });

  it('refuses cross-site writes', () => {
    vi.stubEnv('APP_PASSWORD', PASSWORD);
    const headers = { cookie: `${SESSION_COOKIE}=${createSession()}`, origin: 'http://evil.test' };
    expect(proxy(request('/api/reviews', { method: 'DELETE', headers })).status).toBe(403);
  });
});

describe('rate limit', () => {
  it('blocks past the limit until the window resets', () => {
    expect(consume('t', 2, 1000, 0)).toBe(0);
    expect(consume('t', 2, 1000, 0)).toBe(0);
    expect(consume('t', 2, 1000, 0)).toBe(1);
    expect(consume('t', 2, 1000, 1000)).toBe(0);
  });
});
