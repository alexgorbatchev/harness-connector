import type { UsageLimits } from "@alexgorbatchev/harness-connector";

import { formatResetTime } from "../lib/formatUtils";
import { cn } from "../lib/cn";
import { ProviderBadge } from "./ProviderBadge";

type LimitBarsProps = {
  limits: UsageLimits[];
  now: number;
  density: "compact" | "comfortable";
};

function barTone(percent: number): string {
  if (percent >= 90) return "bg-danger";
  if (percent >= 70) return "bg-warning";
  return "bg-primary";
}

export function LimitBars({ limits, now, density }: LimitBarsProps) {
  const isCompact = density === "compact";
  return (
    <div data-testid="LimitBars" className={cn("flex flex-col", isCompact ? "gap-2.5" : "gap-5")}>
      {limits.map((entry) => (
        <section key={entry.provider} data-testid="LimitBars--provider" className="flex flex-col gap-1.5">
          <header className="flex items-center gap-2 text-xs">
            <ProviderBadge provider={entry.provider} />
            <span className="font-medium text-foreground capitalize">{entry.provider}</span>
            {entry.planLabel ? <span className="truncate text-muted-foreground">{entry.planLabel}</span> : null}
          </header>
          {entry.windows.length === 0 ? (
            <p className="text-xs text-muted-foreground">{entry.unavailableReason ?? "No usage windows reported."}</p>
          ) : null}
          {entry.windows.map((window) => (
            <div key={window.id} data-testid="LimitBars--window" className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className="truncate text-muted-foreground">{window.label}</span>
                <span className="shrink-0 font-mono text-foreground tabular-nums">
                  {Math.round(window.usedPercent)}%
                </span>
              </div>
              <div
                role="meter"
                aria-label={`${entry.provider} ${window.label}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(window.usedPercent)}
                className={cn("overflow-hidden rounded-full bg-subtle", isCompact ? "h-1" : "h-1.5")}
              >
                <div
                  className={cn("h-full rounded-full transition-[width]", barTone(window.usedPercent))}
                  style={{ width: `${window.usedPercent}%` }}
                />
              </div>
              {!isCompact && window.resetsAt ? (
                <span className="text-[11px] text-muted-foreground">{formatResetTime(window.resetsAt, now)}</span>
              ) : null}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
