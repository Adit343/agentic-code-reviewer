import { AIMessage, BaseMessage, HumanMessage, SystemMessage } from '@langchain/core/messages';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { END, MessagesAnnotation, START, StateGraph } from '@langchain/langgraph';
import { ToolNode } from '@langchain/langgraph/prebuilt';
import { candidateModels, createChatModel, isModelUnavailable, withTimeout } from './modelClient';
import { coolDown, healthyFirst, isStalledOrExhausted } from './modelHealth';

const RETRY_DELAYS_MS = [4_000, 12_000];
const CALL_TIMEOUT_MS = 60_000;
const TRANSIENT = /429|quota|rate.?limit|resource.?exhausted|503|overloaded|unavailable|fetch failed|timed out|ECONNRESET/i;

/** With another model still to try, a stall or quota error moves on at once instead of retrying. */
async function withRetries<T>(fn: () => Promise<T>, hasFallback: boolean): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (hasFallback && isStalledOrExhausted(err)) throw err;
      if (attempt >= RETRY_DELAYS_MS.length || !TRANSIENT.test(String((err as Error)?.message || err))) throw err;
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
    }
  }
}

export interface ToolAgentOptions {
  system: string;
  request: string;
  tools: StructuredToolInterface[];
  /** Tools that report results. Only these are allowed once the agent has to wrap up. */
  reportingTools: string[];
  /** True once a tool has recorded that the agent is finished. */
  isDone: () => boolean;
  maxTurns: number;
  shouldStop: () => boolean;
  onToolCall?: (name: string, args: Record<string, unknown>) => void;
}

/**
 * A tool-calling agent: the model chooses tools until it is done or runs out of turns.
 *
 *   START -> agent <-> tools -> END
 */
async function runOnModel(modelName: string, o: ToolAgentOptions, hasFallback: boolean): Promise<void> {
  let turns = 0;

  // Retries are handled by withRetries, so the SDK's own are kept to a minimum.
  const chat = createChatModel(modelName, 1);
  const anyTool = chat.bindTools(o.tools);
  const reportOnly = chat.bindTools(o.tools).withConfig({ allowedFunctionNames: o.reportingTools });

  const agent = async ({ messages }: typeof MessagesAnnotation.State) => {
    turns++;
    // A trailing AI message means the model replied in prose instead of calling a tool.
    const repliedInProse = AIMessage.isInstance(messages[messages.length - 1]);
    const nudge: BaseMessage[] = repliedInProse ? [new HumanMessage(`Call ${o.reportingTools.join(' or ')} now.`)] : [];
    // Force a report after prose, or on the last turn.
    const model = repliedInProse || turns >= o.maxTurns ? reportOnly : anyTool;

    const reply = await withRetries(() => withTimeout(model.invoke([...messages, ...nudge]), CALL_TIMEOUT_MS), hasFallback);
    for (const call of reply.tool_calls ?? []) o.onToolCall?.(call.name, call.args);
    return { messages: [...nudge, reply] };
  };

  const canContinue = () => turns < o.maxTurns && !o.shouldStop();

  const app = new StateGraph(MessagesAnnotation)
    .addNode('agent', agent)
    .addNode('tools', new ToolNode(o.tools))
    .addEdge(START, 'agent')
    .addConditionalEdges(
      'agent',
      ({ messages }) => {
        if ((messages[messages.length - 1] as AIMessage).tool_calls?.length) return 'tools';
        return canContinue() ? 'agent' : END;
      },
      ['tools', 'agent', END]
    )
    .addConditionalEdges('tools', () => (!o.isDone() && canContinue() ? 'agent' : END), ['agent', END])
    .compile();

  await app.invoke(
    { messages: [new SystemMessage(o.system), new HumanMessage(o.request)] },
    { recursionLimit: o.maxTurns * 2 + 2 }
  );
}

/** Runs the agent, restarting on the next candidate model if one is unavailable, overloaded or hanging. */
export async function runToolAgent(options: ToolAgentOptions): Promise<void> {
  let lastErr: unknown;
  const models = healthyFirst(candidateModels());
  for (const [i, modelName] of models.entries()) {
    try {
      return await runOnModel(modelName, options, i < models.length - 1);
    } catch (err) {
      const worthFallingBack = isModelUnavailable(err) || TRANSIENT.test(String((err as Error)?.message));
      if (options.shouldStop() || !worthFallingBack) throw err;
      coolDown(modelName, err);
      lastErr = err;
    }
  }
  throw lastErr || new Error('No Gemini model available.');
}
