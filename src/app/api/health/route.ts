import { NextResponse } from 'next/server';
import { database } from '@/lib/db';

/** Public, so it reveals nothing about configuration. */
export async function GET() {
  try {
    database().prepare('SELECT 1').get();
    return NextResponse.json({ status: 'ok' });
  } catch (err) {
    console.error('[Health] Database unavailable:', err);
    return NextResponse.json({ status: 'error' }, { status: 503 });
  }
}
