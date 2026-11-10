import type { ApprovalDecision, UsageLimits, UserInputResponse } from "@alexgorbatchev/harness-connector";

import { reduceThreadEvent, reduceThreadEvents } from "../../shared/reduceThreadEvents";
import type {
  CreateThreadRequest,
  ProvidersResponse,
  SocketMessage,
  ThreadSummary,
  ThreadView,
  UpdateThreadRequest,
} from "../../shared/types";
import { playgroundApi } from "./playgroundApi";

export type ConnectionState = "connecting" | "open" | "closed";

export type PlaygroundState = {
  threads: ThreadSummary[];
  hasLoadedThreads: boolean;
  views: Record<string, ThreadView>;
  providers: ProvidersResponse | null;
  limits: UsageLimits[];
  limitErrors: string[];
  connection: ConnectionState;
  notice: string | null;
};

type Listener = () => void;
type Unsubscribe = () => boolean;
type AsyncAction<A> = () => Promise<A>;

const RECONNECT_DELAYS_MS = [500, 1000, 2000, 5000];

function isSocketMessage(value: unknown): value is SocketMessage {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";
}

function sortThreads(threads: ThreadSummary[]): ThreadSummary[] {
  return [...threads].sort((left, right) => right.updatedAt - left.updatedAt);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Client state for the playground: REST snapshots plus live WebSocket events, exposed to React as an external store. */
export class PlaygroundStore {
  #state: PlaygroundState = {
    threads: [],
    hasLoadedThreads: false,
    views: {},
    providers: null,
    limits: [],
    limitErrors: [],
    connection: "connecting",
    notice: null,
  };
  readonly #listeners = new Set<Listener>();
  #socket: WebSocket | null = null;
  #reconnectAttempt = 0;

  subscribe = (listener: Listener): Unsubscribe => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSnapshot = (): PlaygroundState => this.#state;

  start(): void {
    this.#connect();
    void this.refreshThreads();
    void this.refreshProviders(false);
    void this.refreshLimits(false);
  }

  async refreshThreads(): Promise<void> {
    await this.#guard(async () => {
      const { threads } = await playgroundApi.threads();
      this.#set({ threads: sortThreads(threads), hasLoadedThreads: true });
    });
  }

  async refreshProviders(isForced: boolean): Promise<void> {
    await this.#guard(async () => this.#set({ providers: await playgroundApi.providers(isForced) }));
  }

  async refreshLimits(isForced: boolean): Promise<void> {
    await this.#guard(async () => {
      const response = await playgroundApi.limits(isForced);
      this.#set({ limits: response.limits, limitErrors: response.errors });
    });
  }

  async loadThread(id: string): Promise<void> {
    await this.#guard(async () => {
      const detail = await playgroundApi.thread(id);
      this.#upsertThread(detail.thread);
      this.#set({ views: { ...this.#state.views, [id]: reduceThreadEvents(detail.events) } });
    });
  }

  async createThread(request: CreateThreadRequest): Promise<string | null> {
    return this.#guard(async () => {
      const { thread } = await playgroundApi.createThread(request);
      this.#upsertThread(thread);
      return thread.id;
    });
  }

  async sendMessage(id: string, text: string): Promise<void> {
    await this.#guard(() => playgroundApi.sendMessage(id, { text }));
  }

  async interrupt(id: string): Promise<void> {
    await this.#guard(() => playgroundApi.interrupt(id));
  }

  async respondToApproval(id: string, requestId: string, decision: ApprovalDecision): Promise<void> {
    await this.#guard(() => playgroundApi.respondToApproval(id, { requestId, decision }));
  }

  async respondToInput(id: string, requestId: string, response: UserInputResponse): Promise<void> {
    await this.#guard(() => playgroundApi.respondToInput(id, { requestId, response }));
  }

  async updateThread(id: string, patch: UpdateThreadRequest): Promise<void> {
    await this.#guard(async () => this.#upsertThread((await playgroundApi.updateThread(id, patch)).thread));
  }

  async deleteThread(id: string): Promise<void> {
    await this.#guard(() => playgroundApi.deleteThread(id));
  }

  dismissNotice(): void {
    this.#set({ notice: null });
  }

  async #guard<A>(run: AsyncAction<A>): Promise<A | null> {
    try {
      return await run();
    } catch (error) {
      this.#set({ notice: errorText(error) });
      return null;
    }
  }

  #set(patch: Partial<PlaygroundState>): void {
    this.#state = { ...this.#state, ...patch };
    for (const listener of this.#listeners) listener();
  }

  #upsertThread(thread: ThreadSummary): void {
    const others = this.#state.threads.filter((candidate) => candidate.id !== thread.id);
    this.#set({ threads: sortThreads([...others, thread]) });
  }

  #mergeLimits(limits: UsageLimits): void {
    const others = this.#state.limits.filter((candidate) => candidate.provider !== limits.provider);
    this.#set({ limits: [...others, limits].sort((left, right) => left.provider.localeCompare(right.provider)) });
  }

  #handleMessage(message: SocketMessage): void {
    switch (message.type) {
      case "thread.updated":
        this.#upsertThread(message.thread);
        return;
      case "thread.deleted": {
        const { [message.threadId]: _removed, ...views } = this.#state.views;
        this.#set({ threads: this.#state.threads.filter((thread) => thread.id !== message.threadId), views });
        return;
      }
      case "thread.event": {
        const view = this.#state.views[message.threadId];
        if (!view) return;
        if (message.stored.seq !== view.lastSeq + 1 && message.stored.seq > view.lastSeq) {
          void this.loadThread(message.threadId);
          return;
        }
        this.#set({ views: { ...this.#state.views, [message.threadId]: reduceThreadEvent(view, message.stored) } });
        return;
      }
      case "limits.updated":
        this.#mergeLimits(message.limits);
        return;
      default:
        return;
    }
  }

  #connect(): void {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${protocol}//${location.host}/ws`);
    this.#socket = socket;
    this.#set({ connection: "connecting" });
    socket.addEventListener("open", () => {
      const isReconnect = this.#reconnectAttempt > 0;
      this.#reconnectAttempt = 0;
      this.#set({ connection: "open" });
      if (!isReconnect) return;
      void this.refreshThreads();
      for (const id of Object.keys(this.#state.views)) void this.loadThread(id);
    });
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      const parsed: unknown = JSON.parse(event.data);
      if (isSocketMessage(parsed)) this.#handleMessage(parsed);
    });
    socket.addEventListener("close", () => {
      if (this.#socket !== socket) return;
      this.#set({ connection: "closed" });
      const delay = RECONNECT_DELAYS_MS[Math.min(this.#reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
      this.#reconnectAttempt += 1;
      setTimeout(() => this.#connect(), delay);
    });
  }
}
