import {
  query,
  type CanUseTool,
  type ModelUsage,
  type OnElicitation,
  type Options,
  type PermissionMode as ClaudePermissionMode,
  type PermissionResult,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { Deferred, Effect, Queue, Stream } from "effect";
import type { Cause } from "effect";

import { ConnectorError } from "../ConnectorError";
import type { IAgentConnector } from "../IAgentConnector";
import type { IAgentThread } from "../IAgentThread";
import { childEnvironment } from "../internal/childEnvironment";
import { answersToElicitationContent, elicitationSchemaToQuestions } from "../internal/elicitationQuestions";
import { makeEventHub } from "../internal/eventHub";
import { readExecutableVersion } from "../internal/readExecutableVersion";
import { validateThreadOptions } from "../internal/validateThreadOptions";
import type {
  AgentEvent,
  ApprovalDecision,
  ModelOption,
  PermissionMode,
  ProviderStatus,
  ReasoningEffort,
  ThreadItem,
  ThreadOptions,
  TokenUsage,
  TurnInput,
  UsageLimits,
  UserInputRequest,
  UserInputResponse,
} from "../types";
import { askUserQuestionAnswers, askUserQuestionQuestions } from "./askUserQuestion";
import {
  claudeApprovalDetail,
  claudeApprovalKind,
  claudeToolResultText,
  claudeToolUseToItem,
  type ClaudeToolItem,
  type ClaudeToolOutcome,
  completeClaudeToolItem,
} from "./claudeToolItems";
import { claudeUsageToUsageLimits, mergeClaudeRateLimitEvent } from "./claudeUsageToUsageLimits";

export type ClaudeConnectorOptions = {
  /** Defaults to `claude` on PATH. */
  executablePath?: string;
  /** Extra environment for the CLI, e.g. `CLAUDE_CONFIG_DIR` for a second account. */
  env?: Record<string, string | undefined>;
  /** Appended to the Claude Code system prompt; ignored by threads that set `systemPrompt`. */
  appendSystemPrompt?: string;
  /** Starts a Claude session; defaults to the Agent SDK's `query`. Tests inject a scripted session here. */
  query?: ClaudeQuery;
};

/** The part of the Agent SDK `Query` the connector uses. */
export type ClaudeSession = AsyncIterable<SDKMessage> &
  Pick<
    Query,
    | "interrupt"
    | "initializationResult"
    | "supportedModels"
    | "usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET"
  >;

export type ClaudeQueryParams = {
  prompt: AsyncIterable<SDKUserMessage>;
  options: Options;
};

export type ClaudeQuery = (params: ClaudeQueryParams) => ClaudeSession;

type ApprovalPayload = {
  input: Record<string, unknown>;
  suggestions: Parameters<CanUseTool>[2]["suggestions"];
};

type PendingApproval = ApprovalPayload & {
  deferred: Deferred.Deferred<ApprovalDecision>;
};

type ProbeUse<A> = (session: ClaudeSession) => Promise<A>;

type PendingInput = {
  deferred: Deferred.Deferred<UserInputResponse>;
};

type UsagePicker = (usage: ModelUsage) => number;

const HTTP_TRANSPORT = "http";
const UNFINISHED_TOOL: ClaudeToolOutcome = { output: "", isError: true };
const CANCELLED_INPUT: UserInputResponse = { action: "cancel", answers: {} };
const PROBE_TIMEOUT = "20 seconds";
const EFFORTS: readonly ReasoningEffort[] = ["low", "medium", "high", "xhigh", "max"];

/** The Claude permission modes the connector's three modes map onto. */
type MappedClaudePermissionMode = Extract<ClaudePermissionMode, "default" | "acceptEdits" | "bypassPermissions">;

function toClaudePermissionMode(mode: PermissionMode): MappedClaudePermissionMode {
  if (mode === "fullAccess") return "bypassPermissions";
  if (mode === "acceptEdits") return "acceptEdits";
  return "default";
}

function notInstalled(): ConnectorError {
  return new ConnectorError({
    provider: "claude",
    reason: "notInstalled",
    message: "Claude Code CLI was not found on PATH. Install it and run `claude auth login`.",
  });
}

function sdkError(message: string, cause: unknown): ConnectorError {
  return new ConnectorError({ provider: "claude", reason: "request", message, cause });
}

function mergeEnv(extra: Record<string, string | undefined> | undefined): Record<string, string | undefined> {
  return childEnvironment(Bun.env, extra);
}

/** The session options that follow from the sandboxing fields of `ThreadOptions`. */
function threadSessionOptions(threadOptions: ThreadOptions, appendSystemPrompt: string | undefined): Options {
  const mcpServers = Object.entries(threadOptions.mcpServers ?? {});
  return {
    systemPrompt: threadOptions.systemPrompt ?? {
      type: "preset",
      preset: "claude_code",
      ...(appendSystemPrompt ? { append: appendSystemPrompt } : {}),
    },
    ...(mcpServers.length > 0
      ? {
          mcpServers: Object.fromEntries(
            mcpServers.map(([name, server]) => [
              name,
              { type: HTTP_TRANSPORT, url: server.url, ...(server.headers ? { headers: server.headers } : {}) },
            ]),
          ),
        }
      : {}),
    ...(threadOptions.builtInTools === "none" ? { tools: [] } : {}),
    ...(threadOptions.isolated ? { settingSources: [], strictMcpConfig: true } : {}),
    ...(threadOptions.persist === false ? { persistSession: false } : {}),
  };
}

function isEffort(value: string): value is ReasoningEffort {
  return EFFORTS.some((effort) => effort === value);
}

/** A prompt stream that ends on abort without yielding, so a probe initializes the CLI without sending a prompt. */
function idlePrompt(signal: AbortSignal): AsyncIterable<SDKUserMessage> {
  const done: IteratorReturnResult<undefined> = { done: true, value: undefined };
  const finished = new Promise<IteratorReturnResult<undefined>>((resolve) =>
    signal.addEventListener("abort", () => resolve(done), { once: true }),
  );
  return { [Symbol.asyncIterator]: () => ({ next: () => finished }) };
}

function decisionToResult(decision: ApprovalDecision, pending: ApprovalPayload): PermissionResult {
  if (decision === "accept") return { behavior: "allow", updatedInput: pending.input };
  if (decision === "acceptForSession") {
    return { behavior: "allow", updatedInput: pending.input, updatedPermissions: pending.suggestions ?? [] };
  }
  if (decision === "cancel") return { behavior: "deny", message: "The user cancelled this turn.", interrupt: true };
  return { behavior: "deny", message: "The user declined this action." };
}

export function makeClaudeConnector(options: ClaudeConnectorOptions = {}): IAgentConnector {
  const startSession: ClaudeQuery = options.query ?? query;
  const resolveExecutable = (): string | null => options.executablePath ?? Bun.which("claude");

  /** Starts an idle session, runs `use` against it, then aborts it. */
  const withProbe = <A>(executablePath: string, use: ProbeUse<A>): Effect.Effect<A, ConnectorError> =>
    Effect.acquireUseRelease(
      Effect.sync(() => new AbortController()),
      (abort) =>
        Effect.tryPromise({
          try: () =>
            use(
              startSession({
                prompt: idlePrompt(abort.signal),
                options: {
                  pathToClaudeCodeExecutable: executablePath,
                  abortController: abort,
                  cwd: Bun.env.HOME ?? "/",
                  env: mergeEnv(options.env),
                  persistSession: false,
                },
              }),
            ),
          catch: (cause) => sdkError("Claude Code probe failed.", cause),
        }).pipe(
          Effect.timeoutOrElse({
            duration: PROBE_TIMEOUT,
            orElse: () => Effect.fail(sdkError("Claude Code probe timed out.", null)),
          }),
        ),
      (abort) => Effect.sync(() => abort.abort()),
    );

  const getUsageLimits: Effect.Effect<UsageLimits, ConnectorError> = Effect.gen(function* () {
    const executablePath = resolveExecutable();
    if (!executablePath) return yield* Effect.fail(notInstalled());
    const response = yield* withProbe(executablePath, async (session) => {
      await session.initializationResult();
      return session.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true });
    });
    return claudeUsageToUsageLimits(response, new Date().toISOString());
  });

  const getStatus: Effect.Effect<ProviderStatus> = Effect.gen(function* () {
    const executablePath = resolveExecutable();
    const base: ProviderStatus = {
      provider: "claude",
      installed: executablePath !== null,
      version: null,
      executablePath,
      auth: { status: "unknown", email: null, planLabel: null, method: null },
      models: [],
      message: null,
    };
    if (!executablePath) return { ...base, message: notInstalled().message };
    const version = yield* readExecutableVersion(executablePath);
    const probe = yield* withProbe(executablePath, async (session) => {
      const init = await session.initializationResult();
      const models = await session.supportedModels();
      return { account: init.account, models };
    }).pipe(Effect.result);
    if (probe._tag === "Failure") return { ...base, version, message: probe.failure.message };
    const { account, models } = probe.success;
    const modelOptions: ModelOption[] = models.map((model, index) => ({
      id: model.value,
      label: model.displayName,
      description: model.description,
      isDefault: index === 0,
      reasoningEfforts: (model.supportedEffortLevels ?? []).filter(isEffort),
    }));
    const isAuthenticated = Boolean(account.email || account.apiKeySource || account.tokenSource);
    return {
      ...base,
      version,
      auth: {
        status: isAuthenticated ? "authenticated" : "unauthenticated",
        email: account.email ?? null,
        planLabel: account.subscriptionType ?? null,
        method: account.tokenSource ?? account.apiKeySource ?? (account.subscriptionType ? "subscription" : null),
      },
      models: modelOptions,
      message: isAuthenticated ? null : "Claude Code is not signed in. Run `claude auth login`.",
    };
  });

  /** Sums cumulative per-model usage; `modelUsage` covers subagents and auxiliary calls that `usage` omits. */
  const sessionTokens = (
    modelUsage: Record<string, ModelUsage>,
    contextTokens: number,
    activeModel: string | null,
  ): TokenUsage => {
    const models = Object.entries(modelUsage);
    const sum = (pick: UsagePicker) => models.reduce((total, [, usage]) => total + pick(usage), 0);
    const inputTokens = sum((usage) => usage.inputTokens);
    const cachedInputTokens = sum((usage) => usage.cacheReadInputTokens);
    const cacheWriteInputTokens = sum((usage) => usage.cacheCreationInputTokens);
    const outputTokens = sum((usage) => usage.outputTokens);
    const activeWindow = activeModel ? modelUsage[activeModel]?.contextWindow : undefined;
    return {
      inputTokens,
      cachedInputTokens,
      cacheWriteInputTokens,
      outputTokens,
      reasoningOutputTokens: sum((usage) => usage.thinkingTokens ?? 0),
      totalTokens: inputTokens + cachedInputTokens + cacheWriteInputTokens + outputTokens,
      contextTokens,
      contextWindow: activeWindow ?? (Math.max(0, ...models.map(([, usage]) => usage.contextWindow)) || null),
    };
  };

  const startThread = Effect.fn("claude.startThread")(function* (threadOptions: ThreadOptions) {
    const executablePath = resolveExecutable();
    if (!executablePath) return yield* Effect.fail(notInstalled());
    yield* validateThreadOptions("claude", threadOptions);
    const mcpServerNames = Object.keys(threadOptions.mcpServers ?? {});
    const scope = yield* Effect.scope;
    const hub = yield* makeEventHub;
    const input = yield* Queue.unbounded<SDKUserMessage, Cause.Done>();
    const approvals = new Map<string, PendingApproval>();
    const toolItems = new Map<string, ClaudeToolItem>();
    const blockCounters = new Map<string, number>();
    const turns: string[] = [];
    const inputs = new Map<string, PendingInput>();
    const openUrlElicitations = new Map<string, string>();
    let contextTokens = 0;
    let pendingSteers = 0;
    const threadId = threadOptions.resumeThreadId ?? crypto.randomUUID();
    let model: string | null = threadOptions.model ?? null;
    let limits: UsageLimits | null = null;
    let interruptRequested = false;
    let streamMessageId = "message";
    const streamBlocks = new Map<number, string>();

    const currentTurn = (): string => turns[0] ?? "turn:unknown";
    const runPublish = (event: AgentEvent): Promise<void> => Effect.runPromise(hub.publish(event));

    /** Publishes an input request and waits for the answer, or `cancel` when the CLI aborts the request. */
    const awaitInput = async (request: UserInputRequest, signal: AbortSignal): Promise<UserInputResponse> => {
      const deferred = Effect.runSync(Deferred.make<UserInputResponse>());
      inputs.set(request.requestId, { deferred });
      await runPublish({ type: "input.requested", request });
      const onAbort = () => Effect.runFork(Deferred.succeed(deferred, CANCELLED_INPUT));
      signal.addEventListener("abort", onAbort, { once: true });
      const response = await Effect.runPromise(Deferred.await(deferred));
      signal.removeEventListener("abort", onAbort);
      inputs.delete(request.requestId);
      await runPublish({ type: "input.resolved", requestId: request.requestId, action: response.action });
      return response;
    };

    const askUserQuestion = async (
      toolInput: Record<string, unknown>,
      context: Parameters<CanUseTool>[2],
    ): Promise<PermissionResult> => {
      const questions = askUserQuestionQuestions(toolInput);
      const response = await awaitInput(
        {
          requestId: `claude:${context.requestId}`,
          turnId: currentTurn(),
          source: "agent",
          title: "Claude has a question",
          message: null,
          url: null,
          questions,
        },
        context.signal,
      );
      if (response.action === "cancel")
        return { behavior: "deny", message: "The user cancelled this turn.", interrupt: true };
      if (response.action === "decline") return { behavior: "deny", message: "The user declined to answer." };
      return {
        behavior: "allow",
        updatedInput: { ...toolInput, answers: askUserQuestionAnswers(questions, response) },
      };
    };

    const onElicitation: OnElicitation = async (request, context) => {
      const questions = elicitationSchemaToQuestions(request.requestedSchema);
      const requestId = `claude:elicitation:${request.elicitationId ?? crypto.randomUUID()}`;
      const response = await awaitInput(
        {
          requestId,
          turnId: turns[0] ?? null,
          source: "mcp",
          title: request.title ?? `${request.displayName ?? request.serverName} needs input`,
          message: request.message,
          url: request.mode === "url" ? (request.url ?? null) : null,
          questions,
        },
        context.signal,
      );
      if (response.action !== "submit") return { action: response.action };
      // URL mode: accepting records consent; the server reports completion later with `elicitation_complete`.
      if (request.mode === "url") {
        if (request.elicitationId) openUrlElicitations.set(request.elicitationId, requestId);
        return { action: "accept" };
      }
      return { action: "accept", content: answersToElicitationContent(questions, response.answers) };
    };

    const canUseTool: CanUseTool = async (toolName, toolInput, context) => {
      if (toolName === "AskUserQuestion") return askUserQuestion(toolInput, context);
      const requestId = `claude:${context.requestId}`;
      const deferred = Effect.runSync(Deferred.make<ApprovalDecision>());
      approvals.set(requestId, { deferred, input: toolInput, suggestions: context.suggestions });
      await runPublish({
        type: "approval.requested",
        request: {
          requestId,
          turnId: currentTurn(),
          itemId: context.toolUseID,
          kind: claudeApprovalKind(toolName),
          title: context.title ?? context.displayName ?? toolName,
          detail: claudeApprovalDetail(toolName, toolInput),
          reason: context.decisionReason ?? context.description ?? null,
        },
      });
      const onAbort = () => Effect.runFork(Deferred.succeed(deferred, "cancel"));
      context.signal.addEventListener("abort", onAbort, { once: true });
      const decision = await Effect.runPromise(Deferred.await(deferred));
      context.signal.removeEventListener("abort", onAbort);
      approvals.delete(requestId);
      await runPublish({ type: "approval.resolved", requestId, decision });
      return decisionToResult(decision, { input: toolInput, suggestions: context.suggestions });
    };

    const abort = yield* Effect.acquireRelease(
      Effect.sync(() => new AbortController()),
      (controller) =>
        Effect.gen(function* () {
          for (const pending of approvals.values()) yield* Deferred.succeed(pending.deferred, "cancel");
          for (const pending of inputs.values()) yield* Deferred.succeed(pending.deferred, CANCELLED_INPUT);
          controller.abort();
          // `end` finishes the prompt stream cleanly; `shutdown` would make the SDK see it fail.
          yield* Queue.end(input);
        }),
    );

    const sdkOptions: Options = {
      pathToClaudeCodeExecutable: executablePath,
      abortController: abort,
      cwd: threadOptions.cwd,
      env: mergeEnv(options.env),
      includePartialMessages: true,
      permissionMode: toClaudePermissionMode(threadOptions.permissionMode),
      allowDangerouslySkipPermissions: threadOptions.permissionMode === "fullAccess",
      canUseTool,
      onElicitation,
      ...threadSessionOptions(threadOptions, options.appendSystemPrompt),
      ...(threadOptions.resumeThreadId ? { resume: threadOptions.resumeThreadId } : { sessionId: threadId }),
      ...(threadOptions.model ? { model: threadOptions.model } : {}),
      ...(threadOptions.effort ? { effort: threadOptions.effort } : {}),
    };

    const session = startSession({ prompt: Stream.toAsyncIterable(Stream.fromQueue(input)), options: sdkOptions });

    const nextBlockId = (messageId: string): string => {
      const index = blockCounters.get(messageId) ?? 0;
      blockCounters.set(messageId, index + 1);
      return `${messageId}:${index}`;
    };

    /**
     * Claude Code starts turns on its own, for example when a background task finishes; output that arrives
     * with no turn open belongs to a new agent-initiated turn.
     */
    const ensureTurn = (message: SDKMessage): Effect.Effect<void> =>
      Effect.gen(function* () {
        const isTurnOutput =
          message.type === "stream_event" ||
          message.type === "assistant" ||
          message.type === "result" ||
          (message.type === "user" && typeof message.message.content !== "string");
        if (!isTurnOutput || turns.length > 0) return;
        const turnId = `turn:${crypto.randomUUID()}`;
        turns.push(turnId);
        yield* hub.publish({ type: "turn.started", turnId });
      });

    const handleMessage = (message: SDKMessage): Effect.Effect<void> =>
      Effect.gen(function* () {
        yield* ensureTurn(message);
        const turnId = currentTurn();
        switch (message.type) {
          case "system": {
            if (message.subtype === "elicitation_complete") {
              const requestId = openUrlElicitations.get(message.elicitation_id);
              if (!requestId) return;
              openUrlElicitations.delete(message.elicitation_id);
              yield* hub.publish({ type: "input.completed", requestId });
              return;
            }
            if (message.subtype !== "init") return;
            model = message.model;
            yield* hub.publish({ type: "thread.started", threadId, model: message.model });
            return;
          }
          case "stream_event": {
            if (message.parent_tool_use_id !== null) return;
            const event = message.event;
            if (event.type === "message_start") {
              streamMessageId = event.message.id;
              streamBlocks.clear();
              return;
            }
            if (event.type === "content_block_start") {
              const block = event.content_block;
              if (block.type !== "text" && block.type !== "thinking") return;
              const id = `${streamMessageId}:${event.index}`;
              streamBlocks.set(event.index, id);
              const item: ThreadItem =
                block.type === "text"
                  ? { kind: "assistantMessage", id, text: "", status: "inProgress" }
                  : { kind: "reasoning", id, text: "", status: "inProgress" };
              yield* hub.publish({ type: "item.started", turnId, item });
              return;
            }
            if (event.type === "content_block_delta") {
              const itemId = streamBlocks.get(event.index);
              if (!itemId) return;
              const delta =
                event.delta.type === "text_delta"
                  ? event.delta.text
                  : event.delta.type === "thinking_delta"
                    ? event.delta.thinking
                    : "";
              if (delta.length === 0) return;
              yield* hub.publish({ type: "item.delta", turnId, itemId, field: "text", delta });
            }
            return;
          }
          case "assistant": {
            if (message.parent_tool_use_id !== null) return;
            const usage = message.message.usage;
            contextTokens =
              usage.input_tokens +
              (usage.cache_read_input_tokens ?? 0) +
              (usage.cache_creation_input_tokens ?? 0) +
              usage.output_tokens;
            for (const block of message.message.content) {
              const id = nextBlockId(message.message.id);
              if (block.type === "text") {
                yield* hub.publish({
                  type: "item.completed",
                  turnId,
                  item: { kind: "assistantMessage", id, text: block.text, status: "completed" },
                });
              } else if (block.type === "thinking") {
                yield* hub.publish({
                  type: "item.completed",
                  turnId,
                  item: { kind: "reasoning", id, text: block.thinking, status: "completed" },
                });
              } else if (block.type === "tool_use") {
                const toolInput: Record<string, unknown> =
                  typeof block.input === "object" && block.input !== null ? { ...block.input } : {};
                const item = claudeToolUseToItem(block.id, block.name, toolInput, mcpServerNames);
                toolItems.set(block.id, item);
                yield* hub.publish({ type: "item.started", turnId, item });
              }
            }
            return;
          }
          case "user": {
            const content = message.message.content;
            if (typeof content === "string") return;
            for (const block of content) {
              if (block.type !== "tool_result") continue;
              const started = toolItems.get(block.tool_use_id);
              if (!started) continue;
              toolItems.delete(block.tool_use_id);
              const item = completeClaudeToolItem(started, {
                output: claudeToolResultText(block.content),
                isError: block.is_error === true,
                content: block.content,
                toolUseResult: message.tool_use_result,
              });
              yield* hub.publish({ type: "item.completed", turnId, item });
            }
            return;
          }
          case "rate_limit_event": {
            const merged = mergeClaudeRateLimitEvent(limits, message.rate_limit_info, new Date().toISOString());
            if (!merged) return;
            limits = merged;
            yield* hub.publish({ type: "limits.updated", limits: merged });
            return;
          }
          case "result": {
            yield* hub.publish({
              type: "tokens.updated",
              turnId,
              usage: sessionTokens(message.modelUsage, contextTokens, model),
            });
            // A `priority: "now"` steer cuts the running segment short and the turn continues with the new input;
            // a steer that arrives as the turn ends runs as one more queued segment of the same turn.
            const isSteerAbort =
              pendingSteers > 0 &&
              !interruptRequested &&
              (message.terminal_reason === "aborted_streaming" || message.terminal_reason === "aborted_tools");
            const isSteerQueued =
              pendingSteers > 0 && !interruptRequested && turns.length === 1 && (message.queued_turn_count ?? 0) > 0;
            if (isSteerAbort || isSteerQueued) {
              pendingSteers -= 1;
              if (isSteerAbort) {
                for (const [id, item] of toolItems) {
                  yield* hub.publish({
                    type: "item.completed",
                    turnId,
                    item: completeClaudeToolItem(item, UNFINISHED_TOOL),
                  });
                  toolItems.delete(id);
                }
              }
              return;
            }
            pendingSteers = 0;
            for (const [id, item] of toolItems) {
              yield* hub.publish({
                type: "item.completed",
                turnId,
                item: completeClaudeToolItem(item, UNFINISHED_TOOL),
              });
              toolItems.delete(id);
            }
            const isSuccess = message.subtype === "success";
            yield* hub.publish({
              type: "turn.completed",
              turnId,
              status: isSuccess ? "completed" : interruptRequested ? "interrupted" : "failed",
              error: isSuccess ? null : message.errors.join("\n") || message.subtype,
              sessionCostUsd: message.total_cost_usd,
            });
            interruptRequested = false;
            turns.shift();
            return;
          }
          default:
            return;
        }
      });

    yield* Stream.fromAsyncIterable(session, (cause) => sdkError("Claude Code session failed.", cause)).pipe(
      Stream.runForEach(handleMessage),
      Effect.matchCauseEffect({
        onSuccess: () => hub.publish({ type: "thread.closed", reason: null }),
        onFailure: (cause) => hub.publish({ type: "thread.closed", reason: String(cause) }),
      }),
      Effect.forkIn(scope),
    );

    const sendMessage = (turnInput: TurnInput): Effect.Effect<string, ConnectorError> =>
      Effect.gen(function* () {
        const turnId = `turn:${crypto.randomUUID()}`;
        turns.push(turnId);
        yield* hub.publish({ type: "turn.started", turnId });
        const item: ThreadItem = { kind: "userMessage", id: `user:${turnId}`, text: turnInput.text };
        yield* hub.publish({ type: "item.completed", turnId, item });
        const accepted = yield* Queue.offer(input, {
          type: "user",
          message: { role: "user", content: turnInput.text },
          parent_tool_use_id: null,
        });
        if (!accepted) {
          return yield* Effect.fail(
            new ConnectorError({
              provider: "claude",
              reason: "threadClosed",
              message: "The Claude session is closed.",
            }),
          );
        }
        return turnId;
      });

    const steer = (turnInput: TurnInput): Effect.Effect<void, ConnectorError> =>
      Effect.gen(function* () {
        const turnId = turns[0];
        if (!turnId) {
          return yield* Effect.fail(
            new ConnectorError({ provider: "claude", reason: "noActiveTurn", message: "No turn is running." }),
          );
        }
        pendingSteers += 1;
        const item: ThreadItem = { kind: "userMessage", id: `user:steer:${crypto.randomUUID()}`, text: turnInput.text };
        yield* hub.publish({ type: "item.completed", turnId, item });
        yield* Queue.offer(input, {
          type: "user",
          message: { role: "user", content: turnInput.text },
          parent_tool_use_id: null,
          priority: "now",
        });
      });

    const interrupt = Effect.tryPromise({
      try: async () => {
        interruptRequested = true;
        await session.interrupt();
      },
      catch: (cause) => sdkError("Claude Code could not interrupt the turn.", cause),
    });

    const respondToApproval = (requestId: string, decision: ApprovalDecision): Effect.Effect<void, ConnectorError> =>
      Effect.gen(function* () {
        const pending = approvals.get(requestId);
        if (!pending) {
          return yield* Effect.fail(
            new ConnectorError({
              provider: "claude",
              reason: "unknownApproval",
              message: `No pending approval ${requestId}.`,
            }),
          );
        }
        yield* Deferred.succeed(pending.deferred, decision);
      });

    const respondToInput = (requestId: string, response: UserInputResponse): Effect.Effect<void, ConnectorError> =>
      Effect.gen(function* () {
        const pending = inputs.get(requestId);
        if (!pending) {
          return yield* Effect.fail(
            new ConnectorError({
              provider: "claude",
              reason: "unknownInputRequest",
              message: `No pending input request ${requestId}.`,
            }),
          );
        }
        yield* Deferred.succeed(pending.deferred, response);
      });

    const thread: IAgentThread = {
      provider: "claude",
      threadId,
      get model() {
        return model;
      },
      subscribe: hub.subscribe,
      sendMessage,
      steer,
      interrupt,
      respondToApproval,
      respondToInput,
    };
    return thread;
  });

  return { provider: "claude", getStatus, getUsageLimits, startThread };
}
