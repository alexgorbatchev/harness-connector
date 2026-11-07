import { describe, expect, it } from "bun:test";

import { claudeToolResultText, claudeToolUseToItem, completeClaudeToolItem } from "../claudeToolItems";

describe("claudeToolUseToItem", () => {
  it("maps Bash to a command item and completes it with the tool result", () => {
    const started = claudeToolUseToItem("toolu_1", "Bash", { command: "ls" });
    const completed = completeClaudeToolItem(started, "a\nb", false);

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

describe("claudeToolResultText", () => {
  it("flattens text blocks and ignores other block types", () => {
    expect(claudeToolResultText([{ type: "text", text: "x" }, { type: "image" }, { type: "text", text: "y" }])).toBe(
      "x\ny",
    );
  });
});
