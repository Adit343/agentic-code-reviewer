import { describe, it, expect } from 'vitest';
import type { Finding } from '@/types/domain';
import { runVerificationAgent } from './llmProvider';

const innerHtml = (line: string): Finding => ({
  id: 'f', category: 'security', rule: 'UNSAFE_INNER_HTML', title: 't', severity: 'high', confidence: 0.85, status: 'likely',
  file: 'a.tsx', start_line: 3, end_line: 3, evidence: line, explanation: '', recommended_fix: '',
  verification: { checks_performed: [], counter_evidence_considered: [], tools: [] },
});
const toolsFor = (code: string) => ({ readFile: async () => ({ content: code, totalLines: 5 }) }) as never;

describe('runVerificationAgent heuristics', () => {
  it('rejects the standard safe JSON-LD pattern', async () => {
    const code = `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />`;
    const { verified, rejected } = await runVerificationAgent([innerHtml(code)], toolsFor(code));
    expect(rejected).toHaveLength(1);
    expect(verified).toHaveLength(0);
  });

  it('keeps raw user HTML', async () => {
    const code = `<div dangerouslySetInnerHTML={{ __html: props.comment }} />`;
    const { verified } = await runVerificationAgent([innerHtml(code)], toolsFor(code));
    expect(verified).toHaveLength(1);
  });
});
