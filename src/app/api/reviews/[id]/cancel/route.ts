import { NextRequest, NextResponse } from 'next/server';
import { storage } from '@/lib/storage';
import { cancelRun } from '@/agents/cancellation';

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const review = await storage.getReview(id);
  if (!review) {
    return NextResponse.json({ error: 'Review not found' }, { status: 404 });
  }
  if (TERMINAL.has(review.status)) {
    return NextResponse.json({ error: `Review is already ${review.status}` }, { status: 409 });
  }

  // Signal the running pipeline (if any), and mark the review immediately so the UI updates.
  cancelRun(id);
  const updated = await storage.updateReview(id, { status: 'cancelled', currentPhase: 'Cancelled by user.' });
  return NextResponse.json(updated);
}
