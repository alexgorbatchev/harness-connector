import {
  query,
  type CanUseTool,
  type Options,
  type PermissionMode as ClaudePermissionMode,
  type PermissionResult,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { Deferred, Effect, Queue, Stream } from "effect";

import { ConnectorError } from "../ConnectorError";
import type { IAgentConnector } from "../IAgentConnector";
import type { IAgentThread } from "../IAgentThread";
import { childEnvironment } from "../internal/childEnvironment";
import { makeEventHub } from "../internal/eventHub";
import { readExecutableVersion } from "../internal/readExecutableVersion";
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
} from "../types";
import {
  claudeApprovalDetail,
  claudeApprovalKind,
  claudeToolResultText,
  claudeToolUseToItem,
  type ClaudeToolItem,
  completeClaudeToolItem,
} from "./claudeToolItems";
import { claudeUsageToUsageLimits, mergeClaudeRateLimitEvent } from "./claudeUsageToUsageLimits";

export type ClaudeConnectorOptions = {
  /** Defaults to `claude` on PATH. */
  executablePath?: string;
  /** Extra environment for the CLI, e.g. `CLAUDE_CONFIG_DIR` for a second account. */
  env?: Record<string, string | undefined>;
  /** Appended to the Claude Code system prompt. */
  appendSystemPrompt?: string;
};

type ApprovalPayload = {
  input: Record<string, unknown>;
  suggestions: Parameters<CanUseTool>[2]["suggestions"];
};

type PendingApproval = ApprovalPayload & {
  deferred: Deferred.Deferred<ApprovalDecision>;
};

type ProbeUse<A> = (session: Query) => Promise<A>;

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
  const resolveExecutable = (): string | null => options.executablePath ?? Bun.which("claude");

  /** Starts an idle session, runs `use` against it, then aborts it. */
  const withProbe = <A>(executablePath: string, use: ProbeUse<A>): Effect.Effect<A, ConnectorError> =>
    Effect.acquireUseRelease(
      Effect.sync(() => new AbortController()),
      (abort) =>
        Effect.tryPromise({
          try: () =>
            use(
              query({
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

  const startThread = Effect.fn("claude.startThread")(function* (threadOptions: ThreadOptions) {
    const executablePath = resolveExecutable();
    if (!executablePath) return yield* Effect.fail(notInstalled());
    const scope = yield* Effect.scope;
    const hub = yield* makeEventHub;
    const input = yield* Queue.unbounded<SDKUserMessage>();
    const approvals = new Map<string, PendingApproval>();
    const toolItems = new Map<string, ClaudeToolItem>();
    const blockCounters = new Map<string, number>();
    const turns: string[] = [];
    const totals: TokenUsage = {
      inputTokens: 0,
      cachedInputTokens: 0,
      cacheWriteInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
      totalTokens: 0,
      contextTokens: 0,
      contextWindow: null,
    };
    const threadId = threadOptions.resumeThreadId ?? crypto.randomUUID();
    let model: string | null = threadOptions.model ?? null;
    let limits: UsageLimits | null = null;
    let interruptRequested = false;
    let streamMessageId = "message";
    const streamBlocks = new Map<number, string>();

    const currentTurn = (): string => turns[0] ?? "turn:unknown";
    const runPublish = (event: AgentEvent): Promise<void> => Effect.runPromise(hub.publish(event));

    const canUseTool: CanUseTool = async (toolName, toolInput, context) => {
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
          controller.abort();
          yield* Queue.shutdown(input);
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
      systemPrompt: {
        type: "preset",
        preset: "claude_code",
        ...(options.appendSystemPrompt ? { append: options.appendSystemPrompt } : {}),
      },
      ...(threadOptions.resumeThreadId ? { resume: threadOptions.resumeThreadId } : { sessionId: threadId }),
      ...(threadOptions.model ? { model: threadOptions.model } : {}),
      ...(threadOptions.effort ? { effort: threadOptions.effort } : {}),
    };

    const session = query({ prompt: Stream.toAsyncIterable(Stream.fromQueue(input)), options: sdkOptions });

    const nextBlockId = (messageId: string): string => {
      const index = blockCounters.get(messageId) ?? 0;
      blockCounters.set(messageId, index + 1);
      return `${messageId}:${index}`;
    };

    const handleMessage = (message: SDKMessage): Effect.Effect<void> =>
      Effect.gen(function* () {
        const turnId = currentTurn();
        switch (message.type) {
          case "system": {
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
            totals.contextTokens =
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
                const item = claudeToolUseToItem(block.id, block.name, toolInput);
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
              const item = completeClaudeToolItem(
                started,
                claudeToolResultText(block.content),
                block.is_error === true,
              );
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
            const usage = message.usage;
            totals.inputTokens += usage.input_tokens;
            totals.cachedInputTokens += usage.cache_read_input_tokens;
            totals.cacheWriteInputTokens += usage.cache_creation_input_tokens;
            totals.outputTokens += usage.output_tokens;
            totals.totalTokens =
              totals.inputTokens + totals.cachedInputTokens + totals.cacheWriteInputTokens + totals.outputTokens;
            const contextWindow = Object.values(message.modelUsage)[0]?.contextWindow;
            if (typeof contextWindow === "number") totals.contextWindow = contextWindow;
            yield* hub.publish({ type: "tokens.updated", turnId, usage: { ...totals } });
            for (const [id, item] of toolItems) {
              yield* hub.publish({ type: "item.completed", turnId, item: completeClaudeToolItem(item, "", true) });
              toolItems.delete(id);
            }
            const isSuccess = message.subtype === "success";
            yield* hub.publish({
              type: "turn.completed",
              turnId,
              status: isSuccess ? "completed" : interruptRequested ? "interrupted" : "failed",
              error: isSuccess ? null : message.errors.join("\n") || message.subtype,
              costUsd: message.total_cost_usd,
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

    const thread: IAgentThread = {
      provider: "claude",
      threadId,
      get model() {
        return model;
      },
      subscribe: hub.subscribe,
      sendMessage,
      interrupt,
      respondToApproval,
    };
    return thread;
  });

  return { provider: "claude", getStatus, getUsageLimits, startThread };
}
