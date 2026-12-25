import type {
  ModelOption,
  ProviderStatus,
  ThreadItem,
  UsageLimits,
  UserInputRequest,
} from "@alexgorbatchev/harness-connector";

import type { ThreadSummary, ThreadView, UrlWait } from "../../../shared/types";
import { reduceThreadEvents } from "../../../shared/reduceThreadEvents";

const now = Date.UTC(2026, 0, 1, 12);
const cwd = "/example/workspace";
export const fixture_models: ModelOption[] = [
  {
    id: "example-model",
    label: "Example model",
    description: "Story fixture",
    isDefault: true,
    reasoningEfforts: ["low", "high"],
  },
];
export const fixture_providers: ProviderStatus[] = [
  {
    provider: "claude",
    installed: true,
    version: "1.0.0",
    executablePath: null,
    auth: { status: "authenticated", email: null, planLabel: "Example plan", method: null },
    models: fixture_models,
    message: null,
  },
  {
    provider: "codex",
    installed: false,
    version: null,
    executablePath: null,
    auth: { status: "unknown", email: null, planLabel: null, method: null },
    models: [],
    message: "Example provider is unavailable.",
  },
];
export const fixture_thread: ThreadSummary = {
  id: "example-thread",
  title: "Review a sample",
  provider: "claude",
  model: "example-model",
  effort: null,
  permissionMode: "ask",
  cwd,
  providerThreadId: null,
  createdAt: now - 180_000,
  updatedAt: now - 60_000,
  isRunning: false,
  isLive: false,
  costUsd: 0,
};
export const fixture_limits: UsageLimits[] = [
  {
    provider: "claude",
    checkedAt: new Date(now).toISOString(),
    available: true,
    unavailableReason: null,
    planLabel: "Example plan",
    windows: [
      {
        id: "session",
        kind: "session",
        label: "Session",
        usedPercent: 37.2,
        resetsAt: new Date(now + 3_600_000).toISOString(),
        windowDurationMins: 300,
      },
    ],
  },
];
export const fixture_wait: UrlWait = {
  requestId: "wait-1",
  title: "Confirmation",
  url: "https://example.test/confirm",
};
export const fixture_command: ThreadItem = {
  kind: "command",
  id: "command-1",
  command: "example-check",
  cwd,
  output: "Example command output",
  exitCode: 2,
  status: "failed",
};
export const fixture_input: UserInputRequest = {
  requestId: "input-1",
  turnId: "turn-1",
  source: "agent",
  title: "Choose a format",
  message: null,
  url: null,
  questions: [
    {
      id: "format",
      header: "Format",
      question: "Which output format?",
      options: [{ value: "plain", label: "Plain text", description: null }],
      isMultiSelect: false,
      allowsOther: false,
      isSecret: false,
      isRequired: true,
      valueType: "string",
    },
  ],
};
export const fixture_view: ThreadView = {
  ...reduceThreadEvents([]),
  entries: [
    { turnId: "turn-1", item: { kind: "userMessage", id: "user-1", text: "Review this example." } },
    {
      turnId: "turn-1",
      item: { kind: "assistantMessage", id: "assistant-1", text: "**Example review complete.**", status: "completed" },
    },
  ],
  urlWaits: [fixture_wait],
};
