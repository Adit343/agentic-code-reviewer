import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai';
import { config } from '@/lib/config';
import type { RepoSnapshot } from '@/services/repository/snapshot';

export interface CodeChunk {
  id: number;
  file: string;
  startLine: number;
  endLine: number;
  text: string;
}

export interface RetrievedChunk extends CodeChunk {
  score: number;
}

interface FindingRef {
  file: string;
  severity: string;
}

interface ReviewIndex {
  chunks: CodeChunk[];
  vectors: number[][] | null; // null => embeddings unavailable, lexical-only
}

const CHUNK_LINES = 60;
const CHUNK_OVERLAP = 10;
const MAX_CHUNKS = 1500; // bounds embedding cost for huge repos
const EMBED_BATCH = 100;

// Index cache survives dev hot reloads; promises dedupe concurrent builds.
const g = globalThis as unknown as { __ragIndexes?: Map<string, Promise<ReviewIndex>> };
const indexes: Map<string, Promise<ReviewIndex>> = (g.__ragIndexes ??= new Map());

export function chunkSnapshot(snapshot: RepoSnapshot, findings: FindingRef[]): CodeChunk[] {
  const hasFinding = (p: string) => findings.some(f => f.file.includes(p) || p.includes(f.file));
  // Files with findings first so they survive the MAX_CHUNKS cap.
  const files = [...snapshot.files].sort((a, b) => Number(hasFinding(b.relativePath)) - Number(hasFinding(a.relativePath)));

  const chunks: CodeChunk[] = [];
  for (const file of files) {
    const lines = file.content.split('\n');
    const step = CHUNK_LINES - CHUNK_OVERLAP;
    for (let start = 0; start < lines.length; start += step) {
      const end = Math.min(start + CHUNK_LINES, lines.length);
      const text = lines.slice(start, end).join('\n');
      if (text.trim()) {
        chunks.push({ id: chunks.length, file: file.relativePath, startLine: start + 1, endLine: end, text });
      }
      if (end >= lines.length) break;
    }
    if (chunks.length >= MAX_CHUNKS) return chunks.slice(0, MAX_CHUNKS);
  }
  return chunks;
}

function makeEmbedder() {
  return new GoogleGenerativeAIEmbeddings({
    apiKey: config.geminiApiKey,
    model: config.geminiEmbeddingModel,
  });
}

// Prefix gives the embedder file context, which helps path-oriented questions.
const chunkDoc = (c: CodeChunk) => `File: ${c.file} (lines ${c.startLine}-${c.endLine})\n${c.text}`;

async function buildIndex(snapshot: RepoSnapshot, findings: FindingRef[]): Promise<ReviewIndex> {
  const chunks = chunkSnapshot(snapshot, findings);
  if (config.isMockLlm || chunks.length === 0) return { chunks, vectors: null };

  try {
    const embedder = makeEmbedder();
    const vectors: number[][] = [];
    for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
      const batch = chunks.slice(i, i + EMBED_BATCH).map(chunkDoc);
      vectors.push(...(await embedder.embedDocuments(batch)));
    }
    return { chunks, vectors };
  } catch (err) {
    console.warn('RAG: embedding failed, falling back to lexical retrieval:', (err as Error).message);
    return { chunks, vectors: null };
  }
}

export function getReviewIndex(reviewId: string, snapshot: RepoSnapshot, findings: FindingRef[]): Promise<ReviewIndex> {
  let p = indexes.get(reviewId);
  if (!p) {
    p = buildIndex(snapshot, findings);
    indexes.set(reviewId, p);
  }
  return p;
}

export function invalidateReviewIndex(reviewId: string): void {
  indexes.delete(reviewId);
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

const STOP = new Set(['the', 'a', 'an', 'is', 'are', 'in', 'of', 'to', 'and', 'or', 'how', 'what', 'where', 'why', 'does', 'do', 'this', 'that', 'it', 'for', 'with', 'me', 'my', 'can', 'you', 'fix', 'explain']);

function lexicalScore(query: string, chunk: CodeChunk): number {
  const terms = query.toLowerCase().match(/[a-z0-9_./-]{3,}/g)?.filter(t => !STOP.has(t)) ?? [];
  if (terms.length === 0) return 0;
  const hay = (chunk.file + '\n' + chunk.text).toLowerCase();
  const hits = terms.filter(t => hay.includes(t)).length;
  return hits / terms.length;
}

/**
 * Hybrid retrieval: semantic cosine similarity (when embeddings exist) blended
 * with lexical overlap, plus a small boost for chunks in files that have findings.
 */
export async function retrieveChunks(
  reviewId: string,
  query: string,
  snapshot: RepoSnapshot,
  findings: FindingRef[],
  topK = 6
): Promise<RetrievedChunk[]> {
  const index = await getReviewIndex(reviewId, snapshot, findings);
  if (index.chunks.length === 0) return [];

  let queryVec: number[] | null = null;
  if (index.vectors) {
    try {
      queryVec = await new GoogleGenerativeAIEmbeddings({
        apiKey: config.geminiApiKey,
        model: config.geminiEmbeddingModel,
      }).embedQuery(query);
    } catch (err) {
      console.warn('RAG: query embedding failed, using lexical retrieval:', (err as Error).message);
    }
  }

  const scored = index.chunks.map((chunk, i) => {
    const lex = lexicalScore(query, chunk);
    const sem = queryVec && index.vectors ? cosine(queryVec, index.vectors[i]) : 0;
    const finding = findings.find(f => f.file.includes(chunk.file) || chunk.file.includes(f.file));
    const boost = finding ? (['critical', 'high'].includes(finding.severity) ? 0.06 : 0.03) : 0;
    const score = queryVec ? 0.75 * sem + 0.25 * lex + boost : lex + boost;
    return { ...chunk, score };
  });

  return scored.sort((a, b) => b.score - a.score).slice(0, topK).filter(c => c.score > 0);
}
