import { mkdir } from "node:fs/promises";

import {
  makeClaudeConnector,
  makeCodexConnector,
  type IAgentConnector,
  type ProviderKind,
  type ProviderStatus,
  type UsageLimits,
} from "@alexgorbatchev/harness-connector";
import { Effect, Schema } from "effect";

import index from "../client/index.html";
import type { ErrorResponse, LimitsResponse, ProvidersResponse, UsageHistoryResponse } from "../shared/types";
import { createConfig } from "./createConfig";
import { readUsageInWorker } from "./readUsageInWorker";
import { ThreadManager, type Broadcast } from "./ThreadManager";
import { ThreadStore } from "./ThreadStore";

const SOCKET_TOPIC = "playground";
const STATUS_TTL_MS = 60_000;
const LIMITS_TTL_MS = 30_000;
const DAY_MS = 86_400_000;

const Provider = Schema.Literals(["claude", "codex"]);
const Effort = Schema.NullOr(Schema.Literals(["low", "medium", "high", "xhigh", "max"]));
const Mode = Schema.Literals(["ask", "acceptEdits", "fullAccess"]);
const CreateThreadBody = Schema.Struct({
  provider: Provider,
  model: Schema.NullOr(Schema.String),
  effort: Effort,
  permissionMode: Mode,
  cwd: Schema.String,
  text: Schema.String,
});
const SendMessageBody = Schema.Struct({ text: Schema.String });
const ApprovalBody = Schema.Struct({
  requestId: Schema.String,
  decision: Schema.Literals(["accept", "acceptForSession", "decline", "cancel"]),
});
const InputResponseBody = Schema.Struct({
  requestId: Schema.String,
  response: Schema.Struct({
    action: Schema.Literals(["submit", "decline", "cancel"]),
    answers: Schema.Record(Schema.String, Schema.Array(Schema.String)),
  }),
});
const UpdateThreadBody = Schema.Struct({
  title: Schema.optional(Schema.String),
  model: Schema.optional(Schema.NullOr(Schema.String)),
  effort: Schema.optional(Effort),
  permissionMode: Schema.optional(Mode),
});

const config = createConfig(Bun.env, `${import.meta.dir}/../..`);
await mkdir(config.stateDirectory, { recursive: true });

const connectors: Record<ProviderKind, IAgentConnector> = {
  claude: makeClaudeConnector(),
  codex: makeCodexConnector({ clientName: "harness_connector_playground" }),
};
const store = new ThreadStore(`${config.stateDirectory}/playground.sqlite`);

let publish: Broadcast = () => undefined;
const manager = new ThreadManager(store, connectors, (message) => publish(message));

type Cached<A> = { value: A; at: number };
let statusCache: Cached<ProviderStatus[]> | null = null;
let statusInFlight: Promise<ProviderStatus[]> | null = null;
const limitsCache = new Map<ProviderKind, Cached<UsageLimits>>();

async function providerStatuses(isForced: boolean): Promise<ProviderStatus[]> {
  if (!isForced && statusCache && Date.now() - statusCache.at < STATUS_TTL_MS) return statusCache.value;
  statusInFlight ??= Effect.runPromise(
    Effect.all([connectors.claude.getStatus, connectors.codex.getStatus], { concurrency: "unbounded" }),
  )
    .then((value) => {
      statusCache = { value, at: Date.now() };
      return value;
    })
    .finally(() => {
      statusInFlight = null;
    });
  return statusInFlight;
}

async function usageLimits(isForced: boolean): Promise<LimitsResponse> {
  const providers: ProviderKind[] = ["claude", "codex"];
  const errors: string[] = [];
  const limits = await Promise.all(
    providers.map(async (provider) => {
      const streamed = manager.latestLimits(provider);
      const cached = limitsCache.get(provider);
      const fresh = [streamed, cached?.value]
        .filter((value): value is UsageLimits => value !== undefined)
        .sort((left, right) => right.checkedAt.localeCompare(left.checkedAt))[0];
      if (!isForced && fresh && Date.now() - Date.parse(fresh.checkedAt) < LIMITS_TTL_MS) return fresh;
      const result = await Effect.runPromise(Effect.result(connectors[provider].getUsageLimits));
      if (result._tag === "Failure") {
        errors.push(`${provider}: ${result.failure.message}`);
        return fresh ?? null;
      }
      limitsCache.set(provider, { value: result.success, at: Date.now() });
      return result.success;
    }),
  );
  return { limits: limits.filter((value): value is UsageLimits => value !== null), errors };
}

function json<A>(body: A, status = 200): Response {
  return Response.json(body, { status });
}

function fail(status: number, error: unknown): Response {
  const body: ErrorResponse = { error: error instanceof Error ? error.message : String(error) };
  return json(body, status);
}

async function decodeBody<A>(request: Request, schema: Schema.Decoder<A>): Promise<A> {
  const body: unknown = await request.json();
  return Schema.decodeUnknownSync(schema)(body);
}

type RouteHandler = () => Promise<Response>;

async function handle(run: RouteHandler): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    return fail(error instanceof Schema.SchemaError ? 400 : 500, error);
  }
}

const server = Bun.serve({
  port: config.port,
  hostname: "127.0.0.1",
  development: Bun.env.NODE_ENV === "production" ? false : { hmr: true, console: true },
  routes: {
    "/": index,
    "/t/*": index,
    "/usage": index,
    "/api/health": () => json({ ok: true }),
    "/api/providers": {
      GET: (request) =>
        handle(async () => {
          const isForced = new URL(request.url).searchParams.has("refresh");
          const body: ProvidersResponse = {
            providers: await providerStatuses(isForced),
            defaultCwd: config.defaultCwd,
          };
          return json(body);
        }),
    },
    "/api/limits": {
      GET: (request) => handle(async () => json(await usageLimits(new URL(request.url).searchParams.has("refresh")))),
    },
    "/api/usage": {
      GET: (request) =>
        handle(async () => {
          const days = Math.min(90, Math.max(1, Number(new URL(request.url).searchParams.get("days") ?? "7") || 7));
          const body: UsageHistoryResponse = {
            days: await readUsageInWorker({ sinceMs: Date.now() - days * DAY_MS, homeDirectory: config.homeDirectory }),
          };
          return json(body);
        }),
    },
    "/api/threads": {
      GET: () => handle(async () => json({ threads: manager.list() })),
      POST: (request) =>
        handle(async () => json({ thread: await manager.create(await decodeBody(request, CreateThreadBody)) }, 201)),
    },
    "/api/threads/:id": {
      GET: (request) =>
        handle(async () => {
          const detail = manager.get(request.params.id);
          return detail ? json(detail) : fail(404, "Thread not found.");
        }),
      PATCH: (request) =>
        handle(async () => {
          const thread = await manager.update(request.params.id, await decodeBody(request, UpdateThreadBody));
          return thread ? json({ thread }) : fail(404, "Thread not found.");
        }),
      DELETE: (request) =>
        handle(async () => {
          await manager.delete(request.params.id);
          return new Response(null, { status: 204 });
        }),
    },
    "/api/threads/:id/messages": {
      POST: (request) =>
        handle(async () => {
          const body = await decodeBody(request, SendMessageBody);
          await manager.send(request.params.id, body.text);
          return new Response(null, { status: 202 });
        }),
    },
    "/api/threads/:id/interrupt": {
      POST: (request) =>
        handle(async () => {
          await manager.interrupt(request.params.id);
          return new Response(null, { status: 202 });
        }),
    },
    "/api/threads/:id/approvals": {
      POST: (request) =>
        handle(async () => {
          const body = await decodeBody(request, ApprovalBody);
          await manager.respondToApproval(request.params.id, body.requestId, body.decision);
          return new Response(null, { status: 202 });
        }),
    },
    "/api/threads/:id/inputs": {
      POST: (request) =>
        handle(async () => {
          const body = await decodeBody(request, InputResponseBody);
          await manager.respondToInput(request.params.id, body.requestId, {
            action: body.response.action,
            answers: Object.fromEntries(Object.entries(body.response.answers).map(([id, values]) => [id, [...values]])),
          });
          return new Response(null, { status: 202 });
        }),
    },
  },
  fetch(request, bunServer) {
    if (new URL(request.url).pathname === "/ws" && bunServer.upgrade(request)) return undefined;
    return fail(404, "Not found.");
  },
  websocket: {
    open(socket) {
      socket.subscribe(SOCKET_TOPIC);
    },
    message() {},
  },
});

publish = (message) => {
  server.publish(SOCKET_TOPIC, JSON.stringify(message));
};

const shutdown = async () => {
  await manager.shutdown();
  store.close();
  await server.stop();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());

console.log(`playground listening on ${server.url}`);
