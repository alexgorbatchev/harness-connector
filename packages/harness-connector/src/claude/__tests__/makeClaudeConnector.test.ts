import { describe, expect, it } from "bun:test";

import type { PermissionResult, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { Option } from "effect";

import {
  assistant,
  callCanUseTool,
  callOnElicitation,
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
