import { describe, it, expect, vi } from 'vitest';
vi.mock('@/lib/config', () => ({ config: { isMockLlm: true, geminiApiKey: '', geminiEmbeddingModel: 'x' } }));
import { chunkSnapshot, retrieveChunks } from './ragIndex';

const snapshot = {
  reviewId: 'r1', createdAt: '', workspaceRoot: '',
  files: [
    { relativePath: 'src/auth.ts', content: Array.from({ length: 130 }, (_, i) => `const line${i} = 'password';`).join('\n'), language: 'ts', lineCount: 130, sizeBytes: 1 },
    { relativePath: 'src/util.ts', content: 'export const add = (a, b) => a + b;', language: 'ts', lineCount: 1, sizeBytes: 1 },
  ],
} as never;

describe('rag index', () => {
  it('chunks files with overlap', () => {
    const c = chunkSnapshot(snapshot, []);
    expect(c.filter(x => x.file === 'src/auth.ts').length).toBe(3);
    expect(c[1].startLine).toBe(51);
  });
  it('retrieves lexically when embeddings unavailable', async () => {
    const r = await retrieveChunks('r1', 'password handling in auth', snapshot, []);
    expect(r[0].file).toBe('src/auth.ts');
  });
});
