import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { SnapshotFile } from '@/services/repository/snapshot';

const MAX_READ_LINES = 150;
const MAX_MATCHES = 40;
const MAX_LISTED_FILES = 100;
const MAX_LINE_CHARS = 300;

/** Env files often hold live secrets; the model has no need to see them. */
export const isSecretFile = (path: string) => /(^|\/)\.env(\.|$)/i.test(path);

const clip = (line: string) => (line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…` : line);

/**
 * Read-only tools the model can call while investigating a finding.
 *
 * They only see the in-memory repository snapshot. The arguments are chosen by a model that has read
 * untrusted repository text, so there is deliberately no filesystem access and no regex evaluation.
 */
export function createInvestigationTools(snapshot: SnapshotFile[]) {
  const files = new Map(snapshot.filter((f) => !isSecretFile(f.relativePath)).map((f) => [f.relativePath, f.content]));

  const readFile = tool(
    async ({ path, start_line, end_line }) => {
      const content = files.get(path.replace(/^\.\//, ''));
      if (content === undefined) return `No such file: ${path}. Use find_files to look up the correct path.`;
      const lines = content.split('\n');
      const start = Math.max(1, start_line ?? 1);
      const end = Math.min(lines.length, end_line ?? start + MAX_READ_LINES - 1, start + MAX_READ_LINES - 1);
      const body = lines.slice(start - 1, end).map((l, i) => `${start + i}: ${clip(l)}`).join('\n');
      return `${path} (lines ${start}-${end} of ${lines.length})\n${body}`;
    },
    {
      name: 'read_file',
      description: `Read part of a repository file, at most ${MAX_READ_LINES} lines per call.`,
      schema: z.object({
        path: z.string().describe('Repository-relative file path'),
        start_line: z.number().int().optional(),
        end_line: z.number().int().optional(),
      }),
    }
  );

  const searchCode = tool(
    async ({ text, path_contains }) => {
      const needle = text.toLowerCase();
      const matches: string[] = [];
      for (const [path, content] of files) {
        if (path_contains && !path.includes(path_contains)) continue;
        const lines = content.split('\n');
        for (let i = 0; i < lines.length && matches.length < MAX_MATCHES; i++) {
          if (lines[i].toLowerCase().includes(needle)) matches.push(`${path}:${i + 1}: ${clip(lines[i].trim())}`);
        }
        if (matches.length >= MAX_MATCHES) break;
      }
      return matches.length ? matches.join('\n') : 'No matches.';
    },
    {
      name: 'search_code',
      description: 'Case-insensitive plain-text search (not regex) across the repository. Use it to find callers, definitions, validators and sanitisers.',
      schema: z.object({
        text: z.string().min(2),
        path_contains: z.string().optional().describe('Only search files whose path contains this'),
      }),
    }
  );

  const findFiles = tool(
    async ({ path_contains }) => {
      const found = [...files.keys()].filter((p) => !path_contains || p.toLowerCase().includes(path_contains.toLowerCase()));
      return found.length ? found.slice(0, MAX_LISTED_FILES).join('\n') : 'No files match.';
    },
    {
      name: 'find_files',
      description: 'List repository file paths, optionally filtered by a substring.',
      schema: z.object({ path_contains: z.string().optional() }),
    }
  );

  return [readFile, searchCode, findFiles];
}
