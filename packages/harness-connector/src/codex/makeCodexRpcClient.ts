import { Deferred, Effect, Queue, Schema, Scope, Stream } from "effect";

import { ConnectorError } from "../ConnectorError";
import { childEnvironment } from "../internal/childEnvironment";
import type {
  CodexNotification,
  CodexRequestId,
  CodexRequestMethod,
  CodexRequestParams,
  CodexServerRequest,
} from "./CodexMethods";

const InboundMessage = Schema.Struct({
  id: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  method: Schema.optional(Schema.String),
  params: Schema.optional(Schema.Unknown),
  result: Schema.optional(Schema.Unknown),
  error: Schema.optional(Schema.Struct({ code: Schema.Number, message: Schema.String })),
});

const decodeInbound = Schema.decodeUnknownOption(Schema.fromJsonString(InboundMessage));

const SHUTDOWN_GRACE_MS = 3_000;

export type CodexRpcClientOptions = {
  executablePath: string;
  cwd: string;
  env?: Record<string, string | undefined>;
};

export type CodexRpcClient = {
  /** Sends a request and decodes the response with `schema`; only the fields the schema names are read. */
  readonly request: <M extends CodexRequestMethod, A>(
    method: M,
    params: CodexRequestParams<M>,
    schema: Schema.Decoder<A>,
  ) => Effect.Effect<A, ConnectorError>;
  readonly notify: (method: "initialized") => Effect.Effect<void, ConnectorError>;
  readonly respond: (id: CodexRequestId, result: unknown) => Effect.Effect<void, ConnectorError>;
  readonly respondError: (id: CodexRequestId, code: number, message: string) => Effect.Effect<void, ConnectorError>;
  /** Single-consumer streams: run each one once. */
  readonly notifications: Stream.Stream<CodexNotification>;
  readonly serverRequests: Stream.Stream<CodexServerRequest>;
  /** Completes with the exit code once the app-server process ends. */
  readonly exited: Effect.Effect<number>;
};

function connectorError(reason: ConnectorError["reason"], message: string, cause?: unknown): ConnectorError {
  return new ConnectorError({ provider: "codex", reason, message, cause });
}

/**
 * Spawns `codex app-server` and speaks its newline-delimited JSON-RPC (no `jsonrpc` field) over stdio.
 * The process is terminated when the surrounding scope closes.
 */
export const makeCodexRpcClient = Effect.fn("makeCodexRpcClient")(function* (options: CodexRpcClientOptions) {
  const scope = yield* Effect.scope;
  const process = yield* Effect.acquireRelease(
    Effect.try({
      try: () =>
        Bun.spawn([options.executablePath, "app-server"], {
          cwd: options.cwd,
          env: childEnvironment(Bun.env, options.env),
          stdin: "pipe",
          stdout: "pipe",
          stderr: "pipe",
        }),
      catch: (cause) => connectorError("spawnFailed", `Could not start ${options.executablePath} app-server.`, cause),
    }),
    (child) =>
      Effect.promise(async () => {
        if (child.exitCode !== null) return;
        child.kill("SIGTERM");
        const timeout = Bun.sleep(SHUTDOWN_GRACE_MS).then(() => "timeout");
        if ((await Promise.race([child.exited, timeout])) === "timeout") child.kill("SIGKILL");
      }),
  );

  // Queues buffer until the single consumer (the connector) starts reading, so nothing is lost at startup.
  const notifications = yield* Queue.unbounded<CodexNotification>();
  const serverRequests = yield* Queue.unbounded<CodexServerRequest>();
  const exitCode = yield* Deferred.make<number>();
  const pending = new Map<string, Deferred.Deferred<unknown, ConnectorError>>();
  const stderrTail: string[] = [];
  let nextId = 1;

  const write = (message: unknown): Effect.Effect<void, ConnectorError> =>
    Effect.try({
      try: () => {
        process.stdin.write(`${JSON.stringify(message)}\n`);
        process.stdin.flush();
      },
      catch: (cause) => connectorError("processExited", "Codex app-server stdin is closed.", cause),
    });

  const failPending = (message: string): Effect.Effect<void> =>
    Effect.forEach(
      [...pending.values()],
      (deferred) => Deferred.fail(deferred, connectorError("processExited", message)),
      {
        discard: true,
      },
    ).pipe(Effect.tap(() => Effect.sync(() => pending.clear())));

  const handleLine = (line: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      if (line.trim().length === 0) return;
      const decoded = decodeInbound(line);
      if (decoded._tag === "None") return;
      const message = decoded.value;
      if (message.method !== undefined && message.id !== undefined) {
        yield* Queue.offer(serverRequests, { id: message.id, method: message.method, params: message.params });
        return;
      }
      if (message.method !== undefined) {
        yield* Queue.offer(notifications, { method: message.method, params: message.params });
        return;
      }
      if (message.id === undefined) return;
      const key = String(message.id);
      const deferred = pending.get(key);
      if (!deferred) return;
      pending.delete(key);
      if (message.error) {
        yield* Deferred.fail(deferred, connectorError("request", message.error.message, message.error));
        return;
      }
      yield* Deferred.succeed(deferred, message.result);
    });

  yield* Stream.fromReadableStream({
    evaluate: () => process.stdout,
    onError: (cause) => connectorError("protocol", "Failed reading Codex app-server stdout.", cause),
  }).pipe(Stream.decodeText, Stream.splitLines, Stream.runForEach(handleLine), Effect.ignore, Effect.forkIn(scope));

  yield* Stream.fromReadableStream({
    evaluate: () => process.stderr,
    onError: (cause) => connectorError("protocol", "Failed reading Codex app-server stderr.", cause),
  }).pipe(
    Stream.decodeText,
    Stream.splitLines,
    Stream.runForEach((line) =>
      Effect.sync(() => {
        stderrTail.push(line);
        if (stderrTail.length > 20) stderrTail.shift();
      }),
    ),
    Effect.ignore,
    Effect.forkIn(scope),
  );

  yield* Effect.promise(() => process.exited).pipe(
    Effect.flatMap((code) =>
      failPending(`Codex app-server exited with code ${code}. ${stderrTail.join("\n")}`.trim()).pipe(
        Effect.andThen(Deferred.succeed(exitCode, code)),
      ),
    ),
    Effect.forkIn(scope),
  );

  yield* Scope.addFinalizer(scope, failPending("Codex app-server client closed."));

  const request = <M extends CodexRequestMethod, A>(
    method: M,
    params: CodexRequestParams<M>,
    schema: Schema.Decoder<A>,
  ): Effect.Effect<A, ConnectorError> =>
    Effect.gen(function* () {
      const id = nextId++;
      const deferred = yield* Deferred.make<unknown, ConnectorError>();
      pending.set(String(id), deferred);
      yield* write({ id, method, params });
      const result = yield* Deferred.await(deferred);
      return yield* Schema.decodeUnknownEffect(schema)(result).pipe(
        Effect.mapError((cause) => connectorError("protocol", `Unexpected ${method} response shape.`, cause)),
      );
    });

  const client: CodexRpcClient = {
    request,
    notify: (method) => write({ method }),
    respond: (id, result) => write({ id, result }),
    respondError: (id, code, message) => write({ id, error: { code, message } }),
    notifications: Stream.fromQueue(notifications),
    serverRequests: Stream.fromQueue(serverRequests),
    exited: Deferred.await(exitCode),
  };
  return client;
});
