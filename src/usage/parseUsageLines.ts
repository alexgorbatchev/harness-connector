import type { UsageRecord } from "../types";

const CLAUDE_SYNTHETIC_MODEL = "<synthetic>";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(line: string): JsonRecord | null {
  try {
    const parsed: unknown = JSON.parse(line);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function timestampMs(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Claude Code writes one transcript record per assistant content block, each repeating the parent
 * message's full `usage`; `seen` drops the repeats by message id and request id.
 */
export function parseClaudeUsageLine(line: string, seen: Set<string>): UsageRecord | null {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return null;
  const record = parseJson(line);
  if (!record || record["type"] !== "assistant") return null;
  const message = record["message"];
  if (!isRecord(message) || !isRecord(message["usage"])) return null;
  const model = typeof message["model"] === "string" ? message["model"] : "";
  if (model.length === 0 || model === CLAUDE_SYNTHETIC_MODEL) return null;
  const time = timestampMs(record["timestamp"]);
  if (time === null) return null;
  const messageId = typeof message["id"] === "string" ? message["id"] : "";
  const requestId = typeof record["requestId"] === "string" ? record["requestId"] : "";
  if (messageId || requestId) {
    const key = `${messageId}:${requestId}`;
    if (seen.has(key)) return null;
    seen.add(key);
  }
  const usage = message["usage"];
  const cost = record["costUSD"];
  return {
    provider: "claude",
    timestampMs: time,
    model,
    sessionId: typeof record["sessionId"] === "string" ? record["sessionId"] : "",
    inputTokens: count(usage["input_tokens"]),
    cachedInputTokens: count(usage["cache_read_input_tokens"]),
    cacheWriteInputTokens: count(usage["cache_creation_input_tokens"]),
    outputTokens: count(usage["output_tokens"]),
    reasoningOutputTokens: 0,
    costUsd: typeof cost === "number" && Number.isFinite(cost) ? cost : null,
  };
}

export type CodexRolloutState = {
  model: string;
  previousTotal: number;
  sessionId: string;
};

/**
 * Codex rollouts carry the model on `turn_context` lines and per-request usage on `token_count`
 * events. Repeated `token_count` events with an unchanged running total are rate-limit refreshes,
 * not new requests, so they are skipped.
 */
export function parseCodexUsageLine(line: string, state: CodexRolloutState): UsageRecord | null {
  const isTurnContext = line.includes('"turn_context"');
  if (!isTurnContext && !line.includes('"token_count"')) return null;
  const record = parseJson(line);
  if (!record || !isRecord(record["payload"])) return null;
  const payload = record["payload"];
  if (record["type"] === "turn_context") {
    if (typeof payload["model"] === "string") state.model = payload["model"];
    return null;
  }
  if (payload["type"] !== "token_count" || !isRecord(payload["info"])) return null;
  const info = payload["info"];
  const total = info["total_token_usage"];
  const last = info["last_token_usage"];
  if (!isRecord(total) || !isRecord(last)) return null;
  const runningTotal = count(total["total_tokens"]);
  if (runningTotal === state.previousTotal) return null;
  state.previousTotal = runningTotal;
  const time = timestampMs(record["timestamp"]);
  if (time === null) return null;
  const inputTokens = count(last["input_tokens"]);
  const cachedInputTokens = count(last["cached_input_tokens"]);
  return {
    provider: "codex",
    timestampMs: time,
    model: state.model || "unknown",
    sessionId: state.sessionId,
    inputTokens: Math.max(0, inputTokens - cachedInputTokens),
    cachedInputTokens,
    cacheWriteInputTokens: count(last["cache_write_input_tokens"]),
    outputTokens: count(last["output_tokens"]),
    reasoningOutputTokens: count(last["reasoning_output_tokens"]),
    costUsd: null,
  };
}
