import { describe, expect, it } from "bun:test";

import type { AgentEvent } from "claude-codex-connector";

import { reduceThreadEvents } from "../reduceThreadEvents";
import type { StoredEvent } from "../types";

function stored(events: AgentEvent[]): StoredEvent[] {
  return events.map((event, index) => ({ seq: index + 1, at: 1000 * (index + 1), event }));
}

describe("reduceThreadEvents", () => {
  it("builds streamed items, then settles the turn and its pending approvals", () => {
    const view = reduceThreadEvents(
      stored([
        { type: "turn.started", turnId: "t1" },
        {
          type: "item.started",
          turnId: "t1",
          item: { kind: "assistantMessage", id: "m", text: "", status: "inProgress" },
        },
        { type: "item.delta", turnId: "t1", itemId: "m", field: "text", delta: "Hi " },
        { type: "item.delta", turnId: "t1", itemId: "m", field: "text", delta: "there" },
        {
          type: "approval.requested",
          request: { requestId: "a", turnId: "t1", itemId: null, kind: "tool", title: "x", detail: "", reason: null },
        },
        { type: "turn.completed", turnId: "t1", status: "interrupted", error: null, costUsd: 0.02 },
      ]),
    );

    expect(view.entries).toEqual([
      { turnId: "t1", item: { kind: "assistantMessage", id: "m", text: "Hi there", status: "failed" } },
    ]);
    expect(view.approvals).toEqual([]);
    expect(view.isRunning).toBe(false);
    expect(view.turns["t1"]).toEqual({
      turnId: "t1",
      status: "interrupted",
      error: null,
      costUsd: 0.02,
      startedAt: 1000,
      completedAt: 6000,
    });
  });

  it("records non-retrying errors and a closed session", () => {
    const view = reduceThreadEvents(
      stored([
        { type: "error", message: "retrying", willRetry: true },
        { type: "error", message: "fatal", willRetry: false },
        { type: "thread.closed", reason: "exited" },
      ]),
    );

    expect(view.errors).toEqual(["fatal", "exited"]);
    expect(view.isClosed).toBe(true);
  });
});
