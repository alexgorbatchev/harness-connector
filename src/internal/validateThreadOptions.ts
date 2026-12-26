import { Effect } from "effect";

import { ConnectorError } from "../ConnectorError";
import type { ProviderKind, ThreadOptions } from "../types";

/** Both CLIs build tool names and config keys from the server name, so it is limited to these characters. */
const MCP_SERVER_NAME = /^[A-Za-z0-9_-]+$/;

/** Rejects thread options that no provider can honor. */
export function validateThreadOptions(
  provider: ProviderKind,
  options: ThreadOptions,
): Effect.Effect<void, ConnectorError> {
  const fail = (message: string) => Effect.fail(new ConnectorError({ provider, reason: "request", message }));
  if (options.persist === false && options.resumeThreadId !== undefined) {
    return fail(
      "A thread that is not persisted cannot resume another thread; drop `persist: false` or `resumeThreadId`.",
    );
  }
  for (const name of Object.keys(options.mcpServers ?? {})) {
    if (!MCP_SERVER_NAME.test(name)) {
      return fail(`MCP server name "${name}" may contain only letters, digits, "_" and "-".`);
    }
  }
  return Effect.void;
}
