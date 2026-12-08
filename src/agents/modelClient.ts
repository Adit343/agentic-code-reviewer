import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { config } from '@/lib/config';

const DEFAULT_TIMEOUT_MS = 90_000;

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Model call timed out after ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Models to try, in order of preference. */
export function candidateModels(): string[] {
  return Array.from(
    new Set([config.geminiModel, config.geminiChatModel, 'gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-flash-lite-latest'])
  ).filter(Boolean);
}

export function createChatModel(model: string, maxRetries?: number): ChatGoogleGenerativeAI {
  return new ChatGoogleGenerativeAI({ apiKey: config.geminiApiKey, model, temperature: 0, maxRetries });
}

/** True when another candidate model is worth trying. */
export function isModelUnavailable(err: unknown): boolean {
  return /404|not found|ModelService|no longer available|429|Quota/i.test(String((err as Error)?.message || ''));
}

/** One deterministic (temperature 0) model call, falling back through candidate models if one is unavailable. */
export async function askModel(prompt: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<string> {
  let lastErr: any = null;
  for (const modelName of candidateModels()) {
    try {
      const model = createChatModel(modelName);
      // The SDK does not reliably honour abort signals, so enforce the timeout ourselves.
      const response = await withTimeout(model.invoke(prompt), timeoutMs);
      return typeof response.content === 'string'
        ? response.content
        : (response.content as any[]).map((c) => c.text || '').join('');
    } catch (err: any) {
      lastErr = err;
      if (!isModelUnavailable(err)) throw err;
    }
  }
  throw lastErr || new Error('No Gemini model available.');
}
