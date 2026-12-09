import { config } from '@/lib/config';
import type { RepoSnapshot } from '@/services/repository/snapshot';
import { Bm25, tokenize } from './bm25';
import { chunkFile, type CodeChunk } from './chunker';
import { embedMissing, embedQuery } from './embeddings';
import { loadVectors, saveVectors } from './vectorCache';
import { isSensitiveFile, redactSecrets } from '@/lib/redact';

export type { CodeChunk } from './chunker';

export interface FindingRef {
  file: string;
  severity: string;
  start_line?: number;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface Retrieval {
  chunks: (CodeChunk & { score: number })[];
  /** 'hybrid' = keyword + semantic. 'keyword' = embeddings not ready or unavailable. */
  mode: 'hybrid' | 'keyword';
  coverage: { indexedFiles: number; totalFiles: number };
}

interface ReviewIndex {
  snapshotKey: string;
  chunks: CodeChunk[];
  bm25: Bm25;
  vectors: (number[] | null)[];
  embedding: Promise<void> | null;
  retryAfter: number;
  coverage: Retrieval['coverage'];
}

const MAX_CHUNKS = 3000; // bounds embedding cost and memory for huge repos
const MAX_CACHED_INDEXES = 20;
const RETRY_COOLDOWN_MS = 60_000;
const FIRST_ANSWER_WAIT_MS = 8_000; // longest a question waits for embeddings
const RRF_K = 60;
const FINDING_WEIGHT = 0.5;
const MAX_PER_FILE = 3;
const MAX_CONTEXT_CHARS = 24_000;
const SEVERITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

// Survives dev hot reloads. Insertion order doubles as LRU order.
const g = globalThis as unknown as { __ragIndexesV2?: Map<string, ReviewIndex> };
const indexes: Map<string, ReviewIndex> = (g.__ragIndexesV2 ??= new Map());

const sameFile = (a: string, b: string) => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);

// The path gives both retrievers file context, which helps path-oriented questions.
const chunkDoc = (c: CodeChunk) => `File: ${c.file}\n${c.text}`;

export function chunkSnapshot(snapshot: RepoSnapshot, findings: FindingRef[]) {
  const hasFinding = (p: string) => findings.some((f) => sameFile(f.file, p));
  const usable = snapshot.files.filter((f) => !isSensitiveFile(f.relativePath));
  // Files with findings first so they survive the cap.
  const files = [...usable].sort((a, b) => Number(hasFinding(b.relativePath)) - Number(hasFinding(a.relativePath)));

  const chunks: CodeChunk[] = [];
  let indexedFiles = 0;
  for (const file of files) {
    const next = chunkFile(file.relativePath, redactSecrets(file.content));
    if (chunks.length + next.length > MAX_CHUNKS) continue;
    chunks.push(...next);
    indexedFiles++;
  }
  return { chunks, coverage: { indexedFiles, totalFiles: usable.length } };
}

function getIndex(reviewId: string, snapshot: RepoSnapshot, findings: FindingRef[]): ReviewIndex {
  const snapshotKey = `${snapshot.createdAt}:${snapshot.files.length}`;
  let index = indexes.get(reviewId);

  if (!index || index.snapshotKey !== snapshotKey) {
    const { chunks, coverage } = chunkSnapshot(snapshot, findings);
    if (coverage.indexedFiles < coverage.totalFiles) {
      console.warn(`[RAG] Review ${reviewId}: indexed ${coverage.indexedFiles}/${coverage.totalFiles} files (chunk limit).`);
    }
    index = {
      snapshotKey,
      chunks,
      coverage,
      bm25: new Bm25(chunks.map(chunkDoc)),
      vectors: loadVectors(reviewId, chunks.map(chunkDoc)),
      embedding: null,
      retryAfter: 0,
    };
  }

  indexes.delete(reviewId);
  indexes.set(reviewId, index);
  while (indexes.size > MAX_CACHED_INDEXES) indexes.delete(indexes.keys().next().value!);
  return index;
}

/** Starts or resumes embedding. A partial failure is retried after a cooldown, never cached for good. */
function ensureEmbedded(reviewId: string, index: ReviewIndex): Promise<void> {
  if (config.isMockLlm) return Promise.resolve();
  if (index.embedding) return index.embedding;
  if (index.vectors.every(Boolean) || Date.now() < index.retryAfter) return Promise.resolve();

  const documents = index.chunks.map(chunkDoc);
  index.embedding = embedMissing(documents, index.vectors)
    .then(() => {
      // Skip if the review was deleted while embedding was running.
      if (indexes.get(reviewId) === index) saveVectors(reviewId, documents, index.vectors);
    })
    .catch((err) => console.warn('[RAG] Embedding failed:', (err as Error).message))
    .finally(() => {
      index.embedding = null;
      const missing = index.vectors.filter((v) => !v).length;
      if (missing) {
        index.retryAfter = Date.now() + RETRY_COOLDOWN_MS;
        console.warn(`[RAG] ${missing}/${index.chunks.length} chunks not embedded; will retry later.`);
      }
    });
  return index.embedding;
}

export function invalidateReviewIndex(reviewId: string): void {
  indexes.delete(reviewId);
}

/**
 * Follow-ups such as "how do I fix that?" say little on their own, so recent turns
 * (including files the last answer cited) are added at a lower weight.
 */
export function buildQuery(message: string, history: ChatTurn[], paths: string[]) {
  const previousUser = history.filter((t) => t.role === 'user').slice(-2).map((t) => t.content);
  const lastAnswer = [...history].reverse().find((t) => t.role === 'assistant')?.content ?? '';
  const cited = paths.filter((p) => lastAnswer.includes(p)).slice(0, 5);
  const isFollowUp = history.length > 0 && (message.trim().split(/\s+/).length < 8 || /\b(that|it|this|those|these|them|same)\b/i.test(message));

  const weights = new Map<string, number>();
  if (isFollowUp) {
    for (const t of tokenize([...previousUser, ...cited].join(' '))) weights.set(t, 0.4);
  }
  for (const t of tokenize(message)) weights.set(t, 1);

  const semantic = isFollowUp ? [...previousUser.slice(-1), ...cited, message].join('\n') : message;
  return { weights, semantic };
}

function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const ranked = (scores: Map<number, number>) => [...scores].sort((a, b) => b[1] - a[1]).map(([i]) => i);

/** Chunks that contain a finding, most severe first. Answers "what is the worst problem?". */
function findingRanking(chunks: CodeChunk[], findings: FindingRef[]): number[] {
  const ordered = [...findings].sort((a, b) => (SEVERITY_RANK[a.severity] ?? 4) - (SEVERITY_RANK[b.severity] ?? 4));
  const ids = new Set<number>();
  for (const f of ordered) {
    const line = f.start_line ?? 1;
    const i = chunks.findIndex((c) => sameFile(c.file, f.file) && line >= c.startLine && line <= c.endLine);
    if (i >= 0) ids.add(i);
  }
  return [...ids];
}

/**
 * Hybrid retrieval: BM25, embedding similarity and finding locations,
 * merged by reciprocal rank fusion so their differing score scales don't matter.
 */
export async function retrieveChunks(
  reviewId: string,
  message: string,
  snapshot: RepoSnapshot,
  findings: FindingRef[],
  { history = [], topK = 8 }: { history?: ChatTurn[]; topK?: number } = {}
): Promise<Retrieval> {
  const index = getIndex(reviewId, snapshot, findings);
  const { chunks, coverage } = index;
  if (chunks.length === 0) return { chunks: [], mode: 'keyword', coverage };

  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    ensureEmbedded(reviewId, index),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, FIRST_ANSWER_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);

  const { weights, semantic } = buildQuery(message, history, snapshot.files.map((f) => f.relativePath));
  const queryVector = index.vectors.some(Boolean) ? await embedQuery(semantic) : null;

  const lists: { ids: number[]; weight: number }[] = [
    { ids: ranked(index.bm25.score(weights)).slice(0, 50), weight: 1 },
    { ids: findingRanking(chunks, findings).slice(0, 10), weight: FINDING_WEIGHT },
  ];
  if (queryVector) {
    const similarity = new Map<number, number>();
    index.vectors.forEach((v, i) => {
      if (v) similarity.set(i, cosine(queryVector, v));
    });
    lists.push({ ids: ranked(similarity).slice(0, 50), weight: 1 });
  }

  const fused = new Map<number, number>();
  for (const { ids, weight } of lists) {
    ids.forEach((id, rank) => fused.set(id, (fused.get(id) ?? 0) + weight / (RRF_K + rank + 1)));
  }

  // A repository small enough to send whole is sent whole, so a poor match never hides code from the model.
  const sendAll = chunks.reduce((sum, c) => sum + c.text.length, 0) <= MAX_CONTEXT_CHARS;
  const order = ranked(fused);
  if (sendAll) order.push(...chunks.map((_, i) => i).filter((i) => !fused.has(i)));

  const picked: Retrieval['chunks'] = [];
  let chars = 0;
  for (const id of order) {
    const chunk = chunks[id];
    if (!sendAll && picked.filter((p) => p.file === chunk.file).length >= MAX_PER_FILE) continue;
    if (chars + chunk.text.length > MAX_CONTEXT_CHARS) continue;
    picked.push({ ...chunk, score: fused.get(id) ?? 0 });
    chars += chunk.text.length;
    if (!sendAll && picked.length >= topK) break;
  }

  return { chunks: picked, mode: queryVector ? 'hybrid' : 'keyword', coverage };
}
