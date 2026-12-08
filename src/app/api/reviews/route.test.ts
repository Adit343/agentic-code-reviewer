import { describe, it, expect } from 'vitest';
import { storage } from '@/lib/storage';
import { DELETE, GET } from './route';

const mk = (id: string, status: 'completed' | 'failed' | 'cancelled' | 'agent_review') =>
  storage.createReview({ id, repositorySource: 'x', provider: 'local', commitSha: 'HEAD', status, progressPercent: 50, currentPhase: '', toolVersions: {}, createdAt: new Date().toISOString(), updatedAt: '' });

describe('DELETE /api/reviews', () => {
  it('clears finished reviews and their data, but keeps running ones', async () => {
    await mk('d-done', 'completed');
    await mk('d-fail', 'failed');
    await mk('d-cancel', 'cancelled');
    await mk('d-run', 'agent_review');
    await storage.saveFindings('d-done', [{ id: 'f' } as never]);

    const res = await DELETE();
    const body = await res.json();
    expect(body.removed).toBeGreaterThanOrEqual(3);
    expect(body.kept).toBeGreaterThanOrEqual(1);

    const ids = (await (await GET()).json()).map((r: { id: string }) => r.id);
    expect(ids).toContain('d-run');
    expect(ids).not.toContain('d-done');
    expect(await storage.getFindings('d-done')).toEqual([]);
    expect(await storage.getReview('d-run')).not.toBeNull();
  });
});
