import { NextRequest, NextResponse } from 'next/server';
import { authMode, isPassword, isValidSession, SESSION_COOKIE } from '@/lib/auth';

const PUBLIC_PATHS = new Set(['/login', '/api/auth/login', '/api/health']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Rejects browser requests sent from another site. Non-browser clients send no Origin. */
function crossSite(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (SAFE_METHODS.has(request.method) || !origin) return false;
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  return URL.parse(origin)?.host !== host;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith('/api/');

  if (crossSite(request)) {
    return NextResponse.json({ error: 'Cross-site request refused.' }, { status: 403 });
  }

  const mode = authMode();
  if (mode === 'open' || pathname === '/api/health') return NextResponse.next();
  if (mode === 'misconfigured') {
    return NextResponse.json({ error: 'Server is not configured: set APP_PASSWORD (12 characters or more).' }, { status: 503 });
  }
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();

  const bearer = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (isValidSession(request.cookies.get(SESSION_COOKIE)?.value) || (bearer && isPassword(bearer))) {
    return NextResponse.next();
  }

  if (isApi) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  return NextResponse.redirect(new URL('/login', request.url));
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
