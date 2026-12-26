import { Schema } from "effect";

const NullableString = Schema.NullOr(Schema.String);
const NullableNumber = Schema.NullOr(Schema.Number);

export const CodexThreadItem = Schema.Struct({
  type: Schema.String,
  id: Schema.optional(Schema.String),
  text: Schema.optional(Schema.String),
  summary: Schema.optional(Schema.Array(Schema.String)),
  content: Schema.optional(Schema.Unknown),
  command: Schema.optional(Schema.String),
  cwd: Schema.optional(NullableString),
  aggregatedOutput: Schema.optional(NullableString),
  exitCode: Schema.optional(NullableNumber),
  status: Schema.optional(Schema.String),
  changes: Schema.optional(
    Schema.Array(
      Schema.Struct({
        path: Schema.String,
        kind: Schema.Struct({ type: Schema.String }),
        diff: Schema.String,
      }),
    ),
  ),
  server: Schema.optional(Schema.String),
  tool: Schema.optional(Schema.String),
  arguments: Schema.optional(Schema.Unknown),
  result: Schema.optional(Schema.Unknown),
  error: Schema.optional(Schema.NullOr(Schema.Struct({ message: Schema.String }))),
  query: Schema.optional(Schema.String),
});
export type CodexThreadItem = typeof CodexThreadItem.Type;

export const CodexItemNotification = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  item: CodexThreadItem,
});

export const CodexDeltaNotification = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  itemId: Schema.String,
  delta: Schema.String,
});

export const CodexTurnNotification = Schema.Struct({
  threadId: Schema.String,
  turn: Schema.Struct({
    id: Schema.String,
    status: Schema.String,
    error: Schema.optional(Schema.NullOr(Schema.Struct({ message: Schema.String }))),
  }),
});

export const CodexPlanNotification = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  explanation: NullableString,
  plan: Schema.Array(Schema.Struct({ step: Schema.String, status: Schema.String })),
});

const CodexTokenBreakdown = Schema.Struct({
  totalTokens: Schema.Number,
  inputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
  cacheWriteInputTokens: Schema.optional(Schema.Number),
  outputTokens: Schema.Number,
  reasoningOutputTokens: Schema.Number,
});

export const CodexTokenUsageNotification = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  tokenUsage: Schema.Struct({
    total: CodexTokenBreakdown,
    last: CodexTokenBreakdown,
    modelContextWindow: NullableNumber,
  }),
});

export const CodexErrorNotification = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  willRetry: Schema.Boolean,
  error: Schema.Struct({ message: Schema.String }),
});

const CodexRateLimitWindow = Schema.Struct({
  usedPercent: Schema.Number,
  windowDurationMins: NullableNumber,
  resetsAt: NullableNumber,
});

export const CodexRateLimitSnapshot = Schema.Struct({
  limitId: Schema.optional(NullableString),
  limitName: Schema.optional(NullableString),
  primary: Schema.NullOr(CodexRateLimitWindow),
  secondary: Schema.NullOr(CodexRateLimitWindow),
  planType: Schema.optional(NullableString),
});
export type CodexRateLimitSnapshot = typeof CodexRateLimitSnapshot.Type;

export const CodexRateLimitsUpdatedNotification = Schema.Struct({ rateLimits: CodexRateLimitSnapshot });

export const CodexRateLimitsResponse = Schema.Struct({ rateLimits: CodexRateLimitSnapshot });

export const CodexAccountResponse = Schema.Struct({
  account: Schema.NullOr(
    Schema.Struct({
      type: Schema.String,
      email: Schema.optional(NullableString),
      planType: Schema.optional(NullableString),
    }),
  ),
  requiresOpenaiAuth: Schema.Boolean,
});

export const CodexModelListResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      model: Schema.String,
      displayName: Schema.String,
      description: Schema.String,
      hidden: Schema.Boolean,
      isDefault: Schema.Boolean,
      supportedReasoningEfforts: Schema.Array(Schema.Struct({ reasoningEffort: Schema.String })),
    }),
  ),
  nextCursor: NullableString,
});

export const CodexThreadResponse = Schema.Struct({
  thread: Schema.Struct({ id: Schema.String }),
  model: Schema.String,
});

export const CodexTurnStartResponse = Schema.Struct({ turn: Schema.Struct({ id: Schema.String }) });

export const CodexInitializeResponse = Schema.Struct({ userAgent: Schema.String });

export const CodexIgnoredResponse = Schema.Unknown;

export const CodexCommandApprovalParams = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  itemId: Schema.String,
  reason: Schema.optional(NullableString),
  command: Schema.optional(NullableString),
  cwd: Schema.optional(NullableString),
});

export const CodexFileChangeApprovalParams = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  itemId: Schema.String,
  reason: Schema.optional(NullableString),
  grantRoot: Schema.optional(NullableString),
});

export const CodexUserInputParams = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  itemId: Schema.String,
  questions: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      header: Schema.String,
      question: Schema.String,
      isOther: Schema.Boolean,
      isSecret: Schema.Boolean,
      options: Schema.NullOr(Schema.Array(Schema.Struct({ label: Schema.String, description: Schema.String }))),
    }),
  ),
});

export const CodexElicitationParams = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.NullOr(Schema.String),
  serverName: Schema.String,
  mode: Schema.String,
  message: Schema.String,
  requestedSchema: Schema.optional(Schema.Unknown),
  url: Schema.optional(Schema.String),
  elicitationId: Schema.optional(Schema.String),
});

export const CodexMcpEventNotification = Schema.Struct({
  notification: Schema.Struct({
    method: Schema.String,
    params: Schema.optional(Schema.Struct({ elicitationId: Schema.optional(Schema.String) })),
  }),
});

export const CodexPermissionsApprovalParams = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  itemId: Schema.String,
  cwd: Schema.String,
  reason: Schema.NullOr(Schema.String),
  permissions: Schema.Unknown,
});

export const CodexTurnSteerResponse = Schema.Struct({ turnId: Schema.String });
