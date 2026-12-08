/**
 * Structure-aware chunking: cuts at top-level declarations so functions and classes stay whole.
 * Works from indentation and keywords, so it needs no per-language parser.
 */

export interface CodeChunk {
  file: string;
  startLine: number;
  endLine: number;
  text: string;
}

export const MAX_CHUNK_LINES = 80;
export const MAX_CHUNK_CHARS = 4000; // stays within the embedding model's input limit
const OVERLAP_LINES = 10; // only used when one declaration is too big for a single chunk
const MAX_LINE_CHARS = 500; // minified lines would otherwise swallow the budget

const DECLARATION = /^(export\s+)?(default\s+)?(public\s+|private\s+|protected\s+|internal\s+|pub\s+|static\s+|abstract\s+|final\s+|declare\s+)*(async\s+)?(function|class|interface|type|enum|const|let|var|def|func|fn|impl|struct|trait|module|namespace|CREATE)\b/;
const LEAD_IN = /^\s*(\/\/|\/\*|\*|#|@|--)/; // comments and decorators belong to what follows
const MARKDOWN_HEADING = /^#{1,6}\s/;

function boundaries(lines: string[], isMarkdown: boolean): number[] {
  const starts = new Set([0]);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const isStart = isMarkdown
      ? MARKDOWN_HEADING.test(line)
      : DECLARATION.test(line) || (!lines[i - 1].trim() && /^[A-Za-z_$]/.test(line));
    if (!isStart) continue;

    let start = i;
    while (!isMarkdown && start > 0 && lines[start - 1].trim() && LEAD_IN.test(lines[start - 1])) start--;
    starts.add(start);
  }
  return [...starts].sort((a, b) => a - b);
}

/** Exclusive end of the largest window from `start` that fits both limits. */
function fitEnd(lines: string[], start: number, limit: number): number {
  let chars = 0;
  let end = start;
  while (end < limit && end - start < MAX_CHUNK_LINES) {
    chars += lines[end].length + 1;
    if (chars > MAX_CHUNK_CHARS && end > start) break;
    end++;
  }
  return end;
}

export function chunkFile(file: string, content: string): CodeChunk[] {
  const lines = content.split('\n').map((l) => (l.length > MAX_LINE_CHARS ? `${l.slice(0, MAX_LINE_CHARS)}…` : l));
  const starts = boundaries(lines, /\.mdx?$/i.test(file));
  const chunks: CodeChunk[] = [];

  const emit = (start: number, end: number) => {
    const text = lines.slice(start, end).join('\n');
    if (text.trim()) chunks.push({ file, startLine: start + 1, endLine: end, text });
  };

  // Pack neighbouring declarations together while they fit.
  let from = 0;
  for (let i = 0; i < starts.length; i++) {
    const segStart = starts[i];
    const segEnd = starts[i + 1] ?? lines.length;
    if (fitEnd(lines, from, segEnd) === segEnd) continue;

    if (segStart > from) {
      emit(from, segStart);
      from = segStart;
    }
    // A single oversized declaration is split into overlapping windows.
    while (fitEnd(lines, from, segEnd) < segEnd) {
      const end = fitEnd(lines, from, segEnd);
      emit(from, end);
      from = Math.max(from + 1, end - OVERLAP_LINES);
    }
  }
  emit(from, lines.length);
  return chunks;
}
