import { Effect, Option, Schema, Stream } from "effect";

import { ConnectorError } from "../ConnectorError";
import type { IAgentConnector } from "../IAgentConnector";
import type { IAgentThread } from "../IAgentThread";
import { answersToElicitationContent, elicitationSchemaToQuestions } from "../internal/elicitationQuestions";
import { makeEventHub } from "../internal/eventHub";
import { readExecutableVersion } from "../internal/readExecutableVersion";
import { validateThreadOptions } from "../internal/validateThreadOptions";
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
  UserInputQuestion,
  UserInputRequest,
  UserInputResponse,
} from "../types";
import type { CodexNotification, CodexRequestId, CodexServerRequest } from "./CodexMethods";
import { codexPlanLabel, codexRateLimitsToUsageLimits } from "./codexRateLimitsToUsageLimits";
import {
  CodexAccountResponse,
  CodexCommandApprovalParams,
  CodexDeltaNotification,
  CodexElicitationParams,
  CodexErrorNotification,
  CodexFileChangeApprovalParams,
  CodexIgnoredResponse,
  CodexInitializeResponse,
  CodexItemNotification,
  CodexMcpEventNotification,
  CodexModelListResponse,
  CodexPermissionsApprovalParams,
  CodexPlanNotification,
  CodexRateLimitsResponse,
  CodexRateLimitsUpdatedNotification,
  CodexThreadResponse,
  CodexTokenUsageNotification,
  CodexTurnNotification,
  CodexTurnStartResponse,
  CodexTurnSteerResponse,
  CodexUserInputParams,
} from "./codexSchemas";
import { makeCodexRpcClient } from "./makeCodexRpcClient";
import { mapCodexItem } from "./mapCodexItem";
import type { AskForApproval } from "./protocol/v2/AskForApproval";
import type { SandboxMode } from "./protocol/v2/SandboxMode";
import type { ThreadResumeParams } from "./protocol/v2/ThreadResumeParams";
import type { ThreadStartParams } from "./protocol/v2/ThreadStartParams";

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

/** The thread settings `thread/start` and `thread/resume` share. */
type CommonThreadParams = Pick<
  ThreadStartParams & ThreadResumeParams,
  "cwd" | "approvalPolicy" | "sandbox" | "model" | "config" | "baseInstructions"
>;

type McpConfigOverrides = NonNullable<ThreadStartParams["config"]>;

type ApprovalFields = {
  turnId: string;
  itemId: string;
  title: string;
  detail: string;
  reason: string | null;
};

/** Builds the JSON-RPC result for a decision; command, file, and permission approvals answer differently. */
type ApprovalResultBuilder = (decision: ApprovalDecision) => unknown;

type InputResultBuilder = (response: UserInputResponse) => unknown;

type UserInputAnswerPayload = Record<string, { answers: string[] }>;

type PendingApproval = {
  rpcId: CodexRequestId;
  toResult: ApprovalResultBuilder;
};

type PendingInput = {
  rpcId: CodexRequestId;
  toResult: InputResultBuilder;
};

function decisionResult(decision: ApprovalDecision): unknown {
  return { decision };
}

function permissionsResult(permissions: unknown): ApprovalResultBuilder {
  return (decision) =>
    decision === "accept" || decision === "acceptForSession"
      ? { permissions, scope: decision === "acceptForSession" ? "session" : "turn" }
      : { permissions: {}, scope: "turn" };
}

/** `request_user_input` answers: one entry per question id, empty when the user declines. */
function userInputResult(response: UserInputResponse): unknown {
  const answers: UserInputAnswerPayload = {};
  if (response.action !== "submit") return { answers };
  for (const [id, values] of Object.entries(response.answers)) answers[id] = { answers: values };
  return { answers };
}

function elicitationResult(questions: readonly UserInputQuestion[]): InputResultBuilder {
  return (response) => ({
    action: response.action === "submit" ? "accept" : response.action,
    content: response.action === "submit" ? answersToElicitationContent(questions, response.answers) : null,
    _meta: null,
  });
}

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

function unsupported(option: string, reason: string): ConnectorError {
  return new ConnectorError({
    provider: "codex",
    reason: "request",
    message: `Codex does not support \`${option}\`: ${reason}`,
  });
}

/** Options Codex app-server has no way to honor; failing beats silently running an unsandboxed thread. */
function rejectUnsupported(threadOptions: ThreadOptions): Effect.Effect<void, ConnectorError> {
  if (threadOptions.builtInTools === "none") {
    return Effect.fail(
      unsupported('builtInTools: "none"', "app-server has no setting that removes every built-in tool."),
    );
  }
  if (threadOptions.isolated) {
    return Effect.fail(
      unsupported("isolated", "app-server always loads $CODEX_HOME/config.toml and trusted project config."),
    );
  }
  return Effect.void;
}

/** `mcp_servers.<name>` config overrides; app-server applies them like `-c` dotted keys. */
function mcpConfigOverrides(threadOptions: ThreadOptions): McpConfigOverrides | null {
  const servers = Object.entries(threadOptions.mcpServers ?? {});
  if (servers.length === 0) return null;
  return Object.fromEntries(
    servers.map(([name, server]) => [
      `mcp_servers.${name}`,
      { url: server.url, ...(server.headers ? { http_headers: server.headers } : {}) },
    ]),
  );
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
    name: options.clientName ?? "harness_connector",
    title: "harness-connector",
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
    yield* validateThreadOptions("codex", threadOptions);
    yield* rejectUnsupported(threadOptions);
    const scope = yield* Effect.scope;
    const client = yield* openClient(executablePath, threadOptions.cwd);
    const policy = permissionPolicy(threadOptions.permissionMode);
    const config = mcpConfigOverrides(threadOptions);
    const common: CommonThreadParams = {
      cwd: threadOptions.cwd,
      approvalPolicy: policy.approvalPolicy,
      sandbox: policy.sandbox,
      ...(threadOptions.model ? { model: threadOptions.model } : {}),
      ...(config ? { config } : {}),
      ...(threadOptions.systemPrompt !== undefined ? { baseInstructions: threadOptions.systemPrompt } : {}),
    };
    const resumeParams = (threadId: string): ThreadResumeParams => ({ threadId, excludeTurns: true, ...common });
    const startParams: ThreadStartParams = {
      ...common,
      ...(threadOptions.persist === false ? { ephemeral: true } : {}),
    };
    const started = threadOptions.resumeThreadId
      ? yield* client.request("thread/resume", resumeParams(threadOptions.resumeThreadId), CodexThreadResponse)
      : yield* client.request("thread/start", startParams, CodexThreadResponse);
    const threadId = started.thread.id;
    const hub = yield* makeEventHub;
    const approvals = new Map<string, PendingApproval>();
    const inputs = new Map<string, PendingInput>();
    /** URL elicitations the user consented to, by MCP elicitation id, awaiting the server's completion notice. */
    const openUrlElicitations = new Map<string, string>();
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
              sessionCostUsd: null,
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
          case "mcpServer/event/stream/notification": {
            const event = decodeParams(CodexMcpEventNotification, params);
            if (Option.isNone(event) || event.value.notification.method !== "notifications/elicitation/complete")
              return;
            const elicitationId = event.value.notification.params?.elicitationId;
            const requestId = elicitationId ? openUrlElicitations.get(elicitationId) : undefined;
            if (!elicitationId || !requestId) return;
            openUrlElicitations.delete(elicitationId);
            yield* hub.publish({ type: "input.completed", requestId });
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

    const publishApproval = (
      request: CodexServerRequest,
      kind: ApprovalKind,
      fields: ApprovalFields,
      toResult: PendingApproval["toResult"],
    ) =>
      Effect.gen(function* () {
        const requestId = `codex:${String(request.id)}`;
        approvals.set(requestId, { rpcId: request.id, toResult });
        yield* hub.publish({ type: "approval.requested", request: { requestId, kind, ...fields } });
      });

    const publishInput = (
      request: CodexServerRequest,
      fields: Omit<UserInputRequest, "requestId">,
      toResult: PendingInput["toResult"],
    ) =>
      Effect.gen(function* () {
        const requestId = `codex:${String(request.id)}`;
        inputs.set(requestId, { rpcId: request.id, toResult });
        yield* hub.publish({ type: "input.requested", request: { requestId, ...fields } });
      });

    const handleServerRequest = (request: CodexServerRequest): Effect.Effect<void, ConnectorError> =>
      Effect.gen(function* () {
        if (request.method === "item/commandExecution/requestApproval") {
          const params = decodeParams(CodexCommandApprovalParams, request.params);
          if (Option.isSome(params) && params.value.threadId === threadId) {
            yield* publishApproval(
              request,
              "command",
              {
                turnId: params.value.turnId,
                itemId: params.value.itemId,
                title: "Run command",
                detail: params.value.command ?? "",
                reason: params.value.reason ?? null,
              },
              decisionResult,
            );
            return;
          }
        }
        if (request.method === "item/fileChange/requestApproval") {
          const params = decodeParams(CodexFileChangeApprovalParams, request.params);
          if (Option.isSome(params) && params.value.threadId === threadId) {
            yield* publishApproval(
              request,
              "fileChange",
              {
                turnId: params.value.turnId,
                itemId: params.value.itemId,
                title: "Apply file changes",
                detail: params.value.grantRoot ? `Write access to ${params.value.grantRoot}` : "",
                reason: params.value.reason ?? null,
              },
              decisionResult,
            );
            return;
          }
        }
        if (request.method === "item/permissions/requestApproval") {
          const params = decodeParams(CodexPermissionsApprovalParams, request.params);
          if (Option.isSome(params) && params.value.threadId === threadId) {
            yield* publishApproval(
              request,
              "permissions",
              {
                turnId: params.value.turnId,
                itemId: params.value.itemId,
                title: "Grant additional permissions",
                detail: JSON.stringify(params.value.permissions, null, 2),
                reason: params.value.reason,
              },
              permissionsResult(params.value.permissions),
            );
            return;
          }
        }
        if (request.method === "item/tool/requestUserInput") {
          const params = decodeParams(CodexUserInputParams, request.params);
          if (Option.isSome(params) && params.value.threadId === threadId) {
            const questions: UserInputQuestion[] = params.value.questions.map((question) => ({
              id: question.id,
              header: question.header,
              question: question.question,
              options: (question.options ?? []).map((option) => ({
                value: option.label,
                label: option.label,
                description: option.description,
              })),
              isMultiSelect: false,
              allowsOther: question.isOther || (question.options ?? []).length === 0,
              isSecret: question.isSecret,
              isRequired: true,
              valueType: "string",
            }));
            yield* publishInput(
              request,
              {
                turnId: params.value.turnId,
                source: "agent",
                title: "Codex has a question",
                message: null,
                url: null,
                questions,
              },
              userInputResult,
            );
            return;
          }
        }
        if (request.method === "mcpServer/elicitation/request") {
          const params = decodeParams(CodexElicitationParams, request.params);
          if (Option.isSome(params) && params.value.threadId === threadId) {
            const questions = elicitationSchemaToQuestions(params.value.requestedSchema);
            const elicitationId = params.value.mode === "url" ? params.value.elicitationId : undefined;
            const toResult = elicitationResult(questions);
            yield* publishInput(
              request,
              {
                turnId: params.value.turnId,
                source: "mcp",
                title: `${params.value.serverName} needs input`,
                message: params.value.message,
                url: params.value.mode === "url" ? (params.value.url ?? null) : null,
                questions,
              },
              (response) => {
                if (params.value.mode !== "url") return toResult(response);
                // URL mode: accepting records consent and carries no content; completion arrives later.
                if (elicitationId && response.action === "submit") {
                  openUrlElicitations.set(elicitationId, `codex:${String(request.id)}`);
                }
                return {
                  action: response.action === "submit" ? "accept" : response.action,
                  content: null,
                  _meta: null,
                };
              },
            );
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
        .pipe(
          // The response can arrive before `turn/started`; steer and interrupt need the id either way.
          Effect.map((response) => {
            activeTurnId = response.turn.id;
            return response.turn.id;
          }),
        );

    const noActiveTurn = () =>
      new ConnectorError({ provider: "codex", reason: "noActiveTurn", message: "No turn is running." });

    const steer = (input: TurnInput) =>
      Effect.gen(function* () {
        if (!activeTurnId) return yield* Effect.fail(noActiveTurn());
        yield* client.request(
          "turn/steer",
          { threadId, expectedTurnId: activeTurnId, input: [{ type: "text", text: input.text, text_elements: [] }] },
          CodexTurnSteerResponse,
        );
      });

    const interrupt = Effect.gen(function* () {
      if (!activeTurnId) return yield* Effect.fail(noActiveTurn());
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
        yield* client.respond(pending.rpcId, pending.toResult(decision));
        yield* hub.publish({ type: "approval.resolved", requestId, decision });
      });

    const respondToInput = (requestId: string, response: UserInputResponse) =>
      Effect.gen(function* () {
        const pending = inputs.get(requestId);
        if (!pending) {
          return yield* Effect.fail(
            new ConnectorError({
              provider: "codex",
              reason: "unknownInputRequest",
              message: `No pending input request ${requestId}.`,
            }),
          );
        }
        inputs.delete(requestId);
        yield* client.respond(pending.rpcId, pending.toResult(response));
        yield* hub.publish({ type: "input.resolved", requestId, action: response.action });
      });

    const thread: IAgentThread = {
      provider: "codex",
      threadId,
      model: started.model,
      subscribe: hub.subscribe,
      sendMessage,
      steer,
      interrupt,
      respondToApproval,
      respondToInput,
    };
    return thread;
  });

  return { provider: "codex", getStatus, getUsageLimits, startThread };
}
