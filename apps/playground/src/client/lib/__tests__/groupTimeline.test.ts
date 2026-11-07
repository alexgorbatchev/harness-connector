import { describe, expect, it } from "bun:test";

import { groupTimeline } from "../groupTimeline";

describe("groupTimeline", () => {
  it("groups agent work between messages and closes completed turns", () => {
    const blocks = groupTimeline(
      [
        { turnId: "t1", item: { kind: "userMessage", id: "u", text: "go" } },
        { turnId: "t1", item: { kind: "reasoning", id: "r", text: "", status: "completed" } },
        {
          turnId: "t1",
          item: { kind: "command", id: "c1", command: "ls", cwd: null, output: "", exitCode: 0, status: "completed" },
        },
        {
          turnId: "t1",
          item: { kind: "command", id: "c2", command: "pwd", cwd: null, output: "", exitCode: 0, status: "completed" },
        },
        { turnId: "t1", item: { kind: "assistantMessage", id: "a", text: "done", status: "completed" } },
      ],
      { t1: { turnId: "t1", status: "completed", error: null, costUsd: null, startedAt: 0, completedAt: 1 } },
    );

    expect(blocks).toMatchObject([
      { kind: "user" },
      { kind: "work", items: [{ id: "c1" }, { id: "c2" }] },
      { kind: "assistant" },
      { kind: "turnEnd" },
    ]);
    expect(blocks).toHaveLength(4);
  });

  it("keeps a running turn open", () => {
    const blocks = groupTimeline([{ turnId: "t1", item: { kind: "userMessage", id: "u", text: "go" } }], {
      t1: { turnId: "t1", status: "running", error: null, costUsd: null, startedAt: 0, completedAt: null },
    });

    expect(blocks.map((block) => block.kind)).toEqual(["user"]);
  });
});
