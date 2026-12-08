import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AIMessage } from '@langchain/core/messages';

const cfg = vi.hoisted(() => ({ isMockLlm: false }));
const ask = vi.hoisted(() => vi.fn());
vi.mock('@/lib/config', () => ({ config: cfg }));
vi.mock('./modelClient', () => {
  const model = { invoke: async (messages: unknown[]) => ask(messages), withConfig: () => model };
  return {
    candidateModels: () => ['fake'],
    createChatModel: () => ({ bindTools: () => model }),
    isModelUnavailable: () => false,
    withTimeout: <T>(p: Promise<T>) => p,
  };
});

import { runDiscoveryAgent } from './discoveryAgent';

let callId = 0;
const call = (name: string, args: Record<string, unknown>) =>
  new AIMessage({ content: '', tool_calls: [{ id: `call-${callId++}`, name, args }] });
const report = (over: Record<string, unknown> = {}) =>
  call('report_findings', {
    findings: [{
      category: 'security', severity: 'high', title: 'No ownership check', file: 'api.ts', line: 99,
      evidence: 'db.delete(req.params.id);', explanation: 'e', impact: 'i', recommended_fix: 'f', confidence: 0.99, ...over,
    }],
  });
const file = (relativePath: string, content: string) => ({ relativePath, content, language: 'typescript', lineCount: 1, sizeBytes: 1 });
const files = [file('api.ts', 'export function remove(req) {\n  db.delete(req.params.id);\n}'), file('.env', 'TOKEN=supersecret')];
const discover = (diff = '', signal?: AbortSignal) => runDiscoveryAgent({ files, diff, changedFiles: [], signal });

beforeEach(() => {
  cfg.isMockLlm = false;
  ask.mockReset();
});

describe('runDiscoveryAgent', () => {
  it('records a finding at the line the quoted code is really on', async () => {
    ask.mockReturnValueOnce(report()).mockReturnValueOnce(call('finish', {}));
    const [finding] = await discover();
    expect(finding).toMatchObject({ file: 'api.ts', start_line: 2, rule: 'AI_DISCOVERED_SECURITY', confidence: 0.8 });
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('rejects invented code and tells the model why', async () => {
    ask.mockReturnValueOnce(report({ evidence: 'eval(userInput);' })).mockReturnValueOnce(call('finish', {}));
    expect(await discover()).toEqual([]);
    expect(JSON.stringify(ask.mock.calls[1][0])).toContain('Not recorded');
  });

  it('keeps earlier findings if a later model call fails', async () => {
    ask.mockReturnValueOnce(report()).mockRejectedValueOnce(new Error('boom'));
    expect(await discover()).toHaveLength(1);
  });

  it('never sends env file contents, including through the diff', async () => {
    ask.mockReturnValue(call('finish', {}));
    await discover('diff --git a/.env b/.env\n+TOKEN=supersecret\ndiff --git a/api.ts b/api.ts\n+db.delete(id)\n');
    const sent = JSON.stringify(ask.mock.calls[0][0]);
    expect(sent).toContain('+db.delete(id)');
    expect(sent).not.toContain('supersecret');
  });

  it('does nothing without an API key', async () => {
    cfg.isMockLlm = true;
    expect(await discover()).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });
});
