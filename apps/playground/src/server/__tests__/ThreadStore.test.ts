import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ThreadStore } from "../ThreadStore";

describe("ThreadStore", () => {
  let directory: string;
  let store: ThreadStore;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "ccc-store-"));
    store = new ThreadStore(join(directory, "store.sqlite"));
  });

  afterEach(async () => {
    store.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("numbers events per thread and removes them with the thread", () => {
    store.insertThread({
      id: "th",
      provider: "codex",
      model: null,
      effort: "high",
      permissionMode: "ask",
      cwd: "/tmp",
      title: "Title",
      providerThreadId: null,
      createdAt: 1,
      updatedAt: 1,
      costUsd: 0,
    });

    const first = store.appendEvent("th", { type: "turn.started", turnId: "t" });
    const second = store.appendEvent("th", { type: "thread.closed", reason: null });

    expect([first.seq, second.seq]).toEqual([1, 2]);
    expect(store.listEvents("th").map((entry) => entry.event)).toEqual([
      { type: "turn.started", turnId: "t" },
      { type: "thread.closed", reason: null },
    ]);
    expect(store.getThread("th")?.effort).toBe("high");

    store.deleteThread("th");

    expect(store.getThread("th")).toBeNull();
    expect(store.listEvents("th")).toEqual([]);
  });
});
