import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Effect } from "effect";

import { readUsageHistory } from "../readUsageHistory";

const CLAUDE_BLOCK = (text: string) =>
  JSON.stringify({
    type: "assistant",
    timestamp: "2026-11-07T12:00:00.000Z",
    requestId: "req_1",
    sessionId: "s1",
    costUSD: 0.5,
    message: {
      id: "msg_1",
      model: "claude-opus-5-5",
      content: [{ type: "text", text }],
      usage: { input_tokens: 10, cache_read_input_tokens: 100, cache_creation_input_tokens: 5, output_tokens: 20 },
    },
  });

const CODEX_ROLLOUT = [
  { timestamp: "2026-11-07T12:00:00.000Z", type: "turn_context", payload: { model: "gpt-6-luna" } },
  {
    timestamp: "2026-11-07T12:00:01.000Z",
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: { total_tokens: 130 },
        last_token_usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 30, reasoning_output_tokens: 5 },
      },
    },
  },
  {
    timestamp: "2026-11-07T12:00:02.000Z",
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: { total_tokens: 130 },
        last_token_usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 30, reasoning_output_tokens: 5 },
      },
    },
  },
]
  .map((line) => JSON.stringify(line))
  .join("\n");

describe("readUsageHistory", () => {
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "ccc-usage-"));
    await mkdir(join(home, ".claude/projects/p"), { recursive: true });
    await mkdir(join(home, ".codex/sessions/2026/11/07"), { recursive: true });
    await Bun.write(
      join(home, ".claude/projects/p/s1.jsonl"),
      [CLAUDE_BLOCK("a"), CLAUDE_BLOCK("b"), '{"type":"user"}'].join("\n"),
    );
    await Bun.write(join(home, ".codex/sessions/2026/11/07/rollout-x.jsonl"), CODEX_ROLLOUT);
  });

  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });

  it("counts each Claude message once and skips repeated Codex token totals", async () => {
    const days = await Effect.runPromise(
      readUsageHistory({ sinceMs: Date.parse("2026-11-01T00:00:00Z"), homeDirectory: home }),
    );

    expect(days.map(({ date: _date, ...day }) => day)).toEqual([
      {
        provider: "claude",
        model: "claude-opus-5-5",
        requests: 1,
        inputTokens: 10,
        cachedInputTokens: 100,
        cacheWriteInputTokens: 5,
        outputTokens: 20,
        reasoningOutputTokens: 0,
        costUsd: 0.5,
      },
      {
        provider: "codex",
        model: "gpt-6-luna",
        requests: 1,
        inputTokens: 60,
        cachedInputTokens: 40,
        cacheWriteInputTokens: 0,
        outputTokens: 30,
        reasoningOutputTokens: 5,
        costUsd: null,
      },
    ]);
  });

  it("ignores records before the window", async () => {
    const days = await Effect.runPromise(
      readUsageHistory({ sinceMs: Date.parse("2026-11-08T00:00:00Z"), homeDirectory: home }),
    );

    expect(days).toEqual([]);
  });
});
