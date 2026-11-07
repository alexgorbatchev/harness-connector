import { Effect, Option, Schema, Stream } from "effect";

import { ConnectorError } from "../ConnectorError";
import type { IAgentConnector } from "../IAgentConnector";
import type { IAgentThread } from "../IAgentThread";
import { makeEventHub } from "../internal/eventHub";
import { readExecutableVersion } from "../internal/readExecutableVersion";
import type {
  ApprovalDecision,
  ApprovalKind,
  ModelOption,
  PermissionMode,
  PlanStepStatus,
  ProviderStatus,
  ReasoningEffort,
  ThreadOptions,
  TokenUsage,
  TurnInput,
  TurnStatus,
  UsageLimits,
} from "../types";
import type { CodexNotification, CodexRequestId, CodexServerRequest } from "./CodexMethods";
import { codexPlanLabel, codexRateLimitsToUsageLimits } from "./codexRateLimitsToUsageLimits";
import {
  CodexAccountResponse,
  CodexCommandApprovalParams,
  CodexDeltaNotification,
  CodexErrorNotification,
  CodexFileChangeApprovalParams,
  CodexIgnoredResponse,
  CodexInitializeResponse,
  CodexItemNotification,
  CodexModelListResponse,
  CodexPlanNotification,
  CodexRateLimitsResponse,
  CodexRateLimitsUpdatedNotification,
  CodexThreadResponse,
  CodexTokenUsageNotification,
  CodexTurnNotification,
  CodexTurnStartResponse,
} from "./codexSchemas";
import { makeCodexRpcClient } from "./makeCodexRpcClient";
import { mapCodexItem } from "./mapCodexItem";
import type { AskForApproval } from "./protocol/v2/AskForApproval";
import type { SandboxMode } from "./protocol/v2/SandboxMode";

export type CodexConnectorOptions = {
  /** Defaults to `codex` on PATH. */
  executablePath?: string;
  /** Extra environment for the app-server process, e.g. `CODEX_HOME` for a second account. */
  env?: Record<string, string | undefined>;
  clientName?: string;
  clientVersion?: string;
};

type PermissionPolicy = {
  approvalPolicy: AskForApproval;
  sandbox: SandboxMode;
};

type ApprovalFields = {
  turnId: string;
  itemId: string;
  title: string;
  detail: string;
  reason: string | null;
};

type PendingApproval = {
  rpcId: CodexRequestId;
};

const EFFORTS: readonly ReasoningEffort[] = ["low", "medium", "high", "xhigh", "max"];

function isReasoningEffort(value: string): value is ReasoningEffort {
  return EFFORTS.some((effort) => effort === value);
}

function toPlanStepStatus(status: string): PlanStepStatus {
  if (status === "completed" || status === "inProgress") return status;
  return "pending";
}

function toTurnStatus(status: string): TurnStatus {
  if (status === "interrupted" || status === "failed") return status;
  return "completed";
}

function permissionPolicy(mode: PermissionMode): PermissionPolicy {
  if (mode === "fullAccess") return { approvalPolicy: "never", sandbox: "danger-full-access" };
  if (mode === "acceptEdits") return { approvalPolicy: "on-request", sandbox: "workspace-write" };
  return { approvalPolicy: "untrusted", sandbox: "workspace-write" };
}

function notInstalled(): ConnectorError {
  return new ConnectorError({
    provider: "codex",
    reason: "notInstalled",
    message: "Codex CLI was not found on PATH. Install it and run `codex login`.",
  });
}

/** Decodes a notification payload; malformed payloads are dropped rather than failing the thread. */
function decodeParams<A>(schema: Schema.Decoder<A>, params: unknown): Option.Option<A> {
  return Schema.decodeUnknownOption(schema)(params);
}

export function makeCodexConnector(options: CodexConnectorOptions = {}): IAgentConnector {
  const resolveExecutable = (): string | null => options.executablePath ?? Bun.which("codex");
  const clientInfo = {
    name: options.clientName ?? "claude_codex_connector",
    title: "claude-codex-connector",
    version: options.clientVersion ?? "0.1.0",
  };

  const openClient = Effect.fn("codex.openClient")(function* (executablePath: string, cwd: string) {
    const client = yield* makeCodexRpcClient({ executablePath, cwd, env: options.env ?? {} });
    yield* client.request("initialize", { clientInfo, capabilities: null }, CodexInitializeResponse);
    yield* client.notify("initialized");
    return client;
  });

  const getUsageLimits: Effect.Effect<UsageLimits, ConnectorError> = Effect.gen(function* () {
    const executablePath = resolveExecutable();
    if (!executablePath) return yield* Effect.fail(notInstalled());
    const client = yield* openClient(executablePath, Bun.env.HOME ?? "/");
    const response = yield* client.request("account/rateLimits/read", undefined, CodexRateLimitsResponse);
    return codexRateLimitsToUsageLimits(response.rateLimits, new Date().toISOString());
  }).pipe(Effect.scoped);

  const getStatus: Effect.Effect<ProviderStatus> = Effect.gen(function* () {
    const executablePath = resolveExecutable();
    const base: ProviderStatus = {
      provider: "codex",
      installed: executablePath !== null,
      version: null,
      executablePath,
      auth: { status: "unknown", email: null, planLabel: null, method: null },
      models: [],
      message: null,
    };
    if (!executablePath) return { ...base, message: notInstalled().message };
    const version = yield* readExecutableVersion(executablePath);
    const probe = Effect.gen(function* () {
      const client = yield* openClient(executablePath, Bun.env.HOME ?? "/");
      const account = yield* client.request("account/read", { refreshToken: false }, CodexAccountResponse);
      const models = yield* client.request("model/list", { includeHidden: false }, CodexModelListResponse);
      return { account, models };
    }).pipe(Effect.scoped, Effect.result);
    const result = yield* probe;
    if (result._tag === "Failure") {
      return { ...base, version, message: `Codex app-server probe failed: ${result.failure.message}` };
    }
    const { account, models } = result.success;
    const modelOptions: ModelOption[] = models.data
      .filter((model) => !model.hidden)
      .map((model) => ({
        id: model.model,
        label: model.displayName,
        description: model.description,
        isDefault: model.isDefault,
        reasoningEfforts: model.supportedReasoningEfforts
          .map((option) => option.reasoningEffort)
          .filter(isReasoningEffort),
      }));
    const isAuthenticated = account.account !== null || !account.requiresOpenaiAuth;
    return {
      ...base,
      version,
      auth: {
        status: isAuthenticated ? "authenticated" : "unauthenticated",
        email: account.account?.email ?? null,
        planLabel: codexPlanLabel(account.account?.planType),
        method: account.account?.type ?? null,
      },
      models: modelOptions,
      message: isAuthenticated ? null : "Codex is not signed in. Run `codex login`.",
    };
  });

  const startThread = Effect.fn("codex.startThread")(function* (threadOptions: ThreadOptions) {
    const executablePath = resolveExecutable();
    if (!executablePath) return yield* Effect.fail(notInstalled());
    const scope = yield* Effect.scope;
    const client = yield* openClient(executablePath, threadOptions.cwd);
    const policy = permissionPolicy(threadOptions.permissionMode);
    const common = {
      cwd: threadOptions.cwd,
      approvalPolicy: policy.approvalPolicy,
      sandbox: policy.sandbox,
      ...(threadOptions.model ? { model: threadOptions.model } : {}),
    };
    const started = threadOptions.resumeThreadId
      ? yield* client.request(
          "thread/resume",
          { threadId: threadOptions.resumeThreadId, excludeTurns: true, ...common },
          CodexThreadResponse,
        )
      : yield* client.request("thread/start", common, CodexThreadResponse);
    const threadId = started.thread.id;
    const hub = yield* makeEventHub;
    const approvals = new Map<string, PendingApproval>();
    const planItemsStarted = new Set<string>();
    let activeTurnId: string | null = null;

    const publishTokens = (turnId: string, usage: typeof CodexTokenUsageNotification.Type) => {
      const total = usage.tokenUsage.total;
      const last = usage.tokenUsage.last;
      const tokens: TokenUsage = {
        inputTokens: total.inputTokens,
        cachedInputTokens: total.cachedInputTokens,
        cacheWriteInputTokens: total.cacheWriteInputTokens ?? 0,
        outputTokens: total.outputTokens,
        reasoningOutputTokens: total.reasoningOutputTokens,
        totalTokens: total.totalTokens,
        contextTokens: last.totalTokens,
        contextWindow: usage.tokenUsage.modelContextWindow,
      };
      return hub.publish({ type: "tokens.updated", turnId, usage: tokens });
    };

    const handleNotification = (notification: CodexNotification): Effect.Effect<void> =>
      Effect.gen(function* () {
        const { method, params } = notification;
        switch (method) {
          case "turn/started": {
            const turn = decodeParams(CodexTurnNotification, params);
            if (Option.isNone(turn) || turn.value.threadId !== threadId) return;
            activeTurnId = turn.value.turn.id;
            yield* hub.publish({ type: "turn.started", turnId: turn.value.turn.id });
            return;
          }
          case "turn/completed": {
            const turn = decodeParams(CodexTurnNotification, params);
            if (Option.isNone(turn) || turn.value.threadId !== threadId) return;
            if (activeTurnId === turn.value.turn.id) activeTurnId = null;
            yield* hub.publish({
              type: "turn.completed",
              turnId: turn.value.turn.id,
              status: toTurnStatus(turn.value.turn.status),
              error: turn.value.turn.error?.message ?? null,
              costUsd: null,
            });
            return;
          }
          case "item/started":
          case "item/completed": {
            const decoded = decodeParams(CodexItemNotification, params);
            if (Option.isNone(decoded) || decoded.value.threadId !== threadId) return;
            const isCompleted = method === "item/completed";
            const item = mapCodexItem(decoded.value.item, isCompleted);
            if (!item) return;
            yield* hub.publish({
              type: isCompleted ? "item.completed" : "item.started",
              turnId: decoded.value.turnId,
              item,
            });
            return;
          }
          case "item/agentMessage/delta":
          case "item/reasoning/summaryTextDelta":
          case "item/commandExecution/outputDelta": {
            const delta = decodeParams(CodexDeltaNotification, params);
            if (Option.isNone(delta) || delta.value.threadId !== threadId) return;
            yield* hub.publish({
              type: "item.delta",
              turnId: delta.value.turnId,
              itemId: delta.value.itemId,
              field: method === "item/commandExecution/outputDelta" ? "output" : "text",
              delta: delta.value.delta,
            });
            return;
          }
          case "turn/plan/updated": {
            const plan = decodeParams(CodexPlanNotification, params);
            if (Option.isNone(plan) || plan.value.threadId !== threadId) return;
            const id = `plan:${plan.value.turnId}`;
            const isNew = !planItemsStarted.has(id);
            planItemsStarted.add(id);
            yield* hub.publish({
              type: isNew ? "item.started" : "item.updated",
              turnId: plan.value.turnId,
              item: {
                kind: "plan",
                id,
                explanation: plan.value.explanation,
                steps: plan.value.plan.map((step) => ({ step: step.step, status: toPlanStepStatus(step.status) })),
              },
            });
            return;
          }
          case "thread/tokenUsage/updated": {
            const usage = decodeParams(CodexTokenUsageNotification, params);
            if (Option.isNone(usage) || usage.value.threadId !== threadId) return;
            yield* publishTokens(usage.value.turnId, usage.value);
            return;
          }
          case "account/rateLimits/updated": {
            const update = decodeParams(CodexRateLimitsUpdatedNotification, params);
            if (Option.isNone(update)) return;
            const limits = codexRateLimitsToUsageLimits(update.value.rateLimits, new Date().toISOString());
            yield* hub.publish({ type: "limits.updated", limits });
            return;
          }
          case "error": {
            const error = decodeParams(CodexErrorNotification, params);
            if (Option.isNone(error) || error.value.threadId !== threadId) return;
            yield* hub.publish({ type: "error", message: error.value.error.message, willRetry: error.value.willRetry });
            return;
          }
          default:
            return;
        }
      });

    const publishApproval = (request: CodexServerRequest, kind: ApprovalKind, fields: ApprovalFields) =>
      Effect.gen(function* () {
        const requestId = `codex:${String(request.id)}`;
        approvals.set(requestId, { rpcId: request.id });
        yield* hub.publish({ type: "approval.requested", request: { requestId, kind, ...fields } });
      });

    const handleServerRequest = (request: CodexServerRequest): Effect.Effect<void, ConnectorError> =>
      Effect.gen(function* () {
        if (request.method === "item/commandExecution/requestApproval") {
          const params = decodeParams(CodexCommandApprovalParams, request.params);
          if (Option.isSome(params) && params.value.threadId === threadId) {
            yield* publishApproval(request, "command", {
              turnId: params.value.turnId,
              itemId: params.value.itemId,
              title: "Run command",
              detail: params.value.command ?? "",
              reason: params.value.reason ?? null,
            });
            return;
          }
        }
        if (request.method === "item/fileChange/requestApproval") {
          const params = decodeParams(CodexFileChangeApprovalParams, request.params);
          if (Option.isSome(params) && params.value.threadId === threadId) {
            yield* publishApproval(request, "fileChange", {
              turnId: params.value.turnId,
              itemId: params.value.itemId,
              title: "Apply file changes",
              detail: params.value.grantRoot ? `Write access to ${params.value.grantRoot}` : "",
              reason: params.value.reason ?? null,
            });
            return;
          }
        }
        yield* client.respondError(request.id, -32601, `${request.method} is not supported by this client.`);
      });

    yield* client.notifications.pipe(Stream.runForEach(handleNotification), Effect.forkIn(scope));
    yield* client.serverRequests.pipe(
      Stream.runForEach((request) => Effect.ignore(handleServerRequest(request))),
      Effect.forkIn(scope),
    );
    yield* client.exited.pipe(
      Effect.flatMap((code) =>
        hub.publish({ type: "thread.closed", reason: code === 0 ? null : `Codex app-server exited with code ${code}` }),
      ),
      Effect.forkIn(scope),
    );

    const sendMessage = (input: TurnInput) =>
      client
        .request(
          "turn/start",
          {
            threadId,
            input: [{ type: "text", text: input.text, text_elements: [] }],
            ...(threadOptions.effort ? { effort: threadOptions.effort } : {}),
          },
          CodexTurnStartResponse,
        )
        .pipe(Effect.map((response) => response.turn.id));

    const interrupt = Effect.gen(function* () {
      if (!activeTurnId) {
        return yield* Effect.fail(
          new ConnectorError({ provider: "codex", reason: "noActiveTurn", message: "No turn is running." }),
        );
      }
      yield* client.request("turn/interrupt", { threadId, turnId: activeTurnId }, CodexIgnoredResponse);
    });

    const respondToApproval = (requestId: string, decision: ApprovalDecision) =>
      Effect.gen(function* () {
        const pending = approvals.get(requestId);
        if (!pending) {
          return yield* Effect.fail(
            new ConnectorError({
              provider: "codex",
              reason: "unknownApproval",
              message: `No pending approval ${requestId}.`,
            }),
          );
        }
        approvals.delete(requestId);
        yield* client.respond(pending.rpcId, { decision });
        yield* hub.publish({ type: "approval.resolved", requestId, decision });
      });

    const thread: IAgentThread = {
      provider: "codex",
      threadId,
      model: started.model,
      subscribe: hub.subscribe,
      sendMessage,
      interrupt,
      respondToApproval,
    };
    return thread;
  });

  return { provider: "codex", getStatus, getUsageLimits, startThread };
}
