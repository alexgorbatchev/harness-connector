import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Effect, Fiber, Option, Stream } from "effect";

import type { AgentEvent } from "../../types";
import { makeCodexConnector } from "../makeCodexConnector";
import { answerApprovals, createFakeCodex, type FakeCodex } from "./helpers";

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

describe("makeCodexConnector sandboxed threads", () => {
  let fake: FakeCodex;

  beforeEach(async () => {
    fake = await createFakeCodex();
  });

  afterEach(async () => {
    await fake.cleanup();
  });

  const paramsOf = async (method: string): Promise<unknown> => {
    const requests = await fake.requests();
    return requests.find((request) => request.method === method)?.params;
  };

  it("sends MCP servers as config overrides, the system prompt as base instructions, and an ephemeral flag", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    await Effect.runPromise(
      connector
        .startThread({
          cwd: "/tmp",
          permissionMode: "ask",
          mcpServers: {
            omi: { url: "https://mcp.example.com/mcp", headers: { Authorization: "Bearer t" } },
            plain: { url: "https://plain.example.com/mcp" },
          },
          persist: false,
          systemPrompt: "You are Omi.",
        })
        .pipe(Effect.scoped),
    );

    expect(await paramsOf("thread/start")).toEqual({
      cwd: "/tmp",
      approvalPolicy: "untrusted",
      sandbox: "workspace-write",
      config: {
        "mcp_servers.omi": { url: "https://mcp.example.com/mcp", http_headers: { Authorization: "Bearer t" } },
        "mcp_servers.plain": { url: "https://plain.example.com/mcp" },
      },
      baseInstructions: "You are Omi.",
      ephemeral: true,
    });
  });

  it("sends only the permission settings by default", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    await Effect.runPromise(connector.startThread({ cwd: "/tmp", permissionMode: "fullAccess" }).pipe(Effect.scoped));

    expect(await paramsOf("thread/start")).toEqual({
      cwd: "/tmp",
      approvalPolicy: "never",
      sandbox: "danger-full-access",
    });
  });

  it("applies MCP servers and the system prompt when resuming, without an ephemeral flag", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    const threadId = await Effect.runPromise(
      connector
        .startThread({
          cwd: "/tmp",
          permissionMode: "acceptEdits",
          resumeThreadId: "thread-9",
          mcpServers: { omi: { url: "https://mcp.example.com/mcp" } },
          systemPrompt: "You are Omi.",
        })
        .pipe(
          Effect.map((thread) => thread.threadId),
          Effect.scoped,
        ),
    );

    expect(threadId).toBe("thread-9");
    expect(await paramsOf("thread/resume")).toEqual({
      threadId: "thread-9",
      excludeTurns: true,
      cwd: "/tmp",
      approvalPolicy: "on-request",
      sandbox: "workspace-write",
      config: { "mcp_servers.omi": { url: "https://mcp.example.com/mcp" } },
      baseInstructions: "You are Omi.",
    });
  });

  it.each([
    [{ builtInTools: "none" as const }, 'Codex does not support `builtInTools: "none"`'],
    [{ isolated: true }, "Codex does not support `isolated`"],
    [{ persist: false, resumeThreadId: "thread-9" }, "A thread that is not persisted cannot resume another thread"],
    [{ mcpServers: { "bad.name": { url: "https://x" } } }, 'MCP server name "bad.name"'],
  ])("rejects %o before starting the app-server", async (extra, message) => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    const error = await Effect.runPromise(
      Effect.flip(connector.startThread({ cwd: "/tmp", permissionMode: "ask", ...extra })).pipe(Effect.scoped),
    );

    expect(error.reason).toBe("request");
    expect(error.message).toStartWith(message);
    expect(await fake.requests()).toEqual([]);
  });

  it("reports an MCP tool call with its server, tool, arguments, and structured result", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    const events = await Effect.runPromise(
      Effect.gen(function* () {
        const thread = yield* connector.startThread({ cwd: "/tmp", permissionMode: "ask" });
        const stream = yield* thread.subscribe;
        const collector = yield* stream.pipe(
          Stream.takeUntil((event) => event.type === "turn.completed"),
          Stream.filter((event) => event.type === "item.completed"),
          Stream.runCollect,
          Effect.forkChild,
        );
        yield* thread.sendMessage({ text: "mcp" });
        return yield* Fiber.join(collector);
      }).pipe(Effect.scoped),
    );

    const result = { content: [{ type: "text", text: "sum is 5" }], structuredContent: { sum: 5 }, _meta: null };
    expect(events).toEqual([
      {
        type: "item.completed",
        turnId: "turn-m",
        item: {
          kind: "toolCall",
          id: "mcp-1",
          name: "omi.add",
          server: "omi",
          tool: "add",
          input: { a: 2, b: 3 },
          output: JSON.stringify(result, null, 2),
          result: { content: [{ type: "text", text: "sum is 5" }], structuredContent: { sum: 5 } },
          error: null,
          status: "completed",
        },
      },
    ]);
  });
});

describe("makeCodexConnector probes", () => {
  let fake: FakeCodex;

  beforeEach(async () => {
    fake = await createFakeCodex();
  });

  afterEach(async () => {
    await fake.cleanup();
  });

  it("reports the version, signed-in account, and visible models", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    const status = await Effect.runPromise(connector.getStatus);

    expect(status).toEqual({
      provider: "codex",
      installed: true,
      version: "0.180.0",
      executablePath: fake.executablePath,
      auth: { status: "authenticated", email: "dev@example.com", planLabel: "ChatGPT Pro", method: "chatgpt" },
      models: [
        { id: "gpt-test", label: "GPT Test", description: "Default", isDefault: true, reasoningEfforts: ["low"] },
      ],
      message: null,
    });
  });

  it("reads usage limits from the app-server", async () => {
    const connector = makeCodexConnector({ executablePath: fake.executablePath });

    const limits = await Effect.runPromise(connector.getUsageLimits);

    expect(limits).toMatchObject({
      provider: "codex",
      available: true,
      planLabel: "ChatGPT Pro",
      windows: [{ id: "primary", usedPercent: 40 }],
    });
  });

  it("reports a probe that cannot start the app-server", async () => {
    const connector = makeCodexConnector({ executablePath: "/nonexistent/codex" });

    const status = await Effect.runPromise(connector.getStatus);

    expect(status).toMatchObject({ installed: true, version: null, auth: { status: "unknown" } });
    expect(status.message).toStartWith("Codex app-server probe failed:");
  });
});

describe("makeCodexConnector turn notifications", () => {
  let fake: FakeCodex;

  beforeEach(async () => {
    fake = await createFakeCodex();
  });

  afterEach(async () => {
    await fake.cleanup();
  });

  it("relays plans, token usage, limits, errors, and file and permission approvals", async () => {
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
        yield* answerApprovals(thread, approvals, ["accept", "acceptForSession"]).pipe(Effect.forkChild);
        const missing = yield* Effect.flip(thread.respondToInput("codex:missing", { action: "cancel", answers: {} }));
        expect(missing.reason).toBe("unknownInputRequest");
        yield* thread.sendMessage({ text: "extras" });
        return yield* Fiber.join(collector);
      }).pipe(Effect.scoped),
    );

    expect(events.map((event) => event.type)).toEqual([
      "turn.started",
      "item.started",
      "item.updated",
      "tokens.updated",
      "limits.updated",
      "error",
      "approval.requested",
      "approval.resolved",
      "item.completed",
      "approval.requested",
      "approval.resolved",
      "item.completed",
      "turn.completed",
    ]);
    expect(events).toContainEqual({
      type: "item.updated",
      turnId: "turn-x",
      item: {
        kind: "plan",
        id: "plan:turn-x",
        explanation: "Plan",
        steps: [
          { step: "look", status: "completed" },
          { step: "fix", status: "inProgress" },
        ],
      },
    });
    expect(events).toContainEqual({
      type: "tokens.updated",
      turnId: "turn-x",
      usage: {
        inputTokens: 20,
        cachedInputTokens: 5,
        cacheWriteInputTokens: 0,
        outputTokens: 10,
        reasoningOutputTokens: 2,
        totalTokens: 30,
        contextTokens: 30,
        contextWindow: 1000,
      },
    });
    expect(events).toContainEqual({ type: "error", message: "stream reset", willRetry: true });
    expect(events).toContainEqual({
      type: "approval.requested",
      request: {
        requestId: "codex:905",
        turnId: "turn-x",
        itemId: "patch-1",
        kind: "fileChange",
        title: "Apply file changes",
        detail: "Write access to /repo",
        reason: null,
      },
    });
    expect(events).toContainEqual({
      type: "item.completed",
      turnId: "turn-x",
      item: { kind: "assistantMessage", id: "echo-905", text: '{"decision":"accept"}', status: "completed" },
    });
    expect(events).toContainEqual({
      type: "item.completed",
      turnId: "turn-x",
      item: {
        kind: "assistantMessage",
        id: "echo-906",
        text: '{"permissions":{"network":true},"scope":"session"}',
        status: "completed",
      },
    });
    expect(events.at(-1)).toMatchObject({ type: "turn.completed", status: "failed", error: "gave up" });
  });
});
