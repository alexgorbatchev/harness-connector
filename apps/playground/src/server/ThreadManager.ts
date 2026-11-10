import type {
  AgentEvent,
  ApprovalDecision,
  IAgentConnector,
  IAgentThread,
  ProviderKind,
  UsageLimits,
  UserInputResponse,
} from "@alexgorbatchev/harness-connector";
import { Effect, Exit, Scope, Stream } from "effect";

import type {
  CreateThreadRequest,
  SocketMessage,
  ThreadDetail,
  ThreadSummary,
  UpdateThreadRequest,
} from "../shared/types";
import type { StoredThread, ThreadStore } from "./ThreadStore";

type LiveThread = {
  thread: IAgentThread;
  scope: Scope.Closeable;
  isRunning: boolean;
};

type Connectors = Record<ProviderKind, IAgentConnector>;

export type Broadcast = (message: SocketMessage) => void;

const TITLE_LENGTH = 60;

function titleFrom(text: string): string {
  const firstLine = text.trim().split("\n")[0] ?? "";
  return firstLine.length > TITLE_LENGTH ? `${firstLine.slice(0, TITLE_LENGTH - 1)}…` : firstLine || "New thread";
}

/** Owns live connector threads: persists their events, broadcasts them, and resumes stored threads on demand. */
export class ThreadManager {
  readonly #store: ThreadStore;
  readonly #connectors: Connectors;
  readonly #broadcast: Broadcast;
  readonly #live = new Map<string, LiveThread>();
  readonly #starting = new Map<string, Promise<LiveThread>>();
  readonly #latestLimits = new Map<ProviderKind, UsageLimits>();

  constructor(store: ThreadStore, connectors: Connectors, broadcast: Broadcast) {
    this.#store = store;
    this.#connectors = connectors;
    this.#broadcast = broadcast;
  }

  latestLimits(provider: ProviderKind): UsageLimits | undefined {
    return this.#latestLimits.get(provider);
  }

  list(): ThreadSummary[] {
    return this.#store.listThreads().map((thread) => this.#summarize(thread));
  }

  get(id: string): ThreadDetail | null {
    const thread = this.#store.getThread(id);
    if (!thread) return null;
    return { thread: this.#summarize(thread), events: this.#store.listEvents(id) };
  }

  async create(request: CreateThreadRequest): Promise<ThreadSummary> {
    const now = Date.now();
    const stored: StoredThread = {
      id: crypto.randomUUID(),
      provider: request.provider,
      model: request.model,
      effort: request.effort,
      permissionMode: request.permissionMode,
      cwd: request.cwd,
      title: titleFrom(request.text),
      providerThreadId: null,
      createdAt: now,
      updatedAt: now,
      costUsd: 0,
    };
    this.#store.insertThread(stored);
    this.#publishSummary(stored);
    try {
      await this.send(stored.id, request.text);
    } catch (error) {
      this.#record(stored.id, { type: "error", message: errorMessage(error), willRetry: false });
    }
    return this.#summarize(this.#store.getThread(stored.id) ?? stored);
  }

  async send(id: string, text: string): Promise<void> {
    const live = await this.#ensureLive(id);
    this.#touch(id);
    // A message sent while the agent works joins the running turn instead of queueing a new one.
    if (live.isRunning) {
      await Effect.runPromise(live.thread.steer({ text }));
      return;
    }
    live.isRunning = true;
    await Effect.runPromise(live.thread.sendMessage({ text }));
  }

  async interrupt(id: string): Promise<void> {
    const live = this.#live.get(id);
    if (!live) return;
    await Effect.runPromise(live.thread.interrupt);
  }

  async respondToApproval(id: string, requestId: string, decision: ApprovalDecision): Promise<void> {
    const live = this.#live.get(id);
    if (!live) throw new Error("This thread has no live session; its pending approvals expired.");
    await Effect.runPromise(live.thread.respondToApproval(requestId, decision));
  }

  async respondToInput(id: string, requestId: string, response: UserInputResponse): Promise<void> {
    const live = this.#live.get(id);
    if (!live) throw new Error("This thread has no live session; its pending questions expired.");
    await Effect.runPromise(live.thread.respondToInput(requestId, response));
  }

  async update(id: string, patch: UpdateThreadRequest): Promise<ThreadSummary | null> {
    const thread = this.#store.getThread(id);
    if (!thread) return null;
    const next: StoredThread = {
      ...thread,
      ...(patch.title !== undefined ? { title: patch.title.trim() || thread.title } : {}),
      ...(patch.model !== undefined ? { model: patch.model } : {}),
      ...(patch.effort !== undefined ? { effort: patch.effort } : {}),
      ...(patch.permissionMode !== undefined ? { permissionMode: patch.permissionMode } : {}),
      updatedAt: Date.now(),
    };
    this.#store.updateThread(next);
    const isSessionSetting =
      patch.model !== undefined || patch.effort !== undefined || patch.permissionMode !== undefined;
    const live = this.#live.get(id);
    if (isSessionSetting && live && !live.isRunning) await this.#close(id);
    this.#publishSummary(next);
    return this.#summarize(next);
  }

  async delete(id: string): Promise<void> {
    await this.#close(id);
    this.#store.deleteThread(id);
    this.#broadcast({ type: "thread.deleted", threadId: id });
  }

  async shutdown(): Promise<void> {
    await Promise.all([...this.#live.keys()].map((id) => this.#close(id)));
  }

  #summarize(thread: StoredThread): ThreadSummary {
    const live = this.#live.get(thread.id);
    return { ...thread, isLive: live !== undefined, isRunning: live?.isRunning ?? false };
  }

  #publishSummary(thread: StoredThread): void {
    this.#broadcast({ type: "thread.updated", thread: this.#summarize(thread) });
  }

  #touch(id: string): void {
    const thread = this.#store.getThread(id);
    if (!thread) return;
    const next = { ...thread, updatedAt: Date.now() };
    this.#store.updateThread(next);
    this.#publishSummary(next);
  }

  #record(id: string, event: AgentEvent): void {
    const stored = this.#store.appendEvent(id, event);
    this.#broadcast({ type: "thread.event", threadId: id, stored });
  }

  #handleEvent(id: string, event: AgentEvent): void {
    this.#record(id, event);
    const live = this.#live.get(id);
    const thread = this.#store.getThread(id);
    if (!thread) return;
    if (event.type === "limits.updated") {
      this.#latestLimits.set(event.limits.provider, event.limits);
      this.#broadcast({ type: "limits.updated", limits: event.limits });
    }
    if (event.type === "thread.started" && event.model && event.model !== thread.model) {
      const next = { ...thread, model: event.model };
      this.#store.updateThread(next);
      this.#publishSummary(next);
    }
    if (event.type === "turn.started" && live && !live.isRunning) {
      live.isRunning = true;
      this.#publishSummary(thread);
    }
    if (event.type === "turn.completed" && live) {
      live.isRunning = false;
      const next = { ...thread, costUsd: event.sessionCostUsd ?? thread.costUsd, updatedAt: Date.now() };
      this.#store.updateThread(next);
      this.#publishSummary(next);
    }
    if (event.type === "thread.closed") {
      this.#live.delete(id);
      this.#publishSummary(thread);
    }
  }

  async #ensureLive(id: string): Promise<LiveThread> {
    const existing = this.#live.get(id);
    if (existing) return existing;
    const pending = this.#starting.get(id);
    if (pending) return pending;
    const starting = this.#start(id).finally(() => this.#starting.delete(id));
    this.#starting.set(id, starting);
    return starting;
  }

  async #start(id: string): Promise<LiveThread> {
    const stored = this.#store.getThread(id);
    if (!stored) throw new Error(`Thread ${id} does not exist.`);
    const connector = this.#connectors[stored.provider];
    const scope = await Effect.runPromise(Scope.make());
    const started = Effect.gen(function* () {
      const thread = yield* connector.startThread({
        cwd: stored.cwd,
        permissionMode: stored.permissionMode,
        ...(stored.model ? { model: stored.model } : {}),
        ...(stored.effort ? { effort: stored.effort } : {}),
        ...(stored.providerThreadId ? { resumeThreadId: stored.providerThreadId } : {}),
      });
      const events = yield* thread.subscribe;
      return { thread, events };
    }).pipe(Scope.provide(scope));
    const exit = await Effect.runPromiseExit(started);
    if (Exit.isFailure(exit)) {
      await Effect.runPromise(Scope.close(scope, exit));
      throw new Error(`Could not start the ${stored.provider} session: ${String(exit.cause)}`);
    }
    const { thread, events } = exit.value;
    const live: LiveThread = { thread, scope, isRunning: false };
    this.#live.set(id, live);
    Effect.runFork(
      events.pipe(
        Stream.runForEach((event) => Effect.sync(() => this.#handleEvent(id, event))),
        Effect.forkIn(scope),
      ),
    );
    if (stored.providerThreadId !== thread.threadId || (thread.model && stored.model !== thread.model)) {
      const next = { ...stored, providerThreadId: thread.threadId, model: thread.model ?? stored.model };
      this.#store.updateThread(next);
      this.#publishSummary(next);
    }
    return live;
  }

  async #close(id: string): Promise<void> {
    const live = this.#live.get(id);
    if (!live) return;
    this.#live.delete(id);
    await Effect.runPromise(Scope.close(live.scope, Exit.void));
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
