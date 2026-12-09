/**
 * SQLite persistence (built into Node). One JSON document per row, plus cached embedding vectors.
 */
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

const g = globalThis as unknown as { __reviewerDb?: DatabaseSync };

function open(): DatabaseSync {
  // Tests use a throwaway database; DATA_DIR must be on a persistent disk in production.
  let file = ':memory:';
  if (!process.env.VITEST) {
    const dir = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || '.data');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); // holds source code
    file = path.join(/*turbopackIgnore: true*/ dir, 'reviewer.db');
    // Owner-only, even if the folder already existed with wider access. SQLite's side files inherit this.
    fs.closeSync(fs.openSync(/*turbopackIgnore: true*/ file, 'a', 0o600));
    fs.chmodSync(/*turbopackIgnore: true*/ file, 0o600);
  }
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS documents (kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (kind, id));
    CREATE TABLE IF NOT EXISTS embeddings (review_id TEXT NOT NULL, hash TEXT NOT NULL, vector BLOB NOT NULL, PRIMARY KEY (review_id, hash));
  `);
  return db;
}

/** Opened on first use, so importing this module (for example during `next build`) touches nothing. */
export const database = () => (g.__reviewerDb ??= open());

/** A Map backed by SQLite. Reads return the cached object, so in-process references stay shared. */
export class Table<V> {
  private cache = new Map<string, V>();

  constructor(private kind: string) {}

  get(id: string): V | undefined {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const row = database().prepare('SELECT body FROM documents WHERE kind = ? AND id = ?').get(this.kind, id);
    if (!row) return undefined;
    const value = JSON.parse(row.body as string) as V;
    this.cache.set(id, value);
    return value;
  }

  /** `persisted` lets the stored copy differ from the live one, e.g. to leave secrets off disk. */
  set(id: string, value: V, persisted: V = value): void {
    database()
      .prepare('INSERT INTO documents (kind, id, body) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET body = excluded.body')
      .run(this.kind, id, JSON.stringify(persisted));
    this.cache.set(id, value);
  }

  delete(id: string): boolean {
    this.cache.delete(id);
    return database().prepare('DELETE FROM documents WHERE kind = ? AND id = ?').run(this.kind, id).changes > 0;
  }

  ids(): string[] {
    return database().prepare('SELECT id FROM documents WHERE kind = ?').all(this.kind).map((r) => r.id as string);
  }

  values(): V[] {
    return this.ids().map((id) => this.get(id)!);
  }
}
