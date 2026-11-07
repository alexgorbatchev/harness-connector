import { Schema } from "effect";

const RawEnv = Schema.Struct({
  PORT: Schema.optional(Schema.String),
  HOME: Schema.optional(Schema.String),
  PLAYGROUND_STATE_DIR: Schema.optional(Schema.String),
  PLAYGROUND_DEFAULT_CWD: Schema.optional(Schema.String),
});

export type PlaygroundConfig = {
  port: number;
  homeDirectory: string;
  stateDirectory: string;
  defaultCwd: string;
};

/** Builds the server configuration from raw environment values; `appDirectory` anchors relative defaults. */
export function createConfig(env: Record<string, string | undefined>, appDirectory: string): PlaygroundConfig {
  const raw = Schema.decodeUnknownSync(RawEnv)(env);
  const port = Number(raw.PORT ?? "4317");
  if (!Number.isInteger(port) || port <= 0 || port > 65_535)
    throw new Error(`PORT must be a TCP port, got ${raw.PORT}`);
  const homeDirectory = raw.HOME ?? "/";
  return {
    port,
    homeDirectory,
    stateDirectory: raw.PLAYGROUND_STATE_DIR ?? `${appDirectory}/.state`,
    defaultCwd: raw.PLAYGROUND_DEFAULT_CWD ?? homeDirectory,
  };
}
