import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { storage } from '@/lib/storage';
import { POST } from './route';

const call = (id: string) => POST(new NextRequest('http://x/api', { method: 'POST' }), { params: Promise.resolve({ id }) });
const mk = (id: string, status: 'agent_review' | 'completed') =>
  storage.createReview({ id, repositorySource: 'x', provider: 'local', commitSha: 'HEAD', status, progressPercent: 50, currentPhase: '', toolVersions: {}, createdAt: '', updatedAt: '' });

describe('POST cancel', () => {
  it('cancels a running review and ignores later pipeline status updates', async () => {
    await mk('cx1', 'agent_review');
    expect((await call('cx1')).status).toBe(200);
    expect((await storage.getReview('cx1'))?.status).toBe('cancelled');
    await storage.updateReview('cx1', { status: 'verification', progressPercent: 80 });
    expect((await storage.getReview('cx1'))?.status).toBe('cancelled');
  });
  it('rejects finished and unknown reviews', async () => {
    await mk('cx2', 'completed');
    expect((await call('cx2')).status).toBe(409);
    expect((await call('missing')).status).toBe(404);
  });
});
