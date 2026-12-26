import { describe, expect, it } from "bun:test";

import { claudeToolResultText, claudeToolUseToItem, completeClaudeToolItem } from "../claudeToolItems";

describe("claudeToolUseToItem", () => {
  it("maps Bash to a command item and completes it with the tool result", () => {
    const started = claudeToolUseToItem("toolu_1", "Bash", { command: "ls" });
    const completed = completeClaudeToolItem(started, { output: "a\nb", isError: false });

    expect(completed).toEqual({
      kind: "command",
      id: "toolu_1",
      command: "ls",
      cwd: null,
      output: "a\nb",
      exitCode: 0,
      status: "completed",
    });
  });

  it("renders an Edit as a removed/added line diff", () => {
    const item = claudeToolUseToItem("toolu_2", "Edit", { file_path: "/x.ts", old_string: "a\nb", new_string: "c" });

    expect(item).toEqual({
      kind: "fileChange",
      id: "toolu_2",
      changes: [{ path: "/x.ts", kind: "update", diff: "-a\n-b\n+c" }],
      status: "inProgress",
    });
  });

  it("maps TodoWrite to plan steps", () => {
    const item = claudeToolUseToItem("toolu_3", "TodoWrite", {
      todos: [
        { content: "one", status: "completed" },
        { content: "two", status: "in_progress" },
        { content: "three", status: "pending" },
      ],
    });

    expect(item).toEqual({
      kind: "plan",
      id: "toolu_3",
      explanation: null,
      steps: [
        { step: "one", status: "completed" },
        { step: "two", status: "inProgress" },
        { step: "three", status: "pending" },
      ],
    });
  });
});

describe("Claude MCP tool items", () => {
  it("splits the server from the tool name and keeps the structured result", () => {
    const started = claudeToolUseToItem("toolu_4", "mcp__omi__add", { a: 2 });
    const completed = completeClaudeToolItem(started, {
      output: '{"sum":5}',
      isError: false,
      content: '{"sum":5}',
      toolUseResult: { content: '{"sum":5}', structuredContent: { sum: 5 } },
    });

    expect(completed).toEqual({
      kind: "toolCall",
      id: "toolu_4",
      name: "mcp__omi__add",
      server: "omi",
      tool: "add",
      input: { a: 2 },
      output: '{"sum":5}',
      result: { content: [{ type: "text", text: '{"sum":5}' }], structuredContent: { sum: 5 } },
      error: null,
      status: "completed",
    });
  });

  it("prefers a configured server name that contains the separator", () => {
    const item = claudeToolUseToItem("toolu_5", "mcp__my__server__list_items", {}, ["my__server"]);

    expect(item).toMatchObject({ server: "my__server", tool: "list_items" });
  });

  it("keeps content blocks and reports no structured content when the tool returned none", () => {
    const started = claudeToolUseToItem("toolu_6", "mcp__omi__list", {});
    const blocks = [
      { type: "text", text: "a" },
      { type: "image", source: { type: "base64", data: "x" } },
    ];
    const completed = completeClaudeToolItem(started, {
      output: "a",
      isError: false,
      content: blocks,
      toolUseResult: blocks,
    });

    expect(completed).toMatchObject({ result: { content: blocks, structuredContent: null }, error: null });
  });

  it("reports a failed MCP call as an error without a result", () => {
    const started = claudeToolUseToItem("toolu_7", "mcp__omi__explode", {});
    const failed = completeClaudeToolItem(started, { output: "kaboom", isError: true, toolUseResult: "Error: kaboom" });
    const unfinished = completeClaudeToolItem(started, { output: "", isError: true });

    expect(failed).toMatchObject({ status: "failed", output: "kaboom", result: null, error: "kaboom" });
    expect(unfinished).toMatchObject({ status: "failed", result: null, error: "The tool call did not finish." });
  });

  it("treats tools without the MCP prefix or a server as built-in", () => {
    const builtIn = claudeToolUseToItem("toolu_8", "Read", { file_path: "/x" });
    const bare = claudeToolUseToItem("toolu_9", "mcp__solo", {});
    const completed = completeClaudeToolItem(builtIn, { output: "text", isError: false, content: "text" });

    expect(builtIn).toMatchObject({ server: null, tool: "Read" });
    expect(bare).toMatchObject({ server: null, tool: "mcp__solo" });
    expect(completed).toMatchObject({ status: "completed", output: "text", result: null, error: null });
  });
});

describe("claudeToolResultText", () => {
  it("flattens text blocks and ignores other block types", () => {
    expect(claudeToolResultText([{ type: "text", text: "x" }, { type: "image" }, { type: "text", text: "y" }])).toBe(
      "x\ny",
    );
  });
});
