import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Effect } from "effect";

import { makeClaudeConnector } from "../makeClaudeConnector";
import { createFakeClaudeQuery, initializeResponse, type FakeClaudeProbe } from "./helpers";

const MODELS: NonNullable<FakeClaudeProbe["models"]> = [
  {
    value: "fable",
    displayName: "Fable",
    description: "Most capable",
    supportedEffortLevels: ["low", "high", "max"],
  },
  { value: "haiku", displayName: "Haiku", description: "Fast" },
];

describe("makeClaudeConnector probes", () => {
  let directory: string;
  let executablePath: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "hc-fake-claude-"));
    executablePath = join(directory, "claude");
    await Bun.write(executablePath, "#!/bin/sh\necho '2.1.0 (Claude Code)'\n");
    await chmod(executablePath, 0o755);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const connectorWith = (probe: FakeClaudeProbe) =>
    makeClaudeConnector({ executablePath, query: createFakeClaudeQuery(async () => {}, probe) });

  it("reports the version, signed-in account, and models of an authenticated CLI", async () => {
    const connector = connectorWith({
      initialize: initializeResponse({ email: "dev@example.com", subscriptionType: "max" }),
      models: MODELS,
    });

    const status = await Effect.runPromise(connector.getStatus);

    expect(status).toEqual({
      provider: "claude",
      installed: true,
      version: "2.1.0",
      executablePath,
      auth: { status: "authenticated", email: "dev@example.com", planLabel: "max", method: "subscription" },
      models: [
        {
          id: "fable",
          label: "Fable",
          description: "Most capable",
          isDefault: true,
          reasoningEfforts: ["low", "high", "max"],
        },
        { id: "haiku", label: "Haiku", description: "Fast", isDefault: false, reasoningEfforts: [] },
      ],
      message: null,
    });
  });

  it("reports a CLI with no account as unauthenticated", async () => {
    const connector = connectorWith({ initialize: initializeResponse({}), models: [] });

    const status = await Effect.runPromise(connector.getStatus);

    expect(status.auth).toEqual({ status: "unauthenticated", email: null, planLabel: null, method: null });
    expect(status.message).toBe("Claude Code is not signed in. Run `claude auth login`.");
  });

  it("keeps the install details and reports the probe failure when the session cannot initialize", async () => {
    const status = await Effect.runPromise(connectorWith({}).getStatus);

    expect(status).toMatchObject({ installed: true, version: "2.1.0", auth: { status: "unknown" } });
    expect(status.message).toBe("Claude Code probe failed.");
  });

  it("reads usage limits through an idle probe session", async () => {
    const connector = connectorWith({
      initialize: initializeResponse({ email: "dev@example.com" }),
      usage: {
        session: {
          total_cost_usd: 0,
          total_api_duration_ms: 0,
          total_duration_ms: 0,
          total_lines_added: 0,
          total_lines_removed: 0,
          model_usage: {},
        },
        subscription_type: "max",
        rate_limits_available: true,
        rate_limits: { five_hour: { utilization: 12, resets_at: null } },
        behaviors: null,
      },
    });

    const limits = await Effect.runPromise(connector.getUsageLimits);

    expect(limits).toMatchObject({
      provider: "claude",
      available: true,
      planLabel: "Claude Max",
      windows: [{ id: "five_hour", usedPercent: 12 }],
    });
  });
});
