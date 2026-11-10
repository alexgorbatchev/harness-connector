import { describe, expect, it } from "bun:test";

import { codexRateLimitsToUsageLimits } from "../codexRateLimitsToUsageLimits";

describe("codexRateLimitsToUsageLimits", () => {
  it("labels windows by their reported duration and converts reset times", () => {
    const limits = codexRateLimitsToUsageLimits(
      {
        planType: "pro",
        primary: { usedPercent: 42.5, windowDurationMins: 300, resetsAt: 1_800_000_000 },
        secondary: { usedPercent: 120, windowDurationMins: null, resetsAt: null },
      },
      "2026-11-07T00:00:00.000Z",
    );

    expect(limits).toEqual({
      provider: "codex",
      checkedAt: "2026-11-07T00:00:00.000Z",
      available: true,
      unavailableReason: null,
      planLabel: "ChatGPT Pro",
      windows: [
        {
          id: "primary",
          kind: "session",
          label: "Session (5h)",
          usedPercent: 42.5,
          resetsAt: "2027-01-15T08:00:00.000Z",
          windowDurationMins: 300,
        },
        {
          id: "secondary",
          kind: "weekly",
          label: "Weekly",
          usedPercent: 100,
          resetsAt: null,
          windowDurationMins: 10_080,
        },
      ],
    });
  });

  it("treats the primary window of Free plans as monthly when no duration is reported", () => {
    const limits = codexRateLimitsToUsageLimits(
      { planType: "free", primary: { usedPercent: 10, windowDurationMins: null, resetsAt: null }, secondary: null },
      "2026-11-07T00:00:00.000Z",
    );

    expect(limits.windows.map((window) => [window.kind, window.windowDurationMins])).toEqual([["monthly", 43_200]]);
  });
});
