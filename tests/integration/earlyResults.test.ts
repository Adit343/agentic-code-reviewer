import { describe, it, expect, vi } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

const discovery = vi.hoisted(() => {
  let finish: () => void = () => {};
  const pending = new Promise<never[]>((resolve) => (finish = () => resolve([])));
  return { pending, finish: () => finish() };
});
vi.mock('@/agents/discoveryAgent', () => ({ runDiscoveryAgent: () => discovery.pending }));

import { executeReviewPipeline } from '@/agents/graph';
import { storage } from '@/lib/storage';
import { PATCH } from '@/app/api/reviews/[id]/findings/route';

describe('early results', () => {
  it('shows rule findings while the AI steps are still running', async () => {
    const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'early-'));
    await fs.writeFile(path.join(repo, 'app.js'), 'const password = "super-secret-value-123";\n');
    await storage.createReview({ id: 'early', repositorySource: repo, provider: 'local', commitSha: 'HEAD', status: 'queued', progressPercent: 0, currentPhase: '', toolVersions: {}, createdAt: new Date().toISOString(), updatedAt: '' });

    const run = executeReviewPipeline('early', repo, 'local');
    await vi.waitFor(async () => expect((await storage.getReview('early'))?.preliminary).toBe(true), { timeout: 10_000 });

    const early = await storage.getFindings('early');
    expect(early.length).toBeGreaterThan(0);
    expect(early.every((f) => f.status === 'needs_review')).toBe(true);
    expect((await storage.getReview('early'))?.status).toBe('agent_review');

    const change = new Request('http://x', { method: 'PATCH', body: JSON.stringify({ findingId: early[0].id, status: 'fixed' }) });
    expect((await PATCH(change as never, { params: Promise.resolve({ id: 'early' }) })).status).toBe(409);

    discovery.finish();
    await run;
    expect(await storage.getReview('early')).toMatchObject({ status: 'completed', preliminary: false });
    expect((await storage.getFindings('early')).some((f) => f.status === 'needs_review')).toBe(false);
    await fs.rm(repo, { recursive: true });
  }, 30_000);
});
