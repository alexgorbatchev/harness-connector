import type { SDKControlGetUsageResponse, SDKRateLimitInfo } from "@anthropic-ai/claude-agent-sdk";

import type { UsageLimits, UsageWindow } from "../types";

const SESSION_MINS = 5 * 60;
const WEEK_MINS = 7 * 24 * 60;

type ClaudeRateLimits = SDKControlGetUsageResponse["rate_limits"];
type ClaudeWindow = { utilization: number | null; resets_at: string | null } | null | undefined;

const FIXED_WINDOWS = [
  { id: "five_hour", kind: "session", label: "Session (5h)", windowDurationMins: SESSION_MINS },
  { id: "seven_day", kind: "weekly", label: "Weekly", windowDurationMins: WEEK_MINS },
  { id: "seven_day_opus", kind: "weekly", label: "Weekly · Opus", windowDurationMins: WEEK_MINS },
  { id: "seven_day_sonnet", kind: "weekly", label: "Weekly · Sonnet", windowDurationMins: WEEK_MINS },
] as const;

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

function isoOrNull(value: string | null | undefined): string | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function fixedWindow(rateLimits: ClaudeRateLimits, id: (typeof FIXED_WINDOWS)[number]["id"]): ClaudeWindow {
  return rateLimits?.[id];
}

function windowOrder(id: string): number {
  const index = FIXED_WINDOWS.findIndex((entry) => entry.id === id);
  return index === -1 ? FIXED_WINDOWS.length : index;
}

function planLabel(subscriptionType: string | null | undefined): string | null {
  if (!subscriptionType) return null;
  return `Claude ${subscriptionType.charAt(0).toUpperCase()}${subscriptionType.slice(1)}`;
}

/** Maps the `get_usage` control response (utilization already 0-100) to usage windows. */
export function claudeUsageToUsageLimits(response: SDKControlGetUsageResponse, checkedAt: string): UsageLimits {
  const rateLimits = response.rate_limits;
  if (!response.rate_limits_available || !rateLimits) {
    return {
      provider: "claude",
      checkedAt,
      available: false,
      unavailableReason: response.rate_limits_available
        ? "Claude did not return rate limits."
        : "Rate limits are only reported for Claude subscriptions.",
      planLabel: planLabel(response.subscription_type),
      windows: [],
    };
  }
  const windows: UsageWindow[] = [];
  for (const definition of FIXED_WINDOWS) {
    const window = fixedWindow(rateLimits, definition.id);
    if (!window || typeof window.utilization !== "number") continue;
    windows.push({
      ...definition,
      usedPercent: clampPercent(window.utilization),
      resetsAt: isoOrNull(window.resets_at),
    });
  }
  for (const scoped of rateLimits.model_scoped ?? []) {
    if (typeof scoped.utilization !== "number") continue;
    windows.push({
      id: `seven_day_${scoped.display_name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
      kind: "weekly",
      label: `Weekly · ${scoped.display_name}`,
      usedPercent: clampPercent(scoped.utilization),
      resetsAt: isoOrNull(scoped.resets_at),
      windowDurationMins: WEEK_MINS,
    });
  }
  return {
    provider: "claude",
    checkedAt,
    available: true,
    unavailableReason: null,
    planLabel: planLabel(response.subscription_type),
    windows,
  };
}

/**
 * Merges a streamed `rate_limit_event` (utilization 0-1) into the last known limits so mid-turn
 * updates move the same rows the probe produced.
 */
export function mergeClaudeRateLimitEvent(
  previous: UsageLimits | null,
  info: SDKRateLimitInfo,
  checkedAt: string,
): UsageLimits | null {
  const definition = FIXED_WINDOWS.find((window) => window.id === info.rateLimitType);
  if (!definition || typeof info.utilization !== "number") return null;
  const window: UsageWindow = {
    ...definition,
    usedPercent: clampPercent(info.utilization * 100),
    resetsAt: info.resetsAt ? new Date(info.resetsAt * 1000).toISOString() : null,
  };
  const base: UsageLimits = previous ?? {
    provider: "claude",
    checkedAt,
    available: true,
    unavailableReason: null,
    planLabel: null,
    windows: [],
  };
  const others = base.windows.filter((existing) => existing.id !== window.id);
  const windows = [...others, window].sort((left, right) => windowOrder(left.id) - windowOrder(right.id));
  return { ...base, checkedAt, available: true, unavailableReason: null, windows };
}
