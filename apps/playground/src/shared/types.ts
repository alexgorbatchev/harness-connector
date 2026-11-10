import type {
  AgentEvent,
  ApprovalDecision,
  ApprovalRequest,
  PermissionMode,
  ProviderKind,
  ProviderStatus,
  ReasoningEffort,
  ThreadItem,
  TokenUsage,
  TurnStatus,
  UsageDay,
  UsageLimits,
  UserInputRequest,
  UserInputResponse,
} from "@alexgorbatchev/harness-connector";

export type ThreadSummary = {
  id: string;
  provider: ProviderKind;
  model: string | null;
  effort: ReasoningEffort | null;
  permissionMode: PermissionMode;
  cwd: string;
  title: string;
  providerThreadId: string | null;
  createdAt: number;
  updatedAt: number;
  isRunning: boolean;
  isLive: boolean;
  costUsd: number;
};

export type StoredEvent = {
  seq: number;
  at: number;
  event: AgentEvent;
};

export type ThreadDetail = {
  thread: ThreadSummary;
  events: StoredEvent[];
};

export type CreateThreadRequest = {
  provider: ProviderKind;
  model: string | null;
  effort: ReasoningEffort | null;
  permissionMode: PermissionMode;
  cwd: string;
  text: string;
};

export type SendMessageRequest = {
  text: string;
};

export type InputResponseRequest = {
  requestId: string;
  response: UserInputResponse;
};

export type ApprovalResponseRequest = {
  requestId: string;
  decision: ApprovalDecision;
};

export type UpdateThreadRequest = {
  title?: string;
  model?: string | null;
  effort?: ReasoningEffort | null;
  permissionMode?: PermissionMode;
};

export type ProvidersResponse = {
  providers: ProviderStatus[];
  defaultCwd: string;
};

export type LimitsResponse = {
  limits: UsageLimits[];
  errors: string[];
};

export type UsageHistoryResponse = {
  days: UsageDay[];
};

export type SocketMessage =
  | { type: "thread.event"; threadId: string; stored: StoredEvent }
  | { type: "thread.updated"; thread: ThreadSummary }
  | { type: "thread.deleted"; threadId: string }
  | { type: "limits.updated"; limits: UsageLimits };

export type ErrorResponse = {
  error: string;
};

export type TimelineEntry = {
  turnId: string;
  item: ThreadItem;
};

export type TurnSummary = {
  turnId: string;
  status: TurnStatus | "running";
  error: string | null;
  costUsd: number | null;
  startedAt: number;
  completedAt: number | null;
};

/** A URL interaction the user consented to that has not reported completion. */
export type UrlWait = {
  requestId: string;
  title: string;
  url: string;
};

export type ThreadView = {
  entries: TimelineEntry[];
  turns: Record<string, TurnSummary>;
  approvals: ApprovalRequest[];
  inputs: UserInputRequest[];
  urlWaits: UrlWait[];
  sessionCostUsd: number | null;
  tokens: TokenUsage | null;
  limits: UsageLimits | null;
  model: string | null;
  isRunning: boolean;
  errors: string[];
  isClosed: boolean;
  lastSeq: number;
};
