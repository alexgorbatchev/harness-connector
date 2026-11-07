const RELATIVE = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const CURRENCY = new Intl.NumberFormat("en", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

export function formatRelativeTime(timestampMs: number, nowMs: number): string {
  const seconds = Math.round((timestampMs - nowMs) / 1000);
  const absolute = Math.abs(seconds);
  if (absolute < 60) return "just now";
  if (absolute < 3600) return RELATIVE.format(Math.round(seconds / 60), "minute");
  if (absolute < 86_400) return RELATIVE.format(Math.round(seconds / 3600), "hour");
  return RELATIVE.format(Math.round(seconds / 86_400), "day");
}

export function formatTokens(value: number): string {
  return COMPACT.format(value);
}

export function formatCost(value: number): string {
  return value > 0 && value < 0.01 ? "<$0.01" : CURRENCY.format(value);
}

export function formatDuration(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

export function formatResetTime(iso: string | null, nowMs: number): string {
  if (!iso) return "";
  const remaining = Date.parse(iso) - nowMs;
  if (remaining <= 0) return "resets now";
  const hours = Math.floor(remaining / 3_600_000);
  if (hours >= 48) return `resets in ${Math.round(hours / 24)}d`;
  if (hours >= 1) return `resets in ${hours}h ${Math.floor((remaining % 3_600_000) / 60_000)}m`;
  return `resets in ${Math.max(1, Math.round(remaining / 60_000))}m`;
}

export function shortenPath(path: string, homeDirectory: string | null): string {
  if (homeDirectory && path.startsWith(homeDirectory)) return `~${path.slice(homeDirectory.length)}`;
  return path;
}
