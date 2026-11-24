import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Finding } from '@/types/domain';

const cfg = vi.hoisted(() => ({ isMockLlm: false }));
const ask = vi.hoisted(() => vi.fn());
vi.mock('@/lib/config', () => ({ config: cfg }));
vi.mock('./modelClient', () => ({ askModel: ask }));

import { runModelVerification } from './verifier';

const finding = (id: string, over: Partial<Finding> = {}): Finding => ({
  id, category: 'security', rule: 'R', title: 't', severity: 'high', confidence: 0.9, status: 'likely',
  file: 'a.ts', start_line: 5, end_line: 5, evidence: 'x', explanation: 'generic', recommended_fix: 'generic fix',
  verification: { checks_performed: [], counter_evidence_considered: [], tools: [] },
  ...over,
});
const tools = { readFile: async () => ({ content: '5: code', totalLines: 10 }) } as never;

beforeEach(() => {
  cfg.isMockLlm = false;
  ask.mockReset();
});

describe('runModelVerification', () => {
  it('drops false positives, rewrites real findings, caps uncertain ones, and caps unreviewed ones', async () => {
    ask.mockResolvedValue(JSON.stringify([
      { id: 'fp', verdict: 'false_positive', reason: 'escaped JSON-LD' },
      { id: 'real', verdict: 'real', confidence: 0.95, reason: 'user input reaches sink', explanation: 'specific', impact: 'xss', recommended_fix: 'escape x' },
      { id: 'unsure', verdict: 'uncertain', confidence: 0.9, reason: 'caller unknown' },
    ]));
    const all = [finding('fp'), finding('real'), finding('unsure'), finding('missing')];
    const { verified, rejected } = await runModelVerification(all, tools);

    expect(rejected.map((f) => f.id)).toEqual(['fp']);
    expect(rejected[0].status).toBe('false_positive');
    expect(rejected[0].verification.counter_evidence_considered[0]).toContain('escaped JSON-LD');

    const byId = Object.fromEntries(verified.map((f) => [f.id, f]));
    expect(byId.real).toMatchObject({ status: 'confirmed', confidence: 0.95, explanation: 'specific', impact: 'xss', recommended_fix: 'escape x' });
    expect(byId.unsure.confidence).toBe(0.6);
    expect(byId.unsure.status).toBe('likely');
    expect(byId.missing.confidence).toBe(0.6);
    expect(byId.missing.verification.checks_performed).toContain('model_review_unavailable');
  });

  it('keeps findings (capped) when the model call fails', async () => {
    ask.mockRejectedValue(new Error('boom'));
    const { verified, rejected } = await runModelVerification([finding('a')], tools);
    expect(rejected).toEqual([]);
    expect(verified[0].confidence).toBe(0.6);
  });

  it('retries a transient failure instead of leaving findings unverified', async () => {
    vi.useFakeTimers();
    try {
      ask.mockRejectedValueOnce(new Error('429 Too Many Requests')).mockResolvedValueOnce(
        JSON.stringify([{ id: 'a', verdict: 'false_positive', reason: 'constant' }])
      );
      const pending = runModelVerification([finding('a')], tools);
      await vi.advanceTimersByTimeAsync(5_000);
      const { rejected } = await pending;
      expect(ask).toHaveBeenCalledTimes(2);
      expect(rejected.map((f) => f.id)).toEqual(['a']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores malformed verdicts instead of trusting them', async () => {
    ask.mockResolvedValue(JSON.stringify([{ id: 'a', verdict: 'definitely' }, { verdict: 'real' }]));
    const { verified } = await runModelVerification([finding('a')], tools);
    expect(verified[0].verification.checks_performed).toContain('model_review_unavailable');
  });

  it('passes findings through untouched without an API key', async () => {
    cfg.isMockLlm = true;
    const f = finding('a');
    const { verified } = await runModelVerification([f], tools);
    expect(verified).toEqual([f]);
    expect(ask).not.toHaveBeenCalled();
  });
});
