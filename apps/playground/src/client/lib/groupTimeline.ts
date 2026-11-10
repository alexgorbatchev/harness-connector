import type { ThreadItem } from "@alexgorbatchev/harness-connector";

import type { TimelineEntry, TurnSummary } from "../../shared/types";

type PendingWork = {
  turnId: string;
  items: ThreadItem[];
};

export type TimelineBlock =
  | { kind: "user"; key: string; item: Extract<ThreadItem, { kind: "userMessage" }> }
  | { kind: "assistant"; key: string; item: Extract<ThreadItem, { kind: "assistantMessage" }> }
  | { kind: "work"; key: string; turnId: string; items: ThreadItem[] }
  | { kind: "turnEnd"; key: string; turn: TurnSummary };

/**
 * Shapes a flat item list into chat blocks: user and assistant messages stand alone, and everything
 * the agent did between them (reasoning, commands, edits, tools) collapses into one work group.
 */
export function groupTimeline(entries: readonly TimelineEntry[], turns: Record<string, TurnSummary>): TimelineBlock[] {
  const blocks: TimelineBlock[] = [];
  let work: PendingWork | null = null;
  let currentTurn: string | null = null;
  const flushWork = () => {
    if (work && work.items.length > 0) {
      blocks.push({ kind: "work", key: `work:${work.items[0]?.id ?? blocks.length}`, ...work });
    }
    work = null;
  };
  const endTurn = (turnId: string | null) => {
    const turn = turnId ? turns[turnId] : undefined;
    if (turn && turn.status !== "running") blocks.push({ kind: "turnEnd", key: `end:${turn.turnId}`, turn });
  };
  for (const entry of entries) {
    if (entry.turnId !== currentTurn) {
      flushWork();
      endTurn(currentTurn);
      currentTurn = entry.turnId;
    }
    const item = entry.item;
    if (item.kind === "userMessage") {
      flushWork();
      blocks.push({ kind: "user", key: item.id, item });
    } else if (item.kind === "assistantMessage") {
      if (item.text.trim().length === 0) continue;
      flushWork();
      blocks.push({ kind: "assistant", key: item.id, item });
    } else if (item.kind === "reasoning" && item.text.trim().length === 0 && item.status !== "inProgress") {
      continue;
    } else {
      work ??= { turnId: entry.turnId, items: [] };
      work.items.push(item);
    }
  }
  flushWork();
  endTurn(currentTurn);
  return blocks;
}
