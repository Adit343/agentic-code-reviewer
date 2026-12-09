/** Keeps embeddings across restarts, so a repository is only embedded once. */
import { createHash } from 'crypto';
import { config } from '@/lib/config';
import { database } from '@/lib/db';

const hashOf = (document: string) => createHash('sha256').update(`${config.geminiEmbeddingModel}\n${document}`).digest('hex');

export function loadVectors(reviewId: string, documents: string[]): (number[] | null)[] {
  const rows = database().prepare('SELECT hash, vector FROM embeddings WHERE review_id = ?').all(reviewId);
  const stored = new Map(rows.map((r) => {
    const bytes = new Uint8Array(r.vector as Uint8Array); // copied, so the float view is aligned
    return [r.hash as string, Array.from(new Float32Array(bytes.buffer))];
  }));
  return documents.map((d) => stored.get(hashOf(d)) ?? null);
}

export function saveVectors(reviewId: string, documents: string[], vectors: (number[] | null)[]): void {
  const db = database();
  const insert = db.prepare('INSERT OR REPLACE INTO embeddings (review_id, hash, vector) VALUES (?, ?, ?)');
  db.exec('BEGIN');
  try {
    vectors.forEach((v, i) => {
      if (v) insert.run(reviewId, hashOf(documents[i]), new Uint8Array(new Float32Array(v).buffer));
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
