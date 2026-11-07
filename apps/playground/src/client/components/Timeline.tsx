import { AlertTriangle, Copy } from "lucide-react";

import type { ThreadView } from "../../shared/types";
import { formatCost, formatDuration } from "../lib/formatUtils";
import { groupTimeline } from "../lib/groupTimeline";
import { Markdown } from "./Markdown";
import { WorkGroup } from "./WorkGroup";
import { Icon } from "./Icon";

type TimelineProps = {
  view: ThreadView;
  now: number;
};

export function Timeline({ view, now }: TimelineProps) {
  const blocks = groupTimeline(view.entries, view.turns);
  const activeTurn = Object.values(view.turns).find((turn) => turn.status === "running");
  const lastBlock = blocks.at(-1);
  return (
    <ol data-testid="Timeline" className="flex flex-col gap-5">
      {blocks.map((block) => {
        switch (block.kind) {
          case "user":
            return (
              <li key={block.key} data-testid="Timeline--user" className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-md bg-muted px-4 py-2.5 text-[14.5px] leading-relaxed whitespace-pre-wrap">
                  {block.item.text}
                </div>
              </li>
            );
          case "assistant":
            return (
              <li key={block.key} data-testid="Timeline--assistant" className="group flex flex-col gap-1">
                <Markdown markdown={block.item.text} />
                {block.item.status === "inProgress" ? (
                  <span className="inline-block h-4 w-1.5 animate-pulse rounded-sm bg-foreground/60" />
                ) : (
                  <button
                    type="button"
                    aria-label="Copy message"
                    onClick={() => void navigator.clipboard.writeText(block.item.text)}
                    className="invisible w-fit rounded p-1 text-muted-foreground group-hover:visible hover:bg-muted hover:text-foreground"
                  >
                    <Icon icon={Copy} size="sm" />
                  </button>
                )}
              </li>
            );
          case "work":
            return (
              <li key={block.key} data-testid="Timeline--work">
                <WorkGroup items={block.items} isActive={activeTurn?.turnId === block.turnId && block === lastBlock} />
              </li>
            );
          case "turnEnd":
            return (
              <li key={block.key} data-testid="Timeline--turn-end" className="-mt-3 flex flex-col gap-2">
                {block.turn.status === "failed" || block.turn.status === "interrupted" ? (
                  <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-[13px] text-danger">
                    <Icon icon={AlertTriangle} size="sm" />
                    <span className="break-words whitespace-pre-wrap">
                      {block.turn.status === "interrupted" ? "Interrupted" : (block.turn.error ?? "Turn failed")}
                    </span>
                  </div>
                ) : null}
                <span className="text-[11px] text-muted-foreground">
                  {block.turn.completedAt ? formatDuration(block.turn.completedAt - block.turn.startedAt) : ""}
                  {block.turn.costUsd ? ` · ${formatCost(block.turn.costUsd)}` : ""}
                </span>
              </li>
            );
          default:
            return null;
        }
      })}
      {activeTurn && (lastBlock?.kind !== "work" || lastBlock.turnId !== activeTurn.turnId) ? (
        <li data-testid="Timeline--working" className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <span className="flex gap-1">
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
          </span>
          Working for {formatDuration(now - activeTurn.startedAt)}
        </li>
      ) : null}
      {view.errors.map((error, index) => (
        <li
          key={`error:${index}`}
          data-testid="Timeline--error"
          className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-[13px] text-danger"
        >
          <Icon icon={AlertTriangle} size="sm" />
          <span className="break-words whitespace-pre-wrap">{error}</span>
        </li>
      ))}
    </ol>
  );
}
