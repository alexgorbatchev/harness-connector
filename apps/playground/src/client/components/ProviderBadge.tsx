import type { ProviderKind } from "@alexgorbatchev/harness-connector";

import { cn } from "../lib/cn";

type ProviderBadgeProps = {
  provider: ProviderKind;
  size?: "sm" | "md";
};

const LABELS: Record<ProviderKind, string> = { claude: "Claude", codex: "Codex" };

export function ProviderBadge({ provider, size = "sm" }: ProviderBadgeProps) {
  return (
    <span
      data-testid="ProviderBadge"
      aria-label={LABELS[provider]}
      title={LABELS[provider]}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md font-semibold",
        size === "sm" ? "size-4 text-[9px]" : "size-6 text-[11px]",
        provider === "claude" ? "bg-claude/20 text-claude" : "bg-codex/15 text-codex",
      )}
    >
      {provider === "claude" ? "C" : "X"}
    </span>
  );
}
