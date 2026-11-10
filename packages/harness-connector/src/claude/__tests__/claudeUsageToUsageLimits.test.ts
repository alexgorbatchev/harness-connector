import { describe, expect, it } from "bun:test";

import { claudeUsageToUsageLimits, mergeClaudeRateLimitEvent } from "../claudeUsageToUsageLimits";

const SESSION = {
  total_cost_usd: 0,
  total_api_duration_ms: 0,
  total_duration_ms: 0,
  total_lines_added: 0,
  total_lines_removed: 0,
  model_usage: {},
};

describe("claudeUsageToUsageLimits", () => {
  it("maps fixed and model-scoped windows from the get_usage response", () => {
    const limits = claudeUsageToUsageLimits(
      {
        session: SESSION,
        subscription_type: "max",
        rate_limits_available: true,
        rate_limits: {
          five_hour: { utilization: 12, resets_at: "2026-11-07T05:00:00Z" },
          seven_day: { utilization: 140, resets_at: null },
          model_scoped: [{ display_name: "Fable 5", utilization: 3, resets_at: null }],
        },
        behaviors: null,
      },
      "2026-11-07T00:00:00.000Z",
    );

    expect(limits.planLabel).toBe("Claude Max");
    expect(limits.windows).toEqual([
      {
        id: "five_hour",
        kind: "session",
        label: "Session (5h)",
        windowDurationMins: 300,
        usedPercent: 12,
        resetsAt: "2026-11-07T05:00:00.000Z",
      },
      {
        id: "seven_day",
        kind: "weekly",
        label: "Weekly",
        windowDurationMins: 10_080,
        usedPercent: 100,
        resetsAt: null,
      },
      {
        id: "seven_day_fable_5",
        kind: "weekly",
        label: "Weekly · Fable 5",
        usedPercent: 3,
        resetsAt: null,
        windowDurationMins: 10_080,
      },
    ]);
  });

  it("marks limits unavailable for accounts without subscription windows", () => {
    const limits = claudeUsageToUsageLimits(
      { session: SESSION, subscription_type: null, rate_limits_available: false, rate_limits: null, behaviors: null },
      "2026-11-07T00:00:00.000Z",
    );

    expect(limits.available).toBe(false);
    expect(limits.unavailableReason).toBe("Rate limits are only reported for Claude subscriptions.");
  });
});

describe("mergeClaudeRateLimitEvent", () => {
  it("replaces the matching window with streamed utilization, scaled from 0-1", () => {
    const previous = claudeUsageToUsageLimits(
      {
        session: SESSION,
        subscription_type: "max",
        rate_limits_available: true,
        rate_limits: { seven_day: { utilization: 10, resets_at: null } },
        behaviors: null,
      },
      "2026-11-07T00:00:00.000Z",
    );

    const merged = mergeClaudeRateLimitEvent(
      previous,
      { status: "allowed", rateLimitType: "five_hour", utilization: 0.25, resetsAt: 1_800_000_000 },
      "2026-11-07T01:00:00.000Z",
    );

    expect(merged?.windows.map((window) => [window.id, window.usedPercent])).toEqual([
      ["five_hour", 25],
      ["seven_day", 10],
    ]);
  });

  it("ignores events for windows it cannot place", () => {
    expect(
      mergeClaudeRateLimitEvent(null, { status: "allowed", rateLimitType: "overage", utilization: 0.5 }, "now"),
    ).toBeNull();
  });
});
