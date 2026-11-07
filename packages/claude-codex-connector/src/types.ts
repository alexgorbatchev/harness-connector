export type ProviderKind = "claude" | "codex";

export type ItemStatus = "inProgress" | "completed" | "failed" | "declined";

export type PermissionMode = "ask" | "acceptEdits" | "fullAccess";

export type ReasoningEffort = "low" | "medium" | "high" | "xhigh" | "max";

export type FileChangeKind = "add" | "delete" | "update";

export type FileChange = {
  path: string;
  kind: FileChangeKind;
  diff: string;
};

export type PlanStepStatus = "pending" | "inProgress" | "completed";

export type PlanStep = {
  step: string;
  status: PlanStepStatus;
};

export type UserMessageItem = {
  kind: "userMessage";
  id: string;
  text: string;
};

export type AssistantMessageItem = {
  kind: "assistantMessage";
  id: string;
  text: string;
  status: ItemStatus;
};

export type ReasoningItem = {
  kind: "reasoning";
  id: string;
  text: string;
  status: ItemStatus;
};

export type CommandItem = {
  kind: "command";
  id: string;
  command: string;
  cwd: string | null;
  output: string;
  exitCode: number | null;
  status: ItemStatus;
};

export type FileChangeItem = {
  kind: "fileChange";
  id: string;
  changes: FileChange[];
  status: ItemStatus;
};

export type ToolCallItem = {
  kind: "toolCall";
  id: string;
  name: string;
  input: unknown;
  output: string;
  status: ItemStatus;
};

export type PlanItem = {
  kind: "plan";
  id: string;
  explanation: string | null;
  steps: PlanStep[];
};

export type WebSearchItem = {
  kind: "webSearch";
  id: string;
  query: string;
  status: ItemStatus;
};

export type ThreadItem =
  | UserMessageItem
  | AssistantMessageItem
  | ReasoningItem
  | CommandItem
  | FileChangeItem
  | ToolCallItem
  | PlanItem
  | WebSearchItem;

export type ItemDeltaField = "text" | "output";

export type ApprovalKind = "command" | "fileChange" | "tool";

export type ApprovalDecision = "accept" | "acceptForSession" | "decline" | "cancel";

export type ApprovalRequest = {
  requestId: string;
  turnId: string;
  itemId: string | null;
  kind: ApprovalKind;
  title: string;
  detail: string;
  reason: string | null;
};

export type TokenUsage = {
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
  totalTokens: number;
  /** Tokens occupying the context window after the latest model call. */
  contextTokens: number;
  contextWindow: number | null;
};

export type UsageWindowKind = "session" | "weekly" | "monthly";

export type UsageWindow = {
  id: string;
  kind: UsageWindowKind;
  label: string;
  usedPercent: number;
  resetsAt: string | null;
  windowDurationMins: number | null;
};

export type UsageLimits = {
  provider: ProviderKind;
  checkedAt: string;
  available: boolean;
  unavailableReason: string | null;
  planLabel: string | null;
  windows: UsageWindow[];
};

export type TurnStatus = "completed" | "interrupted" | "failed";

export type AgentEvent =
  | { type: "thread.started"; threadId: string; model: string | null }
  | { type: "turn.started"; turnId: string }
  | { type: "item.started"; turnId: string; item: ThreadItem }
  | { type: "item.updated"; turnId: string; item: ThreadItem }
  | { type: "item.delta"; turnId: string; itemId: string; field: ItemDeltaField; delta: string }
  | { type: "item.completed"; turnId: string; item: ThreadItem }
  | { type: "approval.requested"; request: ApprovalRequest }
  | { type: "approval.resolved"; requestId: string; decision: ApprovalDecision }
  | { type: "tokens.updated"; turnId: string | null; usage: TokenUsage }
  | { type: "limits.updated"; limits: UsageLimits }
  | {
      type: "turn.completed";
      turnId: string;
      status: TurnStatus;
      error: string | null;
      costUsd: number | null;
    }
  | { type: "error"; message: string; willRetry: boolean }
  | { type: "thread.closed"; reason: string | null };

export type AuthStatus = "authenticated" | "unauthenticated" | "unknown";

export type ModelOption = {
  id: string;
  label: string;
  description: string;
  isDefault: boolean;
  reasoningEfforts: ReasoningEffort[];
};

export type ProviderStatus = {
  provider: ProviderKind;
  installed: boolean;
  version: string | null;
  executablePath: string | null;
  auth: {
    status: AuthStatus;
    email: string | null;
    planLabel: string | null;
    method: string | null;
  };
  models: ModelOption[];
  message: string | null;
};

export type ThreadOptions = {
  cwd: string;
  model?: string;
  effort?: ReasoningEffort;
  permissionMode: PermissionMode;
  resumeThreadId?: string;
};

export type TurnInput = {
  text: string;
};

export type UsageRecord = {
  provider: ProviderKind;
  timestampMs: number;
  model: string;
  sessionId: string;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
  costUsd: number | null;
};

export type UsageDay = {
  date: string;
  provider: ProviderKind;
  model: string;
  requests: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
  costUsd: number | null;
};

export type UsageHistoryOptions = {
  sinceMs: number;
  homeDirectory: string;
  claudeConfigDirectory?: string;
  codexHomeDirectory?: string;
};
