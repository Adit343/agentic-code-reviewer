import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { limit } from '@/lib/rateLimit';
import { storage } from '@/lib/storage';
import { validateRepositoryExistence } from '@/services/repository/acquisition';
import { OptimizationReport } from '@/types/domain';

const BodySchema = z.object({
  repositorySource: z.string().trim().min(1, 'Repository source is required').max(2000),
  provider: z.enum(['github', 'gitlab', 'url', 'local']).default('github'),
});

export async function POST(request: NextRequest) {
  const limited = limit('optimize');
  if (limited) return limited;
  try {
    const body = BodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      return NextResponse.json({ error: body.error.issues[0]?.message || 'Invalid request' }, { status: 400 });
    }
    const { repositorySource, provider } = body.data;

    const searchParams = request.nextUrl.searchParams;
    const reviewId = searchParams.get('reviewId');

    const validation = await validateRepositoryExistence(repositorySource, provider);
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error || 'Repository does not exist or is unreachable' }, { status: 400 });
    }

    const id = uuidv4();
    const initialReport: OptimizationReport = {
      id,
      repositorySource,
      provider,
      analyzedFiles: [],
      totalFilesInRepo: 0,
      suggestions: [],
      summary: {
        quickWins: 0,
        mediumEffort: 0,
        refactors: 0,
        totalSuggestions: 0,
        categoryCounts: {},
        overallScore: 100,
      },
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    storage.saveOptimization(id, initialReport);

    // If reviewId is provided, check if a snapshot already exists to skip re-cloning
    if (reviewId) {
      const existingSnapshot = storage.getRepoSnapshot(reviewId);
      if (existingSnapshot) {
        // Copy existing snapshot for this optimization job
        storage.saveRepoSnapshot(id, { ...existingSnapshot, reviewId: id });
        storage.updateOptimization(id, {
          status: 'analyzing',
          totalFilesInRepo: existingSnapshot.totalFiles,
        });
        return NextResponse.json({ optimizationId: id });
      }
    }

    // Trigger background acquisition
    storage.updateOptimization(id, { status: 'acquiring' });

    setImmediate(async () => {
      try {
        const { createIsolatedWorkspace } = await import('@/services/repository/workspace');
        const { acquireRepository } = await import('@/services/repository/acquisition');
        const { buildCodeIndex } = await import('@/services/intelligence/codeIndex');
        const { captureRepoSnapshot } = await import('@/services/repository/snapshot');

        const workspace = await createIsolatedWorkspace(id);
        try {
          await acquireRepository(repositorySource, provider, undefined, workspace.path);
          const codeIndex = await buildCodeIndex(workspace.path);
          const snap = await captureRepoSnapshot(workspace.path, codeIndex.files, id);
          storage.saveRepoSnapshot(id, snap);
          storage.updateOptimization(id, {
            status: 'analyzing',
            totalFilesInRepo: snap.totalFiles,
          });
        } finally {
          await workspace.cleanup();
        }
      } catch (err) {
        storage.updateOptimization(id, { status: 'failed', error: (err as NodeJS.ErrnoException).message });
      }
    });

    return NextResponse.json({ optimizationId: id });
  } catch (err) {
    return NextResponse.json({ error: (err as NodeJS.ErrnoException).message }, { status: 500 });
  }
}
