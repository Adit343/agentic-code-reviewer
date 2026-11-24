import { Finding } from '@/types/domain';
import { config } from '@/lib/config';
import type { AgentToolSet } from './tools';
import { askModel } from './modelClient';
import { parseLLMJsonArray } from './optimizationAgent';

const FINDINGS_PER_CALL = 8;
const CONCURRENCY = 3; // modest, so free-tier per-minute limits are not hit by bursts
const RETRY_DELAYS_MS = [4_000, 12_000];
const CALL_TIMEOUT_MS = 60_000;
const TOTAL_BUDGET_MS = 4 * 60_000;
const CONTEXT_RADIUS = 30;
const HEADER_LINES = 25;
const MAX_TEXT_CHARS = 1200;
/** Findings the model could not review are kept, but never presented as high-confidence. */
const UNVERIFIED_CONFIDENCE_CAP = 0.6;

type Verdict = 'real' | 'false_positive' | 'uncertain';

interface ModelVerdict {
  id: string;
  verdict: Verdict;
  confidence?: number;
  reason?: string;
  explanation?: string;
  impact?: string;
  recommended_fix?: string;
}

async function buildContext(finding: Finding, tools: AgentToolSet): Promise<string> {
  const around = await tools.readFile(finding.file, Math.max(1, finding.start_line - CONTEXT_RADIUS), finding.end_line + CONTEXT_RADIUS);
  // Imports at the top of the file reveal sanitisers, validators and framework conventions.
  const head = finding.start_line - CONTEXT_RADIUS > HEADER_LINES ? await tools.readFile(finding.file, 1, HEADER_LINES) : null;
  return [head ? `/* top of file */\n${head.content}\n/* ... */` : '', around.content].filter(Boolean).join('\n');
}

function buildPrompt(items: { finding: Finding; context: string }[]): string {
  const blocks = items
    .map(
      ({ finding: f, context }) => `### Finding id: ${f.id}
rule: ${f.rule} | reported severity: ${f.severity} | category: ${f.category}
title: ${f.title}
flagged lines: ${f.start_line}-${f.end_line} of ${f.file}
flagged code: ${JSON.stringify(f.evidence)}
\`\`\`
${context}
\`\`\``
    )
    .join('\n\n');

  return `You are a skeptical senior security and code reviewer. An automated pattern scanner produced the findings below. Pattern scanners are noisy, so your job is to decide whether each finding is a real, exploitable or harmful problem in THIS code, using only the code shown.

Decide for each finding:
- "false_positive": the code is safe or the pattern does not apply. Typical reasons: the value is a constant or comes from a trusted source; input is already validated, escaped or sanitised nearby; it is test, mock, example or documentation code; the match is inside a comment or string; it is a well-known safe idiom (for example JSON-LD built with JSON.stringify and escaped "<" inside dangerouslySetInnerHTML).
- "real": the problem is genuine and you can point at the lines that make it so.
- "uncertain": the answer depends on code you cannot see.

Be strict: do not mark something "real" just because the pattern matched. Prefer "false_positive" or "uncertain" over guessing.

For "real" and "uncertain" findings also write, specifically for this code (not generic advice):
- "explanation": what is wrong, naming the variables or calls involved.
- "impact": the concrete consequence or attack scenario.
- "recommended_fix": the specific change to make, in one or two sentences. It must not break the behaviour the code currently relies on.

${blocks}

## OUTPUT
Return ONLY a raw JSON array with one object per finding (no prose, no code fences):
[{"id": "<finding id>", "verdict": "real|false_positive|uncertain", "confidence": 0.0-1.0, "reason": "one or two sentences citing the code", "explanation": "...", "impact": "...", "recommended_fix": "..."}]`;
}

const TRANSIENT = /429|quota|rate|resource.?exhausted|503|overloaded|unavailable|fetch failed|timed out|ECONNRESET/i;

async function withRetries<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      if (attempt >= RETRY_DELAYS_MS.length || !TRANSIENT.test(String(err?.message || err))) throw err;
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
    }
  }
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, MAX_TEXT_CHARS) : undefined);

function parseVerdicts(raw: string): Map<string, ModelVerdict> {
  const out = new Map<string, ModelVerdict>();
  for (const item of parseLLMJsonArray(raw)) {
    if (!item || typeof item.id !== 'string') continue;
    if (item.verdict !== 'real' && item.verdict !== 'false_positive' && item.verdict !== 'uncertain') continue;
    out.set(item.id, item as ModelVerdict);
  }
  return out;
}

/** Mutates the finding with the model's review. Returns true if it should be kept. */
function applyVerdict(finding: Finding, v: ModelVerdict | undefined): boolean {
  if (!v) {
    finding.status = 'likely';
    finding.confidence = Math.min(finding.confidence, UNVERIFIED_CONFIDENCE_CAP);
    finding.verification.checks_performed.push('model_review_unavailable');
    return true;
  }

  const reason = text(v.reason);
  finding.verification.checks_performed.push('model_code_review');
  if (reason) finding.verification.counter_evidence_considered.push(`Model review: ${reason}`);

  if (v.verdict === 'false_positive') {
    finding.status = 'false_positive';
    finding.confidence = Math.min(finding.confidence, 0.2);
    return false;
  }

  const modelConfidence = typeof v.confidence === 'number' && v.confidence >= 0 && v.confidence <= 1 ? v.confidence : finding.confidence;
  if (v.verdict === 'uncertain') {
    finding.confidence = Math.min(finding.confidence, modelConfidence, UNVERIFIED_CONFIDENCE_CAP);
    finding.status = 'likely';
  } else {
    finding.confidence = modelConfidence;
    finding.status = modelConfidence >= 0.85 ? 'confirmed' : 'likely';
  }
  finding.explanation = text(v.explanation) ?? finding.explanation;
  finding.impact = text(v.impact) ?? finding.impact;
  finding.recommended_fix = text(v.recommended_fix) ?? finding.recommended_fix;
  return true;
}

/**
 * Has the model review each candidate in its surrounding code. Rejected findings are returned separately;
 * findings the model could not review are kept with capped confidence. Never throws.
 * Without an API key this is a no-op, so heuristic results pass through unchanged.
 */
export async function runModelVerification(
  findings: Finding[],
  tools: AgentToolSet
): Promise<{ verified: Finding[]; rejected: Finding[] }> {
  if (config.isMockLlm || findings.length === 0) return { verified: findings, rejected: [] };

  // Pack findings (grouped by file so related code stays together) into as few calls as possible.
  const ordered = [...findings].sort((a, b) => a.file.localeCompare(b.file));
  const queue: Finding[][] = [];
  for (let i = 0; i < ordered.length; i += FINDINGS_PER_CALL) queue.push(ordered.slice(i, i + FINDINGS_PER_CALL));

  const verdicts = new Map<string, ModelVerdict>();
  let outOfTime = false;

  const worker = async () => {
    for (let chunk = queue.shift(); chunk && !outOfTime; chunk = queue.shift()) {
      try {
        const items = await Promise.all(chunk.map(async (finding) => ({ finding, context: await buildContext(finding, tools) })));
        const raw = await withRetries(() => askModel(buildPrompt(items), CALL_TIMEOUT_MS));
        for (const [id, v] of parseVerdicts(raw)) verdicts.set(id, v);
      } catch (err: any) {
        console.warn(`[Verifier] Model review failed for ${chunk.map((f) => f.file).join(', ')}: ${String(err?.message || err).slice(0, 120)}`);
      }
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      outOfTime = true;
      console.warn('[Verifier] Time budget exhausted; remaining findings stay unverified.');
      resolve();
    }, TOTAL_BUDGET_MS);
  });
  await Promise.race([Promise.all(Array.from({ length: CONCURRENCY }, worker)), deadline]);
  clearTimeout(timer);

  const verified: Finding[] = [];
  const rejected: Finding[] = [];
  for (const f of findings) (applyVerdict(f, verdicts.get(f.id)) ? verified : rejected).push(f);
  return { verified, rejected };
}
