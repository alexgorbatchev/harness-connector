import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Effect, Fiber, Stream } from "effect";

import type { AgentEvent } from "../../types";
import { makeCodexConnector } from "../makeCodexConnector";
import { createFakeCodex, type FakeCodex } from "./helpers";

describe("makeCodexConnector", () => {
  let fake: FakeCodex;

  beforeEach(async () => {
    fake = await createFakeCodex();
  });

  afterEach(async () => {
    await fake.cleanup();
  });

  it("streams a turn, relays a command approval, and completes after the decision", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    const events = await Effect.runPromise(
      Effect.gen(function* () {
        const thread = yield* connector.startThread({ cwd: "/tmp", permissionMode: "ask" });
        const stream = yield* thread.subscribe;
        const approvals = yield* thread.subscribe;
        const collector = yield* stream.pipe(
          Stream.takeUntil((event) => event.type === "turn.completed"),
          Stream.runCollect,
          Effect.forkChild,
        );
        yield* approvals.pipe(
          Stream.filter((event) => event.type === "approval.requested"),
          Stream.runHead,
          Effect.flatMap(() => thread.respondToApproval("codex:900", "accept")),
          Effect.forkChild,
        );
        const turnId = yield* thread.sendMessage({ text: "hi" });
        expect(turnId).toBe("turn-1");
        expect(thread.threadId).toBe("thread-1");
        expect(thread.model).toBe("fake-model");
        return yield* Fiber.join(collector);
      }).pipe(Effect.scoped),
    );

    const expected: AgentEvent[] = [
      { type: "turn.started", turnId: "turn-1" },
      {
        type: "item.started",
        turnId: "turn-1",
        item: { kind: "assistantMessage", id: "msg-1", text: "", status: "inProgress" },
      },
      { type: "item.delta", turnId: "turn-1", itemId: "msg-1", field: "text", delta: "Hel" },
      { type: "item.delta", turnId: "turn-1", itemId: "msg-1", field: "text", delta: "lo" },
      {
        type: "item.completed",
        turnId: "turn-1",
        item: { kind: "assistantMessage", id: "msg-1", text: "Hello", status: "completed" },
      },
      {
        type: "approval.requested",
        request: {
          requestId: "codex:900",
          turnId: "turn-1",
          itemId: "cmd-1",
          kind: "command",
          title: "Run command",
          detail: "rm -rf build",
          reason: "cleanup",
        },
      },
      { type: "approval.resolved", requestId: "codex:900", decision: "accept" },
      {
        type: "item.completed",
        turnId: "turn-1",
        item: {
          kind: "command",
          id: "cmd-1",
          command: "rm -rf build",
          cwd: "/tmp",
          output: "ok",
          exitCode: 0,
          status: "completed",
        },
      },
      { type: "turn.completed", turnId: "turn-1", status: "completed", error: null, costUsd: null },
    ];
    expect(events).toEqual(expected);
  });

  it("rejects an unknown approval id", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const thread = yield* connector.startThread({ cwd: "/tmp", permissionMode: "ask" });
        return yield* Effect.flip(thread.respondToApproval("codex:missing", "accept"));
      }).pipe(Effect.scoped),
    );

    expect(result.reason).toBe("unknownApproval");
    expect(result.message).toBe("No pending approval codex:missing.");
  });

  it("reports a missing executable as not installed", async () => {
    const connector = makeCodexConnector({ executablePath: "/nonexistent/codex" });

    const result = await Effect.runPromise(
      Effect.flip(connector.startThread({ cwd: "/tmp", permissionMode: "ask" })).pipe(Effect.scoped),
    );

    expect(result.reason).toBe("spawnFailed");
  });
});
