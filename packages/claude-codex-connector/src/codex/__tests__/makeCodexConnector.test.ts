import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Effect, Fiber, Option, Stream } from "effect";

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
      { type: "turn.completed", turnId: "turn-1", status: "completed", error: null, sessionCostUsd: null },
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

describe("makeCodexConnector input requests", () => {
  let fake: FakeCodex;

  beforeEach(async () => {
    fake = await createFakeCodex();
  });

  afterEach(async () => {
    await fake.cleanup();
  });

  it("relays agent questions and MCP forms, and answers with typed payloads", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const thread = yield* connector.startThread({ cwd: "/tmp", permissionMode: "ask" });
        const stream = yield* thread.subscribe;
        const requests = yield* thread.subscribe;
        const collector = yield* stream.pipe(
          Stream.takeUntil((event) => event.type === "turn.completed"),
          Stream.runCollect,
          Effect.forkChild,
        );
        const asked = yield* requests.pipe(
          Stream.filter((event) => event.type === "input.requested"),
          Stream.take(2),
          Stream.mapEffect((event) =>
            thread
              .respondToInput(event.request.requestId, {
                action: "submit",
                answers: { color: ["blue"], limit: ["5"], exact: ["true"] },
              })
              .pipe(Effect.as(event.request)),
          ),
          Stream.runCollect,
          Effect.forkChild,
        );
        yield* thread.sendMessage({ text: "questions" });
        return { events: yield* Fiber.join(collector), requests: yield* Fiber.join(asked) };
      }).pipe(Effect.scoped),
    );

    expect(result.requests).toEqual([
      {
        requestId: "codex:902",
        turnId: "turn-q",
        source: "agent",
        title: "Codex has a question",
        message: null,
        url: null,
        questions: [
          {
            id: "color",
            header: "Color",
            question: "Pick a color?",
            options: [
              { value: "red", label: "red", description: "warm" },
              { value: "blue", label: "blue", description: "cool" },
            ],
            isMultiSelect: false,
            allowsOther: false,
            isSecret: false,
            isRequired: true,
            valueType: "string",
          },
        ],
      },
      {
        requestId: "codex:903",
        turnId: "turn-q",
        source: "mcp",
        title: "docs needs input",
        message: "Configure search",
        url: null,
        questions: [
          {
            id: "limit",
            header: "Limit",
            question: "Limit",
            options: [],
            isMultiSelect: false,
            allowsOther: true,
            isSecret: false,
            isRequired: true,
            valueType: "integer",
          },
          {
            id: "exact",
            header: "exact",
            question: "exact",
            options: [
              { value: "true", label: "Yes", description: null },
              { value: "false", label: "No", description: null },
            ],
            isMultiSelect: false,
            allowsOther: false,
            isSecret: false,
            isRequired: false,
            valueType: "boolean",
          },
        ],
      },
    ]);
    const echoes = result.events.filter((event) => event.type === "item.completed");
    expect(echoes.map((event) => event.item)).toEqual([
      {
        kind: "assistantMessage",
        id: "echo-902",
        text: JSON.stringify({
          answers: { color: { answers: ["blue"] }, limit: { answers: ["5"] }, exact: { answers: ["true"] } },
        }),
        status: "completed",
      },
      {
        kind: "assistantMessage",
        id: "echo-903",
        text: JSON.stringify({ action: "accept", content: { limit: 5, exact: true }, _meta: null }),
        status: "completed",
      },
    ]);
  });

  it("steers the running turn with the expected turn id", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    const steered = await Effect.runPromise(
      Effect.gen(function* () {
        const thread = yield* connector.startThread({ cwd: "/tmp", permissionMode: "ask" });
        const stream = yield* thread.subscribe;
        const collector = yield* stream.pipe(
          Stream.filter((event) => event.type === "item.completed"),
          Stream.filter((event) => event.item.id === "steer-1"),
          Stream.runHead,
          Effect.forkChild,
        );
        yield* thread.sendMessage({ text: "questions" });
        yield* thread.steer({ text: "also do this" });
        return yield* Fiber.join(collector);
      }).pipe(Effect.scoped),
    );

    expect(steered).toEqual(
      Option.some({
        type: "item.completed",
        turnId: "turn-q",
        item: { kind: "userMessage", id: "steer-1", text: "also do this" },
      }),
    );
  });
});

describe("makeCodexConnector URL elicitations", () => {
  let fake: FakeCodex;

  beforeEach(async () => {
    fake = await createFakeCodex();
  });

  afterEach(async () => {
    await fake.cleanup();
  });

  it("accepts on consent without content and reports the completion notice", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    const events = await Effect.runPromise(
      Effect.gen(function* () {
        const thread = yield* connector.startThread({ cwd: "/tmp", permissionMode: "ask" });
        const stream = yield* thread.subscribe;
        const requests = yield* thread.subscribe;
        const collector = yield* stream.pipe(
          Stream.takeUntil((event) => event.type === "turn.completed"),
          Stream.runCollect,
          Effect.forkChild,
        );
        yield* requests.pipe(
          Stream.filter((event) => event.type === "input.requested"),
          Stream.runHead,
          Effect.flatMap(() => thread.respondToInput("codex:904", { action: "submit", answers: {} })),
          Effect.forkChild,
        );
        yield* thread.sendMessage({ text: "url" });
        return yield* Fiber.join(collector);
      }).pipe(Effect.scoped),
    );

    expect(events.filter((event) => event.type.startsWith("input.") || event.type === "item.completed")).toEqual([
      {
        type: "input.requested",
        request: {
          requestId: "codex:904",
          turnId: "turn-u",
          source: "mcp",
          title: "docs needs input",
          message: "Sign in to Docs",
          url: "https://docs.example.com/connect",
          questions: [],
        },
      },
      { type: "input.resolved", requestId: "codex:904", action: "submit" },
      {
        type: "item.completed",
        turnId: "turn-u",
        item: {
          kind: "assistantMessage",
          id: "echo-904",
          text: JSON.stringify({ action: "accept", content: null, _meta: null }),
          status: "completed",
        },
      },
      { type: "input.completed", requestId: "codex:904" },
    ]);
  });
});
