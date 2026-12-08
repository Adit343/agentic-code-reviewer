import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai';
import { config } from '@/lib/config';

const BATCH = 100;
const RETRY_DELAYS_MS = [2_000, 8_000];
const REQUEST_TIMEOUT_MS = 30_000;
const QUERY_TIMEOUT_MS = 8_000;

type Fields = NonNullable<ConstructorParameters<typeof GoogleGenerativeAIEmbeddings>[0]>;

function makeEmbedder(taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY') {
  const embedder = new GoogleGenerativeAIEmbeddings({
    apiKey: config.geminiApiKey,
    model: config.geminiEmbeddingModel,
    taskType: taskType as Fields['taskType'],
    maxRetries: 1, // retries are handled here
  });
  // The library flattens newlines by default, which destroys code structure.
  embedder.stripNewLines = false;
  return embedder;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Embedding request timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fills the empty slots of `vectors`, keeping whatever succeeds.
 * The library reports a failed batch as empty vectors instead of throwing, so each result is checked.
 */
export async function embedMissing(documents: string[], vectors: (number[] | null)[]): Promise<void> {
  const embedder = makeEmbedder('RETRIEVAL_DOCUMENT');
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    const missing = documents.map((_, i) => i).filter((i) => !vectors[i]);
    if (missing.length === 0) return;
    if (attempt > 0) await sleep(RETRY_DELAYS_MS[attempt - 1]);

    for (let i = 0; i < missing.length; i += BATCH) {
      const ids = missing.slice(i, i + BATCH);
      try {
        const result = await withTimeout(embedder.embedDocuments(ids.map((id) => documents[id])), REQUEST_TIMEOUT_MS);
        const ok = ids.filter((_, j) => result[j]?.length);
        ids.forEach((id, j) => {
          if (result[j]?.length) vectors[id] = result[j];
        });
        if (ok.length === 0) break; // probably rate limited: back off instead of hammering
      } catch (err) {
        console.warn('[RAG] Embedding batch failed:', String((err as Error).message).slice(0, 160));
        break;
      }
    }
  }
}

export async function embedQuery(query: string): Promise<number[] | null> {
  try {
    const vector = await withTimeout(makeEmbedder('RETRIEVAL_QUERY').embedQuery(query), QUERY_TIMEOUT_MS);
    return vector.length ? vector : null;
  } catch (err) {
    console.warn('[RAG] Query embedding failed, using keyword search:', String((err as Error).message).slice(0, 160));
    return null;
  }
}
