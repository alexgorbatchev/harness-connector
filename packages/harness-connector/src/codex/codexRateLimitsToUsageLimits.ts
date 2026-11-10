import type { UsageLimits, UsageWindow, UsageWindowKind } from "../types";
import type { CodexRateLimitSnapshot } from "./codexSchemas";

const SESSION_MINS = 5 * 60;
const WEEK_MINS = 7 * 24 * 60;
const MONTH_MINS = 30 * 24 * 60;

function kindForDuration(minutes: number): UsageWindowKind {
  if (minutes >= MONTH_MINS) return "monthly";
  if (minutes >= WEEK_MINS) return "weekly";
  return "session";
}

function labelForKind(kind: UsageWindowKind): string {
  if (kind === "session") return "Session (5h)";
  if (kind === "weekly") return "Weekly";
  return "Monthly";
}

function isoFromEpochSeconds(value: number | null): string | null {
  if (value === null || !Number.isFinite(value) || value <= 0) return null;
  return new Date(value * 1000).toISOString();
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

export function codexPlanLabel(planType: string | null | undefined): string | null {
  if (!planType || planType === "unknown") return null;
  return `ChatGPT ${planType.charAt(0).toUpperCase()}${planType.slice(1).replaceAll("_", " ")}`;
}

/**
 * Codex reports positional `primary`/`secondary` windows. Without an explicit duration, paid plans use
 * a 5-hour primary window and Free/Go plans a monthly one; the secondary window is weekly.
 */
export function codexRateLimitsToUsageLimits(snapshot: CodexRateLimitSnapshot, checkedAt: string): UsageLimits {
  const isMonthlyPlan = snapshot.planType === "free" || snapshot.planType === "go";
  const positions = [
    ["primary", snapshot.primary, isMonthlyPlan ? MONTH_MINS : SESSION_MINS],
    ["secondary", snapshot.secondary, WEEK_MINS],
  ] as const;
  const windows: UsageWindow[] = [];
  for (const [id, window, fallbackMinutes] of positions) {
    if (!window || !Number.isFinite(window.usedPercent)) continue;
    const windowDurationMins = window.windowDurationMins ?? fallbackMinutes;
    const kind = kindForDuration(windowDurationMins);
    windows.push({
      id,
      kind,
      label: labelForKind(kind),
      usedPercent: clampPercent(window.usedPercent),
      resetsAt: isoFromEpochSeconds(window.resetsAt),
      windowDurationMins,
    });
  }
  return {
    provider: "codex",
    checkedAt,
    available: true,
    unavailableReason: null,
    planLabel: codexPlanLabel(snapshot.planType),
    windows,
  };
}
