import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Finding } from '@/types/domain';

const cfg = vi.hoisted(() => ({ isMockLlm: false }));
const ask = vi.hoisted(() => vi.fn());
vi.mock('@/lib/config', () => ({ config: cfg }));
// The fake model replays `ask`, so the real LangGraph loop and tools run underneath.
vi.mock('./modelClient', () => {
  const model = (submitOnly: boolean) => ({
    invoke: async (messages: unknown[]) => ask(messages, submitOnly),
    withConfig: () => model(true),
  });
  return {
    candidateModels: () => ['fake', 'backup'],
    createChatModel: () => ({ bindTools: () => model(false) }),
    isModelUnavailable: () => false,
    withTimeout: <T>(p: Promise<T>) => p,
  };
});

import { AIMessage } from '@langchain/core/messages';
import { runModelVerification } from './verifier';

let callId = 0;
const call = (name: string, args: Record<string, unknown>) =>
  new AIMessage({ content: '', tool_calls: [{ id: `call-${callId++}`, name, args }] });
const submit = (...verdicts: Record<string, unknown>[]) => call('submit_verdicts', { verdicts });
const file = (relativePath: string, content: string) => ({ relativePath, content, language: 'typescript', lineCount: 1, sizeBytes: 1 });
const snapshot = [file('lib/clean.ts', 'export const clean = (s: string) => escape(s);'), file('.env', 'SECRET=clean')];
const verify = (findings: Finding[], signal?: AbortSignal) => runModelVerification(findings, tools, snapshot, signal);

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
    ask.mockResolvedValue(submit(
      { id: 'fp', verdict: 'false_positive', reason: 'escaped JSON-LD' },
      { id: 'real', verdict: 'real', confidence: 0.95, reason: 'user input reaches sink', explanation: 'specific', impact: 'xss', recommended_fix: 'escape x' },
      { id: 'unsure', verdict: 'uncertain', confidence: 0.9, reason: 'caller unknown' },
    ));
    const all = [finding('fp'), finding('real'), finding('unsure'), finding('missing')];
    const { verified, rejected } = await verify(all);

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
    const { verified, rejected } = await verify([finding('a')]);
    expect(rejected).toEqual([]);
    expect(verified[0].confidence).toBe(0.6);
  });

  it('moves to the next model when one stays overloaded', async () => {
    vi.useFakeTimers();
    try {
      const busy = new Error('503 Service Unavailable');
      ask.mockRejectedValueOnce(busy).mockRejectedValueOnce(busy).mockRejectedValueOnce(busy)
        .mockResolvedValueOnce(submit({ id: 'a', verdict: 'false_positive', reason: 'constant' }));
      const pending = verify([finding('a')]);
      await vi.advanceTimersByTimeAsync(20_000);
      expect((await pending).rejected).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries a transient failure instead of leaving findings unverified', async () => {
    vi.useFakeTimers();
    try {
      ask.mockRejectedValueOnce(new Error('429 Too Many Requests')).mockResolvedValueOnce(
        submit({ id: 'a', verdict: 'false_positive', reason: 'constant' })
      );
      const pending = verify([finding('a')]);
      await vi.advanceTimersByTimeAsync(5_000);
      const { rejected } = await pending;
      expect(ask).toHaveBeenCalledTimes(2);
      expect(rejected.map((f) => f.id)).toEqual(['a']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores malformed verdicts instead of trusting them', async () => {
    ask.mockResolvedValue(submit({ id: 'a', verdict: 'definitely' }));
    const { verified } = await verify([finding('a')]);
    expect(verified[0].verification.checks_performed).toContain('model_review_unavailable');
  });

  it('lets the model search and read before deciding, without exposing env files', async () => {
    ask
      .mockReturnValueOnce(call('search_code', { text: 'clean' }))
      .mockReturnValueOnce(call('read_file', { path: 'lib/clean.ts' }))
      .mockReturnValueOnce(submit({ id: 'a', verdict: 'false_positive', reason: 'escaped in lib/clean.ts' }));
    const { rejected } = await verify([finding('a')]);

    const seen = JSON.stringify(ask.mock.calls[2][0]);
    expect(seen).toContain('lib/clean.ts:1:');
    expect(seen).toContain('escape(s)');
    expect(seen).not.toContain('SECRET');
    expect(rejected[0].verification.tools).toEqual(['search_code(clean)', 'read_file(lib/clean.ts)']);
    expect(rejected[0].verification.checks_performed).toContain('agent_investigation');
  });

  it('forces a verdict on the last turn so an agent cannot loop forever', async () => {
    ask.mockImplementation((_messages, submitOnly) =>
      submitOnly ? submit({ id: 'a', verdict: 'uncertain', reason: 'out of turns' }) : call('find_files', {})
    );
    const { verified } = await verify([finding('a')]);
    expect(ask).toHaveBeenCalledTimes(6);
    expect(verified[0].verification.checks_performed).toContain('model_code_review');
  });

  it('asks again when the model answers in prose', async () => {
    ask
      .mockReturnValueOnce(new AIMessage('Looks fine to me.'))
      .mockReturnValueOnce(submit({ id: 'a', verdict: 'false_positive', reason: 'constant' }));
    const { rejected } = await verify([finding('a')]);
    expect(ask.mock.calls[1][1]).toBe(true);
    expect(rejected).toHaveLength(1);
  });

  it('makes no model calls once the review is cancelled', async () => {
    await verify([finding('a')], AbortSignal.abort());
    expect(ask).not.toHaveBeenCalled();
  });

  it('passes findings through untouched without an API key', async () => {
    cfg.isMockLlm = true;
    const f = finding('a');
    const { verified } = await verify([f]);
    expect(verified).toEqual([f]);
    expect(ask).not.toHaveBeenCalled();
  });
});
