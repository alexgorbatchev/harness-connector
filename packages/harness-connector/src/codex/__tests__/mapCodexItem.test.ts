import { describe, expect, it } from "bun:test";

import { mapCodexItem } from "../mapCodexItem";

describe("mapCodexItem", () => {
  it("maps file changes with their patch kinds", () => {
    const item = mapCodexItem(
      {
        type: "fileChange",
        id: "patch-1",
        status: "completed",
        changes: [
          { path: "a.ts", kind: { type: "add" }, diff: "+a" },
          { path: "b.ts", kind: { type: "update" }, diff: "-b\n+c" },
        ],
      },
      true,
    );

    expect(item).toEqual({
      kind: "fileChange",
      id: "patch-1",
      status: "completed",
      changes: [
        { path: "a.ts", kind: "add", diff: "+a" },
        { path: "b.ts", kind: "update", diff: "-b\n+c" },
      ],
    });
  });

  it("joins user input text parts and prefers reasoning summaries over raw content", () => {
    const user = mapCodexItem(
      {
        type: "userMessage",
        id: "u",
        content: [
          { type: "text", text: "one" },
          { type: "text", text: "two" },
        ],
      },
      true,
    );
    const reasoning = mapCodexItem({ type: "reasoning", id: "r", summary: ["short"], content: ["long"] }, false);

    expect(user).toEqual({ kind: "userMessage", id: "u", text: "one\ntwo" });
    expect(reasoning).toEqual({ kind: "reasoning", id: "r", text: "short", status: "inProgress" });
  });

  it("reports MCP tool errors as the tool output", () => {
    const item = mapCodexItem(
      {
        type: "mcpToolCall",
        id: "t",
        server: "docs",
        tool: "search",
        arguments: { q: "x" },
        status: "failed",
        error: { message: "boom" },
      },
      true,
    );

    expect(item).toEqual({
      kind: "toolCall",
      id: "t",
      name: "docs.search",
      input: { q: "x" },
      output: "boom",
      status: "failed",
    });
  });

  it("skips item types the shared model does not show", () => {
    expect(mapCodexItem({ type: "contextCompaction", id: "c" }, true)).toBeUndefined();
  });
});
