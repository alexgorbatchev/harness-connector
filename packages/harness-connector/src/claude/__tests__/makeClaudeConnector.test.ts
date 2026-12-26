import { describe, expect, it } from "bun:test";

import type { Options, PermissionResult, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { Effect, Option } from "effect";

import type { ThreadOptions } from "../../types";
import { makeClaudeConnector } from "../makeClaudeConnector";
import {
  assistant,
  callCanUseTool,
  callOnElicitation,
  completedToolCalls,
  createFakeClaudeQuery,
  elicitationComplete,
  messageStart,
  normalizeTurnIds,
  resultAborted,
  resultSuccess,
  runFakeThread,
  streamEvent,
  systemInit,
  textBlock,
  textBlockStart,
  textDelta,
  toolResult,
  toolUseBlock,
  waitFor,
} from "./helpers";

describe("makeClaudeConnector", () => {
  it("streams a turn with text and a tool call, then reports session tokens and cost", async () => {
    const prompts: SDKUserMessage[] = [];
    const events = await runFakeThread(
      async (session) => {
        prompts.push(await session.nextPrompt());
        session.emit(systemInit("claude-test"));
        session.emit(streamEvent(messageStart("msg_1")));
        session.emit(streamEvent(textBlockStart(0)));
        session.emit(streamEvent(textDelta(0, "Hel")));
        session.emit(assistant("msg_1", [textBlock("Hello")]));
        session.emit(assistant("msg_2", [toolUseBlock("toolu_1", "Bash", { command: "ls" })]));
        session.emit(toolResult("toolu_1", "a.txt", false));
        session.emit(resultSuccess({ totalCostUsd: 0.5, inputTokens: 100, outputTokens: 20 }));
      },
      {},
      1,
    );

    expect(prompts).toEqual([{ type: "user", message: { role: "user", content: "hi" }, parent_tool_use_id: null }]);
    expect(normalizeTurnIds(events)).toEqual([
      { type: "turn.started", turnId: "turn-1" },
      { type: "item.completed", turnId: "turn-1", item: { kind: "userMessage", id: "user:turn-1", text: "hi" } },
      { type: "thread.started", threadId: expect.any(String), model: "claude-test" },
      {
        type: "item.started",
        turnId: "turn-1",
        item: { kind: "assistantMessage", id: "msg_1:0", text: "", status: "inProgress" },
      },
      { type: "item.delta", turnId: "turn-1", itemId: "msg_1:0", field: "text", delta: "Hel" },
      {
        type: "item.completed",
        turnId: "turn-1",
        item: { kind: "assistantMessage", id: "msg_1:0", text: "Hello", status: "completed" },
      },
      {
        type: "item.started",
        turnId: "turn-1",
        item: {
          kind: "command",
          id: "toolu_1",
          command: "ls",
          cwd: null,
          output: "",
          exitCode: null,
          status: "inProgress",
        },
      },
      {
        type: "item.completed",
        turnId: "turn-1",
        item: {
          kind: "command",
          id: "toolu_1",
          command: "ls",
          cwd: null,
          output: "a.txt",
          exitCode: 0,
          status: "completed",
        },
      },
      {
        type: "tokens.updated",
        turnId: "turn-1",
        usage: {
          inputTokens: 100,
          cachedInputTokens: 0,
          cacheWriteInputTokens: 0,
          outputTokens: 20,
          reasoningOutputTokens: 0,
          totalTokens: 120,
          contextTokens: 120,
          contextWindow: 200_000,
        },
      },
      { type: "turn.completed", turnId: "turn-1", status: "completed", error: null, sessionCostUsd: 0.5 },
    ]);
  });

  it("answers tool approvals and AskUserQuestion through the CLI permission callback", async () => {
    const results: (PermissionResult | null)[] = [];
    const events = await runFakeThread(
      async (session) => {
        await session.nextPrompt();
        results.push(await callCanUseTool(session, "Bash", { command: "rm -rf build" }, "r1"));
        results.push(
          await callCanUseTool(
            session,
            "AskUserQuestion",
            {
              questions: [
                {
                  question: "Color?",
                  header: "Color",
                  multiSelect: false,
                  options: [{ label: "Red" }, { label: "Blue" }],
                },
              ],
            },
            "r2",
          ),
        );
        session.emit(resultSuccess({ totalCostUsd: 0.1, inputTokens: 1, outputTokens: 1 }));
      },
      { approval: "accept", input: { action: "submit", answers: { "Color?": ["Blue"] } } },
      1,
    );

    expect(results).toEqual([
      { behavior: "allow", updatedInput: { command: "rm -rf build" } },
      {
        behavior: "allow",
        updatedInput: {
          questions: [
            { question: "Color?", header: "Color", multiSelect: false, options: [{ label: "Red" }, { label: "Blue" }] },
          ],
          answers: { "Color?": "Blue" },
        },
      },
    ]);
    expect(
      events.filter((event) => event.type.startsWith("approval.") || event.type.startsWith("input.")),
    ).toMatchObject([
      { type: "approval.requested", request: { requestId: "claude:r1", kind: "command", detail: "rm -rf build" } },
      { type: "approval.resolved", requestId: "claude:r1", decision: "accept" },
      { type: "input.requested", request: { requestId: "claude:r2", source: "agent", questions: [{ id: "Color?" }] } },
      { type: "input.resolved", requestId: "claude:r2", action: "submit" },
    ]);
  });

  it("accepts a URL elicitation on consent and reports the server's completion notice", async () => {
    const results: unknown[] = [];
    const events = await runFakeThread(
      async (session) => {
        await session.nextPrompt();
        results.push(
          await callOnElicitation(session, {
            serverName: "docs",
            message: "Sign in to Docs",
            mode: "url",
            url: "https://docs.example.com/connect",
            elicitationId: "el-1",
          }),
        );
        session.emit(elicitationComplete("el-1"));
        session.emit(elicitationComplete("el-unknown"));
        session.emit(resultSuccess({ totalCostUsd: 0.1, inputTokens: 1, outputTokens: 1 }));
      },
      { input: { action: "submit", answers: {} } },
      1,
    );

    expect(results).toEqual([{ action: "accept" }]);
    expect(events.filter((event) => event.type.startsWith("input."))).toEqual([
      {
        type: "input.requested",
        request: {
          requestId: "claude:elicitation:el-1",
          turnId: expect.any(String),
          source: "mcp",
          title: "docs needs input",
          message: "Sign in to Docs",
          url: "https://docs.example.com/connect",
          questions: [],
        },
      },
      { type: "input.resolved", requestId: "claude:elicitation:el-1", action: "submit" },
      { type: "input.completed", requestId: "claude:elicitation:el-1" },
    ]);
  });

  it("keeps a steered turn open across the CLI's aborted segment", async () => {
    const prompts: SDKUserMessage[] = [];
    const events = await runFakeThread(
      async (session) => {
        prompts.push(await session.nextPrompt());
        session.emit(assistant("msg_1", [toolUseBlock("toolu_1", "Bash", { command: "sleep 60" })]));
        prompts.push(await session.nextPrompt());
        session.emit(
          resultAborted({ totalCostUsd: 0.2, inputTokens: 10, outputTokens: 1, terminalReason: "aborted_tools" }),
        );
        session.emit(assistant("msg_2", [textBlock("Steered")]));
        session.emit(resultSuccess({ totalCostUsd: 0.3, inputTokens: 20, outputTokens: 2 }));
      },
      { steer: "stop sleeping" },
      1,
    );

    expect(prompts.map((prompt) => prompt.priority)).toEqual([undefined, "now"]);
    expect(
      normalizeTurnIds(events.filter((event) => event.type !== "tokens.updated" && event.type !== "item.started")),
    ).toEqual([
      { type: "turn.started", turnId: "turn-1" },
      { type: "item.completed", turnId: "turn-1", item: { kind: "userMessage", id: "user:turn-1", text: "hi" } },
      {
        type: "item.completed",
        turnId: "turn-1",
        item: { kind: "userMessage", id: expect.any(String), text: "stop sleeping" },
      },
      {
        type: "item.completed",
        turnId: "turn-1",
        item: {
          kind: "command",
          id: "toolu_1",
          command: "sleep 60",
          cwd: null,
          output: "",
          exitCode: 1,
          status: "failed",
        },
      },
      {
        type: "item.completed",
        turnId: "turn-1",
        item: { kind: "assistantMessage", id: "msg_2:0", text: "Steered", status: "completed" },
      },
      { type: "turn.completed", turnId: "turn-1", status: "completed", error: null, sessionCostUsd: 0.3 },
    ]);
  });

  it("opens a turn for output the CLI produces on its own", async () => {
    const events = await runFakeThread(
      async (session) => {
        await session.nextPrompt();
        session.emit(resultSuccess({ totalCostUsd: 0.1, inputTokens: 1, outputTokens: 1 }));
        session.emit(assistant("msg_wake", [textBlock("Background task finished")]));
        session.emit(resultSuccess({ totalCostUsd: 0.2, inputTokens: 2, outputTokens: 2 }));
      },
      {},
      2,
    );

    expect(
      normalizeTurnIds(
        events.filter(
          (event) =>
            event.type === "turn.started" || event.type === "turn.completed" || event.type === "item.completed",
        ),
      ),
    ).toEqual([
      { type: "turn.started", turnId: "turn-1" },
      { type: "item.completed", turnId: "turn-1", item: { kind: "userMessage", id: "user:turn-1", text: "hi" } },
      { type: "turn.completed", turnId: "turn-1", status: "completed", error: null, sessionCostUsd: 0.1 },
      { type: "turn.started", turnId: "turn-2" },
      {
        type: "item.completed",
        turnId: "turn-2",
        item: { kind: "assistantMessage", id: "msg_wake:0", text: "Background task finished", status: "completed" },
      },
      { type: "turn.completed", turnId: "turn-2", status: "completed", error: null, sessionCostUsd: 0.2 },
    ]);
  });

  it("reports an interrupted turn after interrupt", async () => {
    const events = await runFakeThread(
      async (session) => {
        await session.nextPrompt();
        session.emit(assistant("msg_1", [textBlock("Working")]));
        await waitFor(() => session.interrupts() > 0);
        session.emit(
          resultAborted({ totalCostUsd: 0.1, inputTokens: 1, outputTokens: 1, terminalReason: "aborted_streaming" }),
        );
      },
      { interruptOnReply: true },
      1,
    );

    expect(Option.fromNullishOr(events.at(-1))).toEqual(
      Option.some({
        type: "turn.completed",
        turnId: expect.any(String),
        status: "interrupted",
        error: "error_during_execution",
        sessionCostUsd: 0.1,
      }),
    );
  });
});

const SANDBOX_KEYS = ["systemPrompt", "mcpServers", "tools", "settingSources", "strictMcpConfig", "persistSession"];

/** Starts a thread, returns the sandboxing part of the SDK options it built, and finishes the session. */
async function sandboxOptions(threadOptions: Partial<ThreadOptions>, appendSystemPrompt: string) {
  let captured: Options | null = null;
  const connector = makeClaudeConnector({
    executablePath: "/bin/true",
    appendSystemPrompt,
    query: createFakeClaudeQuery(async (session) => {
      captured = session.options;
    }),
  });
  await Effect.runPromise(
    connector.startThread({ cwd: "/tmp", permissionMode: "ask", ...threadOptions }).pipe(Effect.scoped),
  );
  const options: Options = captured ?? {};
  return Object.fromEntries(Object.entries(options).filter(([key]) => SANDBOX_KEYS.includes(key)));
}

describe("makeClaudeConnector sandboxed threads", () => {
  it("maps HTTP MCP servers, no built-in tools, isolation, no persistence, and a custom system prompt", async () => {
    const options = await sandboxOptions(
      {
        mcpServers: {
          omi: { url: "https://mcp.example.com/mcp", headers: { Authorization: "Bearer t" } },
          plain: { url: "https://plain.example.com/mcp" },
        },
        builtInTools: "none",
        isolated: true,
        persist: false,
        systemPrompt: "You are Omi.",
      },
      "ignored",
    );

    expect(options).toEqual({
      systemPrompt: "You are Omi.",
      mcpServers: {
        omi: { type: "http", url: "https://mcp.example.com/mcp", headers: { Authorization: "Bearer t" } },
        plain: { type: "http", url: "https://plain.example.com/mcp" },
      },
      tools: [],
      settingSources: [],
      strictMcpConfig: true,
      persistSession: false,
    });
  });

  it("keeps the Claude Code preset, its append, and the SDK defaults when no sandbox option is set", async () => {
    const options = await sandboxOptions({ builtInTools: "default", isolated: false, persist: true }, "Be terse.");

    expect(options).toEqual({ systemPrompt: { type: "preset", preset: "claude_code", append: "Be terse." } });
  });

  it.each([
    [{ persist: false, resumeThreadId: "session-9" }, "A thread that is not persisted cannot resume another thread"],
    [{ mcpServers: { "bad name": { url: "https://x" } } }, 'MCP server name "bad name"'],
  ])("rejects %o before starting a session", async (extra, message) => {
    let started = false;
    const connector = makeClaudeConnector({
      executablePath: "/bin/true",
      query: createFakeClaudeQuery(async () => {
        started = true;
      }),
    });

    const error = await Effect.runPromise(
      Effect.flip(connector.startThread({ cwd: "/tmp", permissionMode: "ask", ...extra })).pipe(Effect.scoped),
    );

    expect(error.reason).toBe("request");
    expect(error.message).toStartWith(message);
    expect(started).toBe(false);
  });

  it("reports an MCP tool call with its server, tool, arguments, and structured result", async () => {
    const events = await runFakeThread(
      async (session) => {
        await session.nextPrompt();
        session.emit(assistant("msg_1", [toolUseBlock("toolu_1", "mcp__omi__add", { a: 2, b: 3 })]));
        session.emit(
          toolResult("toolu_1", '{"sum":5}', false, { content: '{"sum":5}', structuredContent: { sum: 5 } }),
        );
        session.emit(assistant("msg_2", [toolUseBlock("toolu_2", "mcp__omi__explode", {})]));
        session.emit(toolResult("toolu_2", "kaboom", true, "Error: kaboom"));
        session.emit(resultSuccess({ totalCostUsd: 0, inputTokens: 1, outputTokens: 1 }));
      },
      {},
      1,
      { mcpServers: { omi: { url: "https://mcp.example.com/mcp" } }, builtInTools: "none" },
    );

    expect(completedToolCalls(events)).toEqual([
      {
        kind: "toolCall",
        id: "toolu_1",
        name: "mcp__omi__add",
        server: "omi",
        tool: "add",
        input: { a: 2, b: 3 },
        output: '{"sum":5}',
        result: { content: [{ type: "text", text: '{"sum":5}' }], structuredContent: { sum: 5 } },
        error: null,
        status: "completed",
      },
      {
        kind: "toolCall",
        id: "toolu_2",
        name: "mcp__omi__explode",
        server: "omi",
        tool: "explode",
        input: {},
        output: "kaboom",
        result: null,
        error: "kaboom",
        status: "failed",
      },
    ]);
  });
});
