import { describe, expect, it } from "bun:test";

import type { AgentEvent, UserInputRequest } from "@alexgorbatchev/harness-connector";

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
        { type: "turn.completed", turnId: "t1", status: "interrupted", error: null, sessionCostUsd: 0.02 },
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

  it("derives per-turn cost from the running session total and clears answered questions", () => {
    const view = reduceThreadEvents(
      stored([
        { type: "turn.started", turnId: "t1" },
        { type: "turn.completed", turnId: "t1", status: "completed", error: null, sessionCostUsd: 0.1 },
        { type: "turn.started", turnId: "t2" },
        {
          type: "input.requested",
          request: {
            requestId: "q",
            turnId: "t2",
            source: "agent",
            title: "Q",
            message: null,
            url: null,
            questions: [],
          },
        },
        { type: "input.resolved", requestId: "q", action: "submit" },
        { type: "turn.completed", turnId: "t2", status: "completed", error: null, sessionCostUsd: 0.25 },
      ]),
    );

    expect([view.turns["t1"]?.costUsd, view.turns["t2"]?.costUsd, view.sessionCostUsd]).toEqual([0.1, 0.15, 0.25]);
    expect(view.inputs).toEqual([]);
  });

  it("tracks a consented URL request until the server reports completion", () => {
    const request: UserInputRequest = {
      requestId: "u",
      turnId: "t1",
      source: "mcp",
      title: "docs needs input",
      message: null,
      url: "https://docs.example.com/connect",
      questions: [],
    };
    const waiting = reduceThreadEvents(
      stored([
        { type: "input.requested", request },
        { type: "input.resolved", requestId: "u", action: "submit" },
      ]),
    );
    const finished = reduceThreadEvents(
      stored([
        { type: "input.requested", request },
        { type: "input.resolved", requestId: "u", action: "submit" },
        { type: "input.completed", requestId: "u" },
      ]),
    );

    expect(waiting.urlWaits).toEqual([
      { requestId: "u", title: "docs needs input", url: "https://docs.example.com/connect" },
    ]);
    expect(finished.urlWaits).toEqual([]);
  });
});
