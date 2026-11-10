import { Database } from "bun:sqlite";
import type { AgentEvent, PermissionMode, ProviderKind, ReasoningEffort } from "@alexgorbatchev/harness-connector";
import { Schema } from "effect";

import type { StoredEvent, ThreadSummary } from "../shared/types";

type ThreadRow = {
  id: string;
  provider: string;
  model: string | null;
  effort: string | null;
  permission_mode: string;
  cwd: string;
  title: string;
  provider_thread_id: string | null;
  created_at: number;
  updated_at: number;
  cost_usd: number;
};

type IdParams = { id: string };
type ThreadIdParams = { threadId: string };
type NoParams = [];
type SeqRow = { seq: number };
type InsertEventParams = { threadId: string; at: number; event: string };

type EventRow = {
  seq: number;
  at: number;
  event: string;
};

export type StoredThread = Omit<ThreadSummary, "isRunning" | "isLive">;

const Provider = Schema.Literals(["claude", "codex"]);
const Effort = Schema.NullOr(Schema.Literals(["low", "medium", "high", "xhigh", "max"]));
const Mode = Schema.Literals(["ask", "acceptEdits", "fullAccess"]);
const decodeProvider = Schema.decodeUnknownSync(Provider);
const decodeEffort = Schema.decodeUnknownSync(Effort);
const decodeMode = Schema.decodeUnknownSync(Mode);

function isAgentEvent(value: unknown): value is AgentEvent {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

function toThread(row: ThreadRow): StoredThread {
  const provider: ProviderKind = decodeProvider(row.provider);
  const effort: ReasoningEffort | null = decodeEffort(row.effort);
  const permissionMode: PermissionMode = decodeMode(row.permission_mode);
  return {
    id: row.id,
    provider,
    model: row.model,
    effort,
    permissionMode,
    cwd: row.cwd,
    title: row.title,
    providerThreadId: row.provider_thread_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    costUsd: row.cost_usd,
  };
}

/** SQLite persistence for playground threads and their raw connector events. */
export class ThreadStore {
  readonly #db: Database;

  constructor(path: string) {
    this.#db = new Database(path, { create: true, strict: true });
    this.#db.run("PRAGMA journal_mode = WAL;");
    this.#db.run(`
      CREATE TABLE IF NOT EXISTS threads (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        model TEXT,
        effort TEXT,
        permission_mode TEXT NOT NULL,
        cwd TEXT NOT NULL,
        title TEXT NOT NULL,
        provider_thread_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        cost_usd REAL NOT NULL DEFAULT 0
      )`);
    this.#db.run(`
      CREATE TABLE IF NOT EXISTS events (
        thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        at INTEGER NOT NULL,
        event TEXT NOT NULL,
        PRIMARY KEY (thread_id, seq)
      )`);
    this.#db.run("PRAGMA foreign_keys = ON;");
  }

  listThreads(): StoredThread[] {
    return this.#db.query<ThreadRow, NoParams>("SELECT * FROM threads ORDER BY updated_at DESC").all().map(toThread);
  }

  getThread(id: string): StoredThread | null {
    const row = this.#db.query<ThreadRow, IdParams>("SELECT * FROM threads WHERE id = $id").get({ id });
    return row ? toThread(row) : null;
  }

  insertThread(thread: StoredThread): void {
    this.#db
      .query(
        `INSERT INTO threads (id, provider, model, effort, permission_mode, cwd, title, provider_thread_id, created_at, updated_at, cost_usd)
         VALUES ($id, $provider, $model, $effort, $permissionMode, $cwd, $title, $providerThreadId, $createdAt, $updatedAt, $costUsd)`,
      )
      .run({
        id: thread.id,
        provider: thread.provider,
        model: thread.model,
        effort: thread.effort,
        permissionMode: thread.permissionMode,
        cwd: thread.cwd,
        title: thread.title,
        providerThreadId: thread.providerThreadId,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        costUsd: thread.costUsd,
      });
  }

  updateThread(thread: StoredThread): void {
    this.#db
      .query(
        `UPDATE threads SET model = $model, effort = $effort, permission_mode = $permissionMode, title = $title,
           provider_thread_id = $providerThreadId, updated_at = $updatedAt, cost_usd = $costUsd WHERE id = $id`,
      )
      .run({
        id: thread.id,
        model: thread.model,
        effort: thread.effort,
        permissionMode: thread.permissionMode,
        title: thread.title,
        providerThreadId: thread.providerThreadId,
        updatedAt: thread.updatedAt,
        costUsd: thread.costUsd,
      });
  }

  deleteThread(id: string): void {
    this.#db.query("DELETE FROM events WHERE thread_id = $id").run({ id });
    this.#db.query("DELETE FROM threads WHERE id = $id").run({ id });
  }

  appendEvent(threadId: string, event: AgentEvent): StoredEvent {
    const at = Date.now();
    const row = this.#db
      .query<SeqRow, InsertEventParams>(
        `INSERT INTO events (thread_id, seq, at, event)
         VALUES ($threadId, (SELECT COALESCE(MAX(seq), 0) + 1 FROM events WHERE thread_id = $threadId), $at, $event)
         RETURNING seq`,
      )
      .get({ threadId, at, event: JSON.stringify(event) });
    return { seq: row?.seq ?? 0, at, event };
  }

  listEvents(threadId: string): StoredEvent[] {
    return this.#db
      .query<EventRow, ThreadIdParams>("SELECT seq, at, event FROM events WHERE thread_id = $threadId ORDER BY seq")
      .all({ threadId })
      .flatMap((row) => {
        const event: unknown = JSON.parse(row.event);
        return isAgentEvent(event) ? [{ seq: row.seq, at: row.at, event }] : [];
      });
  }

  close(): void {
    this.#db.close();
  }
}
