import { ChevronRight, Loader2 } from "lucide-react";
import { useState } from "react";

import type { ThreadItem } from "@alexgorbatchev/harness-connector";

import { WorkItem } from "./WorkItem";
import { Icon } from "./Icon";

type WorkGroupProps = {
  items: ThreadItem[];
  isActive: boolean;
};

const PREVIEW_COUNT = 3;

function countLabel(items: ThreadItem[]): string {
  const actions = items.filter((item) => item.kind !== "reasoning").length;
  if (actions === 0) return "Thought";
  return `${actions} ${actions === 1 ? "action" : "actions"}`;
}

export function WorkGroup({ items, isActive }: WorkGroupProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const isCollapsible = !isActive && items.length > PREVIEW_COUNT;
  const visible = isCollapsible && !isExpanded ? items.slice(-PREVIEW_COUNT) : items;
  return (
    <section data-testid="WorkGroup" className="rounded-xl border border-border/70 bg-card/40 px-1.5 py-1.5">
      <header className="flex items-center gap-2 px-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {isActive ? <Icon icon={Loader2} size="xs" tone="primary" isSpinning /> : null}
        <span>{isActive ? "Working" : countLabel(items)}</span>
        {isCollapsible ? (
          <button
            type="button"
            data-testid="WorkGroup--toggle"
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded((value) => !value)}
            className="ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 normal-case hover:bg-muted hover:text-foreground"
          >
            <Icon icon={ChevronRight} size="xs" isRotated={isExpanded} />
            {isExpanded ? "Show less" : `Show ${items.length - PREVIEW_COUNT} more`}
          </button>
        ) : null}
      </header>
      <ul className="flex flex-col">
        {visible.map((item) => (
          <WorkItem key={item.id} item={item} />
        ))}
      </ul>
    </section>
  );
}
