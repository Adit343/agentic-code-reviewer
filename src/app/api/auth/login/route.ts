import { NextRequest, NextResponse } from 'next/server';
import { createSession, isPassword, SESSION_COOKIE, SESSION_SECONDS } from '@/lib/auth';
import { consume, tooMany } from '@/lib/rateLimit';

const WINDOW_MS = 10 * 60_000;

export async function POST(request: NextRequest) {
  // The forwarded address can be faked, so there is also a ceiling across all clients.
  const client = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
  const wait = consume(`login:${client}`, 10, WINDOW_MS) || consume('login', 100, WINDOW_MS);
  if (wait) return tooMany(wait, 'Too many sign-in attempts. Try again later.');

  const body = await request.json().catch(() => null);
  if (typeof body?.password !== 'string' || !isPassword(body.password)) {
    return NextResponse.json({ error: 'Wrong password.' }, { status: 401 });
  }

  const secure = (request.headers.get('x-forwarded-proto') || request.nextUrl.protocol).startsWith('https');
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, createSession(), {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: '/',
    maxAge: SESSION_SECONDS,
  });
  return response;
}
