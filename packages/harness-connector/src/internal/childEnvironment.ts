/**
 * Variables a parent Claude Code session sets for its own children. A CLI spawned by this library is
 * a new top-level session, so inheriting them would make it attach to the parent's session, messaging
 * socket, and hooks.
 */
const PARENT_SESSION_VARIABLES = [
  "CLAUDECODE",
  "CLAUDE_PID",
  "CLAUDE_EFFORT",
  "CLAUDE_AGENT_SDK_VERSION",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
];

/** Builds a child CLI environment from the host environment plus caller overrides. */
export function childEnvironment(
  base: Record<string, string | undefined>,
  overrides: Record<string, string | undefined> | undefined,
): Record<string, string | undefined> {
  const environment = { ...base };
  for (const name of PARENT_SESSION_VARIABLES) delete environment[name];
  return { ...environment, ...overrides };
}
