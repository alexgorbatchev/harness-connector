`@alexgorbatchev/harness-connector` drives the Claude Code and Codex CLIs from TypeScript through their native machine protocols, for apps that want a chat-grade agent experience (streaming, tool calls, approvals, live usage limits) on the user's existing subscriptions without calling model APIs or handling credentials.

# What It Does

- **One event model for both agents**: Claude and Codex threads emit the same `AgentEvent` stream: turns, streamed text and reasoning, commands, file diffs, tool calls, plans, token usage, and rate limits.
- **Interactive approvals**: Command, file-change, tool, and Codex permission-grant prompts surface as `approval.requested` events and are answered with `respondToApproval`.
- **Questions and forms**: Claude's `AskUserQuestion`, Codex's `request_user_input`, and MCP elicitations from either agent surface as `input.requested` events with one question model, answered with `respondToInput`.
- **Steering**: `steer` adds a message to the running turn instead of queueing a new one.
- **Existing logins**: Uses whatever `claude auth login` and `codex login` already set up, including subscription plans; the library never sees a token.
- **Live usage limits**: Reads session and weekly limit windows on demand and streams updates during turns.
- **Token history**: Aggregates daily token usage per model from the CLIs' local transcripts.
- **Resumable threads**: Every thread has a provider-native id that resumes the same conversation later.

# How It Works

1. You create a connector with `makeClaudeConnector()` or `makeCodexConnector()`.
2. `getStatus` reports whether the CLI is installed, its version, the signed-in account, and the models it offers.
3. `startThread` launches a session in a working directory with a permission mode, inside an Effect `Scope`.
4. You `subscribe` to the thread's events, then `sendMessage`; events stream as the agent works.
5. When the agent needs permission or asks a question, you answer it; `steer` redirects the running turn and `interrupt` stops it.
6. Closing the scope ends the session and its CLI process.

# How it Really Works

- **Claude** runs through `@anthropic-ai/claude-agent-sdk`, which spawns the `claude` binary found on `PATH` and loads the same user, project, and local settings as the interactive CLI (hooks, permission rules, `CLAUDE.md`, MCP servers).
- **Codex** runs as `codex app-server`, one process per thread, speaking newline-delimited JSON-RPC over stdio. Request parameters are typed from the protocol that `codex app-server generate-ts` emits; responses and notifications are decoded field by field, so fields a newer CLI adds are ignored rather than breaking decoding.
- Child processes inherit the host environment except the session markers a parent Claude Code session sets (`CLAUDECODE`, `CLAUDE_CODE_SESSION_ID`, its messaging socket, and similar), so a host app launched from inside Claude Code does not attach its agents to that session. Pass `env` to point at another account, for example `CLAUDE_CONFIG_DIR` or `CODEX_HOME`.
- Permission modes map to each CLI's own controls: `ask` uses Claude's `default` mode and Codex's `untrusted` approval policy with a workspace-write sandbox; `acceptEdits` uses `acceptEdits` and `on-request`; `fullAccess` uses `bypassPermissions` and `never` with no sandbox.
- `getStatus` and Claude's `getUsageLimits` start a short-lived session that sends no prompt, so probing costs no tokens. Claude limits come from the SDK's `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET` call and may break when the SDK changes it.
- Steering a Claude turn sends the message with `priority: "now"`: Claude Code cuts off the reply or tool call in flight and continues the same turn with the new input, so an interrupted command may be re-run. Codex steers through `turn/steer` without cancelling running commands.
- Claude Code starts turns by itself, for example when a background task finishes; those arrive as a `turn.started` the caller did not request.
- MCP elicitation forms map each field to a question: enums become options, booleans become Yes/No, and submitted answers are converted back to numbers, booleans, or arrays. URL-mode elicitations carry the URL to open in `request.url`: submitting means the user consented and the app opened the page, the agent receives `accept` immediately, and `input.completed` follows only when the MCP server reports completion (Claude forwards it; Codex forwards it through its MCP event stream when the server sends one).
- Codex dynamic tool calls (`item/tool/call`) are answered with a JSON-RPC "method not supported" error, because the library registers no client-side tools.
- `turn.completed` reports `sessionCostUsd`, Claude's running total for the session (a resumed session continues from its saved total); subtract consecutive values for per-turn cost. Token totals come from Claude's per-model usage, which includes subagents.
- Events are not replayed: subscribe before `sendMessage`. Pending approvals and questions are cancelled when the thread's scope closes.
- `readUsageHistory` opens only `~/.claude/projects/**/*.jsonl` and `~/.codex/sessions/**/rollout-*.jsonl` files modified inside the requested window. Parsing is synchronous CPU work; run it off the request thread for multi-gigabyte histories.

# Prerequisites

- [Bun](https://bun.sh) 1.4 or newer. The package ships TypeScript source and uses Bun APIs for processes and files.
- [Claude Code](https://code.claude.com) signed in with `claude auth login`, and/or [Codex CLI](https://developers.openai.com/codex/cli) signed in with `codex login`.
- [`effect`](https://effect.website) 4.1.

# Installation

```bash
bun add @alexgorbatchev/harness-connector effect
```

# Quick Start

```typescript
import { makeClaudeConnector } from "@alexgorbatchev/harness-connector";
import { Effect, Fiber, Stream } from "effect";

const claude = makeClaudeConnector();

const program = Effect.gen(function* () {
  const thread = yield* claude.startThread({ cwd: process.cwd(), permissionMode: "ask", model: "haiku" });
  const events = yield* thread.subscribe;
  const printer = yield* events.pipe(
    Stream.takeUntil((event) => event.type === "turn.completed"),
    Stream.runForEach((event) =>
      Effect.gen(function* () {
        if (event.type === "item.delta") process.stdout.write(event.delta);
        if (event.type === "approval.requested") yield* thread.respondToApproval(event.request.requestId, "accept");
      }),
    ),
    Effect.forkChild,
  );
  yield* thread.sendMessage({ text: "List the files in this directory." });
  yield* Fiber.join(printer);
}).pipe(Effect.scoped);

await Effect.runPromise(program);
```

Checking accounts and limits:

```typescript
import { makeCodexConnector } from "@alexgorbatchev/harness-connector";
import { Effect } from "effect";

const codex = makeCodexConnector();
const status = await Effect.runPromise(codex.getStatus);
const limits = await Effect.runPromise(codex.getUsageLimits);
console.log(
  status.auth.planLabel,
  limits.windows.map((window) => `${window.label} ${window.usedPercent}%`),
);
```

# API

| Export                           | Signature                                                                          | Description                                                                                                                                                        |
| :------------------------------- | :--------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `makeClaudeConnector`            | `(options?: ClaudeConnectorOptions) => IAgentConnector`                            | Connector for the `claude` CLI                                                                                                                                     |
| `makeCodexConnector`             | `(options?: CodexConnectorOptions) => IAgentConnector`                             | Connector for `codex app-server`                                                                                                                                   |
| `IAgentConnector.getStatus`      | `Effect<ProviderStatus>`                                                           | Installation, version, account, and models; never fails                                                                                                            |
| `IAgentConnector.getUsageLimits` | `Effect<UsageLimits, ConnectorError>`                                              | Current rate-limit windows                                                                                                                                         |
| `IAgentConnector.startThread`    | `(options: ThreadOptions) => Effect<IAgentThread, ConnectorError, Scope>`          | Starts or resumes a thread bound to the scope                                                                                                                      |
| `IAgentThread.subscribe`         | `Effect<Stream<AgentEvent>, never, Scope>`                                         | Registers a live event subscription                                                                                                                                |
| `IAgentThread.sendMessage`       | `(input: TurnInput) => Effect<string, ConnectorError>`                             | Starts a turn; returns its turn id                                                                                                                                 |
| `IAgentThread.respondToApproval` | `(requestId: string, decision: ApprovalDecision) => Effect<void, ConnectorError>`  | Answers a pending approval                                                                                                                                         |
| `IAgentThread.respondToInput`    | `(requestId: string, response: UserInputResponse) => Effect<void, ConnectorError>` | Answers a question or form with `submit`, `decline`, or `cancel`                                                                                                   |
| `IAgentThread.steer`             | `(input: TurnInput) => Effect<void, ConnectorError>`                               | Adds input to the running turn                                                                                                                                     |
| `IAgentThread.interrupt`         | `Effect<void, ConnectorError>`                                                     | Stops the running turn                                                                                                                                             |
| `readUsageHistory`               | `(options: UsageHistoryOptions) => Effect<UsageDay[]>`                             | Daily token totals per provider and model                                                                                                                          |
| `ConnectorError`                 | tagged error                                                                       | `reason` is one of `notInstalled`, `spawnFailed`, `processExited`, `protocol`, `request`, `unknownApproval`, `unknownInputRequest`, `noActiveTurn`, `threadClosed` |

# Configuration

| Option                         | Type                                  | Default                       | Description                                                         |
| :----------------------------- | :------------------------------------ | :---------------------------- | :------------------------------------------------------------------ |
| `executablePath`               | `string`                              | `claude` / `codex` on `PATH`  | CLI binary to run                                                   |
| `env`                          | `Record<string, string \| undefined>` | none                          | Extra environment for the CLI process                               |
| `appendSystemPrompt`           | `string`                              | none                          | Claude only: text appended to the Claude Code system prompt         |
| `query`                        | `ClaudeQuery`                         | Agent SDK `query`             | Claude only: starts the session; inject a scripted session in tests |
| `clientName` / `clientVersion` | `string`                              | `harness_connector` / `0.1.0` | Codex only: client identity sent in `initialize`                    |

`ThreadOptions` takes `cwd`, `permissionMode` (`ask`, `acceptEdits`, `fullAccess`), and optional `model`, `effort`, and `resumeThreadId`.

# Development

Install workspace dependencies with `bun install`, then install Chromium for the playground's browser tests with
`bun run --cwd apps/playground playwright install chromium`. Run `just check` for the complete validation suite or
`just playground storybook` to open the playground component stories locally.

# License

MIT License (c) 2026 Alex Gorbatchev
