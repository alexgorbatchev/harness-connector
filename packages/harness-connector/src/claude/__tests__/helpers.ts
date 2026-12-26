import type {
  ModelInfo,
  ModelUsage,
  Options,
  SDKControlGetUsageResponse,
  SDKControlInitializeResponse,
  SDKAssistantMessage,
  SDKElicitationCompleteMessage,
  SDKMessage,
  SDKPartialAssistantMessage,
  SDKResultError,
  SDKResultSuccess,
  SDKSystemMessage,
  SDKUserMessage,
  TerminalReason,
} from "@anthropic-ai/claude-agent-sdk";

import { Effect, Fiber, Stream } from "effect";

import type { IAgentThread } from "../../IAgentThread";
import type { AgentEvent, ApprovalDecision, ThreadOptions, ToolCallItem, UserInputResponse } from "../../types";
import {
  makeClaudeConnector,
  type ClaudeQuery,
  type ClaudeQueryParams,
  type ClaudeSession,
} from "../makeClaudeConnector";

type BetaMessage = SDKAssistantMessage["message"];
type BetaContentBlock = BetaMessage["content"][number];
type BetaUsage = BetaMessage["usage"];
type StreamEvent = SDKPartialAssistantMessage["event"];
type NonNullableUsage = SDKResultSuccess["usage"];

/** What a scripted fake Claude session can do: read prompts the connector sends and emit SDK messages. */
export type FakeClaudeContext = {
  options: Options;
  nextPrompt: () => Promise<SDKUserMessage>;
  emit: (message: SDKMessage) => void;
  interrupts: () => number;
};

export type FakeClaudeScript = (context: FakeClaudeContext) => Promise<void>;

type Waiter<A> = (item: IteratorResult<A, undefined>) => void;
type Condition = () => boolean;

class Channel<A> {
  readonly #items: A[] = [];
  readonly #waiters: Waiter<A>[] = [];
  #isClosed = false;

  push(item: A): void {
    const waiter = this.#waiters.shift();
    if (waiter) waiter({ done: false, value: item });
    else this.#items.push(item);
  }

  close(): void {
    this.#isClosed = true;
    for (const waiter of this.#waiters.splice(0)) waiter({ done: true, value: undefined });
  }

  next(): Promise<IteratorResult<A, undefined>> {
    const item = this.#items.shift();
    if (item !== undefined) return Promise.resolve({ done: false, value: item });
    if (this.#isClosed) return Promise.resolve({ done: true, value: undefined });
    return new Promise((resolve) => this.#waiters.push(resolve));
  }
}

/** Answers for the control requests `getStatus` and `getUsageLimits` send; omitted ones reject. */
export type FakeClaudeProbe = {
  initialize?: SDKControlInitializeResponse;
  models?: ModelInfo[];
  usage?: SDKControlGetUsageResponse;
};

/** Builds a `ClaudeQuery` that runs `script` instead of spawning the Claude Code CLI. */
export function createFakeClaudeQuery(script: FakeClaudeScript, probe: FakeClaudeProbe = {}): ClaudeQuery {
  return (params: ClaudeQueryParams): ClaudeSession => {
    const output = new Channel<SDKMessage>();
    const prompts = new Channel<SDKUserMessage>();
    let interrupts = 0;
    void (async () => {
      for await (const prompt of params.prompt) prompts.push(prompt);
      prompts.close();
    })();
    const context: FakeClaudeContext = {
      options: params.options,
      nextPrompt: async () => {
        const result = await prompts.next();
        if (result.done) throw new Error("The connector closed the prompt stream.");
        return result.value;
      },
      emit: (message) => output.push(message),
      interrupts: () => interrupts,
    };
    void script(context).finally(() => output.close());
    const answer = <A>(value: A | undefined): Promise<A> =>
      value === undefined ? Promise.reject(new Error("Not scripted in this fake session.")) : Promise.resolve(value);
    return {
      [Symbol.asyncIterator]: () => ({ next: () => output.next() }),
      interrupt: async () => {
        interrupts += 1;
        return undefined;
      },
      initializationResult: () => answer(probe.initialize),
      supportedModels: () => answer(probe.models),
      usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: () => answer(probe.usage),
    };
  };
}

const SESSION_ID = "session-1";
const UUID_PREFIX = "00000000-0000-4000-8000-";

function uuid(index: number): `${string}-${string}-${string}-${string}-${string}` {
  return `${UUID_PREFIX}${String(index).padStart(12, "0")}`;
}

let uuidCounter = 0;
const nextUuid = () => uuid(++uuidCounter);

function betaUsage(inputTokens: number, outputTokens: number): BetaUsage {
  return {
    cache_creation: null,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    fallback_credit: null,
    inference_geo: null,
    input_tokens: inputTokens,
    iterations: null,
    output_tokens: outputTokens,
    output_tokens_details: null,
    server_tool_use: null,
    service_tier: null,
    speed: null,
  };
}

function resultUsage(): NonNullableUsage {
  return {
    cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 },
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    fallback_credit: { status: { type: "not_applied", reason: "not_enabled" } },
    inference_geo: "us",
    input_tokens: 0,
    iterations: [],
    output_tokens: 0,
    output_tokens_details: { thinking_tokens: 0 },
    server_tool_use: { web_fetch_requests: 0, web_search_requests: 0 },
    service_tier: "standard",
    speed: "standard",
  };
}

function betaMessage(id: string, content: BetaContentBlock[]): BetaMessage {
  return {
    id,
    container: null,
    content,
    context_management: null,
    diagnostics: null,
    model: "claude-test",
    role: "assistant",
    stop_details: null,
    stop_reason: "end_turn",
    stop_sequence: null,
    type: "message",
    usage: betaUsage(100, 20),
  };
}

export function systemInit(model: string): SDKSystemMessage {
  return {
    type: "system",
    subtype: "init",
    apiKeySource: "none",
    claude_code_version: "2.1.0",
    cwd: "/tmp",
    tools: [],
    mcp_servers: [],
    model,
    permissionMode: "default",
    slash_commands: [],
    output_style: "default",
    skills: [],
    plugins: [],
    uuid: nextUuid(),
    session_id: SESSION_ID,
  };
}

export function textBlock(text: string): BetaContentBlock {
  return { type: "text", text, citations: null };
}

export function toolUseBlock(id: string, name: string, input: Record<string, unknown>): BetaContentBlock {
  return { type: "tool_use", id, name, input, caller: { type: "direct" } };
}

export function assistant(messageId: string, content: BetaContentBlock[]): SDKAssistantMessage {
  return {
    type: "assistant",
    message: betaMessage(messageId, content),
    parent_tool_use_id: null,
    uuid: nextUuid(),
    session_id: SESSION_ID,
  };
}

export function streamEvent(event: StreamEvent): SDKPartialAssistantMessage {
  return { type: "stream_event", event, parent_tool_use_id: null, uuid: nextUuid(), session_id: SESSION_ID };
}

export function messageStart(messageId: string): StreamEvent {
  return { type: "message_start", message: betaMessage(messageId, []) };
}

export function textBlockStart(index: number): StreamEvent {
  return { type: "content_block_start", index, content_block: textBlock("") };
}

export function textDelta(index: number, text: string): StreamEvent {
  return { type: "content_block_delta", index, delta: { type: "text_delta", text } };
}

export function toolResult(toolUseId: string, text: string, isError: boolean, toolUseResult?: unknown): SDKUserMessage {
  return {
    type: "user",
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: toolUseId, content: text, is_error: isError }],
    },
    parent_tool_use_id: null,
    session_id: SESSION_ID,
    ...(toolUseResult === undefined ? {} : { tool_use_result: toolUseResult }),
  };
}

function modelUsage(inputTokens: number, outputTokens: number): Record<string, ModelUsage> {
  return {
    "claude-test": {
      inputTokens,
      outputTokens,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      webSearchRequests: 0,
      costUSD: 0,
      contextWindow: 200_000,
      maxOutputTokens: 64_000,
    },
  };
}

export type ResultOptions = {
  totalCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  terminalReason?: TerminalReason;
  queuedTurnCount?: number;
};

export function resultSuccess(options: ResultOptions): SDKResultSuccess {
  return {
    type: "result",
    subtype: "success",
    duration_ms: 10,
    duration_api_ms: 10,
    is_error: false,
    num_turns: 1,
    result: "",
    stop_reason: "end_turn",
    total_cost_usd: options.totalCostUsd,
    usage: resultUsage(),
    modelUsage: modelUsage(options.inputTokens, options.outputTokens),
    permission_denials: [],
    uuid: nextUuid(),
    session_id: SESSION_ID,
    ...(options.terminalReason ? { terminal_reason: options.terminalReason } : {}),
    ...(options.queuedTurnCount === undefined ? {} : { queued_turn_count: options.queuedTurnCount }),
  };
}

export function resultAborted(options: ResultOptions): SDKResultError {
  return {
    type: "result",
    subtype: "error_during_execution",
    duration_ms: 10,
    duration_api_ms: 10,
    is_error: true,
    num_turns: 1,
    stop_reason: null,
    total_cost_usd: options.totalCostUsd,
    usage: resultUsage(),
    modelUsage: modelUsage(options.inputTokens, options.outputTokens),
    permission_denials: [],
    errors: [],
    uuid: nextUuid(),
    session_id: SESSION_ID,
    ...(options.terminalReason ? { terminal_reason: options.terminalReason } : {}),
  };
}

export function elicitationComplete(elicitationId: string): SDKElicitationCompleteMessage {
  return {
    type: "system",
    subtype: "elicitation_complete",
    mcp_server_name: "docs",
    elicitation_id: elicitationId,
    uuid: nextUuid(),
    session_id: SESSION_ID,
  };
}

type CanUseToolContext = Parameters<NonNullable<Options["canUseTool"]>>[2];
type ElicitationRequest = Parameters<NonNullable<Options["onElicitation"]>>[0];

/** Calls the connector's `canUseTool` the way the CLI does for a tool permission prompt. */
export function callCanUseTool(
  context: FakeClaudeContext,
  toolName: string,
  input: Record<string, unknown>,
  requestId: string,
) {
  const canUseTool = context.options.canUseTool;
  if (!canUseTool) throw new Error("The connector did not register canUseTool.");
  const permissionContext: CanUseToolContext = {
    signal: new AbortController().signal,
    toolUseID: `toolu_${requestId}`,
    requestId,
    suggestions: [],
  };
  return canUseTool(toolName, input, permissionContext);
}

/** Calls the connector's `onElicitation` the way the CLI does for an MCP elicitation. */
export function callOnElicitation(context: FakeClaudeContext, request: ElicitationRequest) {
  const onElicitation = context.options.onElicitation;
  if (!onElicitation) throw new Error("The connector did not register onElicitation.");
  return onElicitation(request, { signal: new AbortController().signal, requestId: "elicitation-request" });
}

/** Resolves once `condition` holds, polling the fake session's state. */
export async function waitFor(condition: Condition): Promise<void> {
  while (!condition()) await Bun.sleep(5);
}

export type ResponderSpec = {
  approval?: ApprovalDecision;
  input?: UserInputResponse;
  /** Steers with this text when the first item starts. */
  steer?: string;
  /** Interrupts once an assistant message completes. */
  interruptOnReply?: boolean;
};

/** Answers thread events the way a UI would, per `spec`. */
function respond(spec: ResponderSpec, thread: IAgentThread, event: AgentEvent): Effect.Effect<void, unknown> {
  if (event.type === "approval.requested" && spec.approval) {
    return thread.respondToApproval(event.request.requestId, spec.approval);
  }
  if (event.type === "input.requested" && spec.input) return thread.respondToInput(event.request.requestId, spec.input);
  if (event.type === "item.started" && spec.steer) return thread.steer({ text: spec.steer });
  if (event.type === "item.completed" && event.item.kind === "assistantMessage" && spec.interruptOnReply) {
    return thread.interrupt;
  }
  return Effect.void;
}

/** Runs one thread against a scripted session and collects events until `completedTurns` turns finish. */
export function runFakeThread(
  script: FakeClaudeScript,
  spec: ResponderSpec,
  completedTurns: number,
  threadOptions: Partial<ThreadOptions> = {},
): Promise<readonly AgentEvent[]> {
  const connector = makeClaudeConnector({ executablePath: "/bin/true", query: createFakeClaudeQuery(script) });
  return Effect.runPromise(
    Effect.gen(function* () {
      const thread = yield* connector.startThread({ cwd: "/tmp", permissionMode: "ask", ...threadOptions });
      const events = yield* thread.subscribe;
      const responses = yield* thread.subscribe;
      let completed = 0;
      const collector = yield* events.pipe(
        Stream.takeUntil((event) => event.type === "turn.completed" && ++completed === completedTurns),
        Stream.runCollect,
        Effect.forkChild,
      );
      yield* responses.pipe(
        Stream.runForEach((event) => Effect.ignore(respond(spec, thread, event))),
        Effect.forkChild,
      );
      yield* thread.sendMessage({ text: "hi" });
      return yield* Fiber.join(collector);
    }).pipe(Effect.scoped),
  );
}

/** Replaces generated turn ids with `turn-1`, `turn-2`, … in order of first appearance. */
export function normalizeTurnIds(events: readonly AgentEvent[]): unknown[] {
  const ids = new Map<string, string>();
  const text = JSON.stringify(events).replace(/turn:[0-9a-f-]{36}/g, (id) => {
    const known = ids.get(id) ?? `turn-${ids.size + 1}`;
    ids.set(id, known);
    return known;
  });
  const normalized: unknown[] = JSON.parse(text);
  return normalized;
}

/** The `toolCall` items of `item.completed` events, in order. */
export function completedToolCalls(events: readonly AgentEvent[]): ToolCallItem[] {
  return events.flatMap((event) =>
    event.type === "item.completed" && event.item.kind === "toolCall" ? [event.item] : [],
  );
}

/** Builds an initialize response with no commands, agents, or models beyond `account`. */
export function initializeResponse(account: SDKControlInitializeResponse["account"]): SDKControlInitializeResponse {
  return { commands: [], agents: [], output_style: "default", available_output_styles: [], models: [], account };
}
