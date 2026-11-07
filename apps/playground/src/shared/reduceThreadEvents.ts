import type { ItemDeltaField, ThreadItem } from "claude-codex-connector";

import type { StoredEvent, ThreadView } from "./types";

export const EMPTY_THREAD_VIEW: ThreadView = {
  entries: [],
  turns: {},
  approvals: [],
  tokens: null,
  limits: null,
  model: null,
  isRunning: false,
  errors: [],
  isClosed: false,
  lastSeq: 0,
};

function upsertItem(view: ThreadView, turnId: string, item: ThreadItem): ThreadView {
  const index = view.entries.findIndex((entry) => entry.item.id === item.id);
  if (index === -1) return { ...view, entries: [...view.entries, { turnId, item }] };
  const entries = [...view.entries];
  entries[index] = { turnId, item };
  return { ...view, entries };
}

function appendDelta(item: ThreadItem, field: ItemDeltaField, delta: string): ThreadItem {
  if (field === "output" && item.kind === "command") return { ...item, output: item.output + delta };
  if (field === "text" && (item.kind === "assistantMessage" || item.kind === "reasoning")) {
    return { ...item, text: item.text + delta };
  }
  return item;
}

/** Folds one stored connector event into the thread view; events at or below `lastSeq` are ignored. */
export function reduceThreadEvent(view: ThreadView, stored: StoredEvent): ThreadView {
  if (stored.seq <= view.lastSeq) return view;
  const next = { ...view, lastSeq: stored.seq };
  const event = stored.event;
  switch (event.type) {
    case "thread.started":
      return { ...next, model: event.model, isClosed: false };
    case "turn.started":
      return {
        ...next,
        isRunning: true,
        isClosed: false,
        errors: [],
        turns: {
          ...next.turns,
          [event.turnId]: {
            turnId: event.turnId,
            status: "running",
            error: null,
            costUsd: null,
            startedAt: stored.at,
            completedAt: null,
          },
        },
      };
    case "item.started":
    case "item.updated":
    case "item.completed":
      return upsertItem(next, event.turnId, event.item);
    case "item.delta": {
      const entry = next.entries.find((candidate) => candidate.item.id === event.itemId);
      if (!entry) return next;
      return upsertItem(next, entry.turnId, appendDelta(entry.item, event.field, event.delta));
    }
    case "approval.requested":
      return { ...next, approvals: [...next.approvals, event.request] };
    case "approval.resolved":
      return { ...next, approvals: next.approvals.filter((request) => request.requestId !== event.requestId) };
    case "tokens.updated":
      return { ...next, tokens: event.usage };
    case "limits.updated":
      return { ...next, limits: event.limits };
    case "turn.completed": {
      const previous = next.turns[event.turnId];
      return {
        ...next,
        isRunning: false,
        approvals: next.approvals.filter((request) => request.turnId !== event.turnId),
        entries: next.entries.map((entry) =>
          entry.turnId === event.turnId && "status" in entry.item && entry.item.status === "inProgress"
            ? { ...entry, item: { ...entry.item, status: event.status === "completed" ? "completed" : "failed" } }
            : entry,
        ),
        turns: {
          ...next.turns,
          [event.turnId]: {
            turnId: event.turnId,
            status: event.status,
            error: event.error,
            costUsd: event.costUsd,
            startedAt: previous?.startedAt ?? stored.at,
            completedAt: stored.at,
          },
        },
      };
    }
    case "error":
      return event.willRetry ? next : { ...next, errors: [...next.errors, event.message] };
    case "thread.closed":
      return {
        ...next,
        isRunning: false,
        isClosed: true,
        approvals: [],
        errors: event.reason ? [...next.errors, event.reason] : next.errors,
      };
    default:
      return next;
  }
}

export function reduceThreadEvents(events: readonly StoredEvent[]): ThreadView {
  return events.reduce(reduceThreadEvent, EMPTY_THREAD_VIEW);
}
