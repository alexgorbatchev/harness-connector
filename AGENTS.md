---
created_on: 2026-11-07 12:45
last_modified: 2026-11-07 12:45
status: current
---

# harness-connector

Bun workspace for `@alexgorbatchev/harness-connector`, an Effect-based library that drives the Claude Code and Codex CLIs through their native protocols, plus a React playground that exercises it.

## Commands

- Install: `bun install` (development needs Bun 1.5.0 or newer for `bun lint`, `bun fmt` and `bun check`)
- Full validation: `just check` (format check, lint, typecheck, unused code, tests)
- Fix formatting and lint autofixes: `just fix`
- Tests: `just test`, or `just connector test` / `just playground test`
- Coverage: `bun test --coverage` inside `packages/harness-connector` or `apps/playground`
- Playground behind devhost: `devhost start` with `DEVHOST_DEV_EXT` set to the machine's host suffix (serves `https://t3chat${DEVHOST_DEV_EXT}`)
- Playground without devhost: `just playground run` (port from `PORT`, default 4317)
- Regenerate the Codex protocol types: `just connector codex-protocol`
- Publish for apps: after pushing `main`, `just connector package-commit` pushes the packed package to the `package` branch and prints the SHA apps pin as `github:alexgorbatchev/harness-connector#<sha>`. Never rewrite or delete that branch.

## Layout

- `packages/harness-connector/`: the published package. Entry point `src/index.ts`; shared types in `src/types.ts`.
  - `src/claude/`: Claude Agent SDK session, tool-use mapping, usage limits.
  - `src/codex/`: `codex app-server` JSON-RPC client, item mapping, usage limits. `src/codex/protocol/` is generated output; never edit it by hand.
  - `src/usage/`: transcript parsers for token history.
- `apps/playground/`: private test app. `src/server/` is the `Bun.serve` backend (SQLite store in `apps/playground/.state/`), `src/client/` the React UI, `src/shared/` the API types and event reducer both sides use.
- `bunfig.toml` at the root configures Tailwind and the React Compiler for `Bun.serve` HTML routes; the playground server must run from the repository root to pick it up.

## Conventions

- TypeScript policy comes from `@alexgorbatchev/typescript-ai-policy` through `oxlint.config.ts` and `oxfmt.config.ts`; satisfy its rules instead of disabling them.
- Decode CLI protocol payloads with `effect/Schema`, reading only the fields the connector uses; type outgoing Codex requests with the generated protocol.
- Every connector event shape lives in `AgentEvent` (`src/types.ts`); the playground reducer (`apps/playground/src/shared/reduceThreadEvents.ts`) must handle each variant.
- Child CLI environments go through `childEnvironment`, which strips parent Claude Code session markers.
- `readUsageHistory` is CPU-bound; servers call it through a worker (`apps/playground/src/server/readUsageInWorker.ts`).

## Testing

- For code changes that alter executable behavior, add or update meaningful behavioral tests. Require at least 90% line coverage and 90% function coverage across the non-test source of each affected first-party package; include unexecuted source files and exclude `scripts/` directories. Measure with `bun test --coverage` in each package. Reproduce a blocking baseline failure on the untouched base and handle the smallest necessary prerequisite repair. Do not weaken coverage gates or make token test edits to satisfy this rule.
- Codex connector tests run against a scripted fake `codex app-server` (`src/codex/__tests__/helpers.ts`); extend that script rather than calling the real CLI.
- Before running a test, lint, typecheck, coverage, build, or other check, compare the changed files with the inputs that check reads, including source, tests, fixtures, configuration, lockfiles, toolchain files, and any documentation it compiles, embeds, or validates. Skip the check when none of its inputs changed, and report it as skipped with that reason. Run it when any input changed or its inputs cannot be determined. Never bypass hooks, CI, or other required gates to skip a check.

## Gotchas

- Bun's HTML dev server rejects foreign `Host` headers; the devhost service needs `proxyLocalOrigin = true`.
- Launching devhost from inside an agent session leaks that session's `T3*`/`CLAUDE*` variables into the playground; start it from a clean shell.
- Claude usage limits depend on the SDK's `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`; re-verify after SDK upgrades.
