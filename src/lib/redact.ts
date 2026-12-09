/**
 * Keeps credentials out of the embedding API and the chat prompt.
 */

const SENSITIVE_FILE = [
  /(^|\/)\.env(\.|$)/i,
  /(^|\/)\.(npmrc|netrc|pypirc|htpasswd)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/i,
  /\.(pem|key|p12|pfx|jks|keystore|tfstate|tfvars)$/i,
  /(^|\/)(credentials|secrets?|service[-_]?account[^/]*)\.(json|ya?ml|toml)$/i,
];

export const isSensitiveFile = (path: string) => SENSITIVE_FILE.some((p) => p.test(path));

const REDACTED = '[REDACTED]';

// Well-known key formats. Matches never span lines, except private key blocks,
// which keep their line count so citations stay accurate.
const TOKEN_PATTERNS = [
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{40,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\b[rs]k_live_[A-Za-z0-9]{20,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];

const PRIVATE_KEY_BLOCK = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g;
// password = "literal", API_KEY: 'literal'
const ASSIGNED_LITERAL = /((?:password|passwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|token)[A-Za-z0-9_]*["']?\s*[:=]\s*)(["'`])([^"'`\n]{8,})\2/gi;
// postgres://user:password@host
const URL_PASSWORD = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"']+:)[^\s@"'/]+(@)/gi;

export function redactSecrets(text: string): string {
  let out = text.replace(PRIVATE_KEY_BLOCK, (block) => REDACTED + '\n'.repeat(block.split('\n').length - 1));
  for (const pattern of TOKEN_PATTERNS) out = out.replace(pattern, REDACTED);
  return out
    .replace(ASSIGNED_LITERAL, (_m, lhs, quote) => `${lhs}${quote}${REDACTED}${quote}`)
    .replace(URL_PASSWORD, `$1${REDACTED}$2`);
}

/**
 * Redaction for agents whose answers must match the real code (fixes). Each hidden value gets a
 * numbered placeholder, and `restore` puts the originals back into what the model returns.
 */
export function redactReversible(text: string): { text: string; restore: (answer: string) => string } {
  const hidden: string[] = [];
  const hide = (value: string) => `__SECRET_${hidden.push(value) - 1}__`;

  let out = text.replace(PRIVATE_KEY_BLOCK, (block) => hide(block));
  for (const pattern of TOKEN_PATTERNS) out = out.replace(pattern, (token) => hide(token));
  out = out
    .replace(ASSIGNED_LITERAL, (match, lhs, quote, value) => (value.includes('__SECRET_') ? match : `${lhs}${quote}${hide(value)}${quote}`))
    .replace(URL_PASSWORD, (match, prefix, at) => `${prefix}${hide(match.slice(prefix.length, -at.length))}${at}`);

  return {
    text: out,
    restore: (answer) => answer.replace(/__SECRET_(\d+)__/g, (placeholder, i) => hidden[Number(i)] ?? placeholder),
  };
}
