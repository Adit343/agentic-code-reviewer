import { NextRequest, NextResponse } from 'next/server';
import { CreateReviewSchema, Review } from '@/types/domain';
import { limit, tooMany } from '@/lib/rateLimit';
import { storage } from '@/lib/storage';
import { executeReviewPipeline } from '@/agents/graph';
import { ReviewCancelledError } from '@/agents/cancellation';
import { validateRepositoryExistence } from '@/services/repository/acquisition';
import { invalidateReviewIndex } from '@/services/rag/ragIndex';
import { v4 as uuidv4 } from 'uuid';

const MAX_CONCURRENT_REVIEWS = 3;

export async function GET() {
  const reviews = await storage.listReviews();
  return NextResponse.json(reviews);
}

/** Clears the review list. Reviews that are still running are left alone. */
export async function DELETE() {
  const removedIds = await storage.clearFinishedReviews();
  removedIds.forEach(invalidateReviewIndex);
  const kept = (await storage.listReviews()).length;
  return NextResponse.json({ removed: removedIds.length, kept });
}

export async function POST(req: NextRequest) {
  const limited = limit('review');
  if (limited) return limited;
  try {
    const body = await req.json();
    const validated = CreateReviewSchema.parse(body);

    // Validate repository existence upfront with user-friendly error message
    const validation = await validateRepositoryExistence(validated.repositorySource, validated.provider);
    if (!validation.valid) {
      return NextResponse.json(
        { error: validation.error || 'The repository path or URL could not be verified. Please check and try again.' },
        { status: 400 }
      );
    }

    const running = (await storage.listReviews()).filter((r) => !['completed', 'failed', 'cancelled'].includes(r.status));
    if (running.length >= MAX_CONCURRENT_REVIEWS) {
      return tooMany(60, `${running.length} reviews are already running. Wait for one to finish.`);
    }

    const reviewId = `rev-${uuidv4().slice(0, 8)}`;
    const now = new Date().toISOString();

    const review: Review = {
      id: reviewId,
      repositorySource: validated.repositorySource,
      provider: validated.provider,
      commitSha: validated.commitSha || 'HEAD',
      branch: validated.branch,
      status: 'queued',
      progressPercent: 0,
      currentPhase: 'Job queued...',
      toolVersions: {
        semgrep: '1.45.0',
        eslint: '9.0.0',
        agenticEngine: '1.0.0',
      },
      createdAt: now,
      updatedAt: now,
    };

    await storage.createReview(review);

    // Trigger async execution of review pipeline
    executeReviewPipeline(reviewId, validated.repositorySource, validated.provider, validated.commitSha, validated.branch).catch((err) => {
      if (err instanceof ReviewCancelledError) return;
      console.error(`Review job ${reviewId} failed:`, err);
    });

    return NextResponse.json(review, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: (err as NodeJS.ErrnoException).message || 'Invalid request body' }, { status: 400 });
  }
}
