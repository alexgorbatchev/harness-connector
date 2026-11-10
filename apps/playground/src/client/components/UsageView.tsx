import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import type { UsageDay, UsageLimits } from "@alexgorbatchev/harness-connector";

import { usePlaygroundStore } from "../hooks/usePlaygroundStore";
import { cn } from "../lib/cn";
import { formatCost, formatTokens } from "../lib/formatUtils";
import { playgroundApi } from "../lib/playgroundApi";
import { LimitBars } from "./LimitBars";
import { ProviderBadge } from "./ProviderBadge";
import { Icon } from "./Icon";

type UsageViewProps = {
  limits: UsageLimits[];
  limitErrors: string[];
  now: number;
};

const RANGES = [1, 7, 30];

type UsageHistory = {
  days: number;
  rows: UsageDay[];
};

export function UsageView({ limits, limitErrors, now }: UsageViewProps) {
  const store = usePlaygroundStore();
  const [days, setDays] = useState(7);
  const [history, setHistory] = useState<UsageHistory | null>(null);
  const rows = history?.days === days ? history.rows : null;
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    void playgroundApi
      .usage(days)
      .then((response) => {
        if (isCurrent) setHistory({ days, rows: response.days });
      })
      .catch(() => {
        if (isCurrent) setHistory({ days, rows: [] });
      });
    return () => {
      isCurrent = false;
    };
  }, [days]);

  const refresh = async () => {
    setIsRefreshing(true);
    await store.refreshLimits(true);
    setIsRefreshing(false);
  };

  return (
    <section data-testid="UsageView" className="h-full min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 py-8">
        <header className="flex items-center gap-3">
          <h1 className="text-xl font-semibold tracking-tight">Usage</h1>
          <button
            type="button"
            onClick={() => void refresh()}
            className="ml-auto flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs hover:bg-muted"
          >
            <Icon icon={RefreshCw} size="sm" isSpinning={isRefreshing} />
            Refresh limits
          </button>
        </header>
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="mb-4 text-sm font-medium">Rate limits</h2>
          <LimitBars limits={limits} now={now} density="comfortable" />
          {limitErrors.map((error) => (
            <p key={error} className="mt-3 text-xs text-danger">
              {error}
            </p>
          ))}
        </section>
        <section className="rounded-xl border border-border bg-card p-5">
          <header className="mb-4 flex items-center gap-2">
            <h2 className="text-sm font-medium">Token history</h2>
            <span className="text-xs text-muted-foreground">from local transcripts</span>
            <span className="ml-auto flex gap-1">
              {RANGES.map((range) => (
                <button
                  key={range}
                  type="button"
                  aria-pressed={days === range}
                  onClick={() => setDays(range)}
                  className={cn(
                    "rounded px-2 py-0.5 text-xs",
                    days === range ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {range === 1 ? "Today" : `${range}d`}
                </button>
              ))}
            </span>
          </header>
          {rows === null ? <p className="text-sm text-muted-foreground">Scanning transcripts…</p> : null}
          {rows !== null && rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No usage recorded.</p>
          ) : null}
          {rows !== null && rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table data-testid="UsageView--history" className="w-full text-left text-[13px] tabular-nums">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 pr-3 font-medium">Model</th>
                    <th className="py-2 pr-3 text-right font-medium">Requests</th>
                    <th className="py-2 pr-3 text-right font-medium">Input</th>
                    <th className="py-2 pr-3 text-right font-medium">Cached</th>
                    <th className="py-2 pr-3 text-right font-medium">Output</th>
                    <th className="py-2 text-right font-medium">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={`${row.date}|${row.provider}|${row.model}`} className="border-b border-border/50">
                      <td className="py-1.5 pr-3 text-muted-foreground">{row.date}</td>
                      <td className="py-1.5 pr-3">
                        <span className="flex items-center gap-2">
                          <ProviderBadge provider={row.provider} />
                          <span className="font-mono text-[12px]">{row.model}</span>
                        </span>
                      </td>
                      <td className="py-1.5 pr-3 text-right">{row.requests.toLocaleString()}</td>
                      <td className="py-1.5 pr-3 text-right">
                        {formatTokens(row.inputTokens + row.cacheWriteInputTokens)}
                      </td>
                      <td className="py-1.5 pr-3 text-right">{formatTokens(row.cachedInputTokens)}</td>
                      <td className="py-1.5 pr-3 text-right">{formatTokens(row.outputTokens)}</td>
                      <td className="py-1.5 text-right text-muted-foreground">
                        {row.costUsd === null ? "—" : formatCost(row.costUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      </div>
    </section>
  );
}
