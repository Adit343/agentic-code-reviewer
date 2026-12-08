/**
 * BM25 keyword ranking with identifier-aware tokenisation, so "user password" matches `getUserPassword`.
 */

const K1 = 1.2;
const B = 0.75;

const STOP = new Set(['the', 'an', 'is', 'are', 'in', 'of', 'to', 'and', 'or', 'how', 'what', 'where', 'why', 'does', 'do', 'this', 'that', 'it', 'for', 'with', 'me', 'my', 'can', 'you', 'fix', 'explain', 'we', 'be', 'on', 'which', 'should', 'there', 'any', 'about']);

export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const word of text.match(/[A-Za-z0-9_$]+/g) ?? []) {
    const parts = word
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .split(/[_$\s]+/)
      .filter(Boolean);
    // Keep the whole identifier too, so exact matches outrank partial ones.
    const all = parts.length > 1 ? [word, ...parts] : [word];
    for (const t of all) {
      const lower = t.toLowerCase();
      if (lower.length > 1 && !STOP.has(lower)) tokens.push(lower);
    }
  }
  return tokens;
}

export class Bm25 {
  private postings = new Map<string, [doc: number, tf: number][]>();
  private lengths: number[];
  private avgLength: number;

  constructor(documents: string[]) {
    this.lengths = documents.map((text, doc) => {
      const tokens = tokenize(text);
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const [term, count] of tf) {
        const list = this.postings.get(term);
        if (list) list.push([doc, count]);
        else this.postings.set(term, [[doc, count]]);
      }
      return tokens.length;
    });
    this.avgLength = this.lengths.reduce((a, b) => a + b, 0) / (documents.length || 1) || 1;
  }

  /** Scores for matching documents only. `weights` maps a query term to its importance. */
  score(weights: Map<string, number>): Map<number, number> {
    const scores = new Map<number, number>();
    const n = this.lengths.length;
    for (const [term, weight] of weights) {
      const list = this.postings.get(term);
      if (!list) continue;
      const idf = Math.log(1 + (n - list.length + 0.5) / (list.length + 0.5));
      for (const [doc, tf] of list) {
        const norm = tf + K1 * (1 - B + (B * this.lengths[doc]) / this.avgLength);
        scores.set(doc, (scores.get(doc) ?? 0) + weight * idf * ((tf * (K1 + 1)) / norm));
      }
    }
    return scores;
  }
}
