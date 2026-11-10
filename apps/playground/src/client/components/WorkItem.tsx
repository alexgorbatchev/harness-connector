import { Brain, Check, ChevronRight, FilePen, Globe, ListTodo, Loader2, Terminal, Wrench, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import type { ItemStatus, ThreadItem } from "@alexgorbatchev/harness-connector";

import { cn } from "../lib/cn";
import { DiffView } from "./DiffView";
import { Icon } from "./Icon";

type WorkItemProps = {
  item: ThreadItem;
};

type StatusIconProps = {
  status: ItemStatus;
};

type ItemSummary = {
  icon: ReactNode;
  label: string;
  detail: string;
};

function StatusIcon({ status }: StatusIconProps) {
  if (status === "inProgress") return <Icon icon={Loader2} size="sm" tone="primary" isSpinning label="Running" />;
  if (status === "completed") return <Icon icon={Check} size="sm" tone="success" label="Done" />;
  return <Icon icon={X} size="sm" tone="danger" label={status === "declined" ? "Declined" : "Failed"} />;
}

function itemStatus(item: ThreadItem): ItemStatus | null {
  return "status" in item ? item.status : null;
}

function summary(item: ThreadItem): ItemSummary {
  switch (item.kind) {
    case "command":
      return { icon: <Icon icon={Terminal} size="sm" />, label: "Ran", detail: item.command };
    case "fileChange":
      return {
        icon: <Icon icon={FilePen} size="sm" />,
        label: item.changes.length === 1 ? "Edited" : `Edited ${item.changes.length} files`,
        detail: item.changes.map((change) => change.path).join(", "),
      };
    case "toolCall":
      return { icon: <Icon icon={Wrench} size="sm" />, label: "Called", detail: item.name };
    case "webSearch":
      return { icon: <Icon icon={Globe} size="sm" />, label: "Searched", detail: item.query };
    case "plan":
      return {
        icon: <Icon icon={ListTodo} size="sm" />,
        label: "Plan",
        detail: `${item.steps.filter((step) => step.status === "completed").length}/${item.steps.length} done`,
      };
    case "reasoning":
      return { icon: <Icon icon={Brain} size="sm" />, label: "Thinking", detail: item.text.split("\n")[0] ?? "" };
    default:
      return { icon: <Icon icon={Wrench} size="sm" />, label: item.kind, detail: "" };
  }
}

function hasDetails(item: ThreadItem): boolean {
  switch (item.kind) {
    case "command":
      return item.output.length > 0;
    case "fileChange":
      return item.changes.length > 0;
    case "toolCall":
      return true;
    case "reasoning":
      return item.text.length > 0;
    default:
      return false;
  }
}

function Details({ item }: WorkItemProps) {
  switch (item.kind) {
    case "command":
      return (
        <pre className="max-h-80 overflow-auto px-3 py-2 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-foreground/85">
          {item.output}
          {item.exitCode !== null && item.exitCode !== 0 ? `\n[exit ${item.exitCode}]` : ""}
        </pre>
      );
    case "fileChange":
      return (
        <div className="divide-y divide-border">
          {item.changes.map((change) => (
            <div key={change.path}>
              <div className="flex items-center gap-2 bg-muted/60 px-3 py-1.5 font-mono text-[11.5px]">
                <span className="text-muted-foreground uppercase">{change.kind}</span>
                <span className="truncate">{change.path}</span>
              </div>
              <DiffView diff={change.diff} />
            </div>
          ))}
        </div>
      );
    case "toolCall":
      return (
        <div className="flex flex-col gap-2 px-3 py-2 font-mono text-[12px]">
          <pre className="overflow-auto whitespace-pre-wrap text-muted-foreground">
            {JSON.stringify(item.input, null, 2)}
          </pre>
          {item.output ? <pre className="max-h-72 overflow-auto whitespace-pre-wrap">{item.output}</pre> : null}
        </div>
      );
    case "reasoning":
      return (
        <p className="px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{item.text}</p>
      );
    default:
      return null;
  }
}

export function WorkItem({ item }: WorkItemProps) {
  const [isOpen, setIsOpen] = useState(false);
  const { icon, label, detail } = summary(item);
  const status = itemStatus(item);
  const isExpandable = hasDetails(item);
  return (
    <li data-testid="WorkItem" className="flex flex-col">
      <button
        type="button"
        disabled={!isExpandable}
        aria-expanded={isExpandable ? isOpen : undefined}
        onClick={() => setIsOpen((value) => !value)}
        className={cn(
          "flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] text-muted-foreground",
          isExpandable ? "hover:bg-muted hover:text-foreground" : "cursor-default",
        )}
      >
        <span className={isExpandable ? "" : "invisible"}>
          <Icon icon={ChevronRight} size="xs" isRotated={isOpen} />
        </span>
        <span className="shrink-0">{icon}</span>
        <span className="shrink-0 text-foreground/90">{label}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{detail}</span>
        {status ? <StatusIcon status={status} /> : null}
      </button>
      {item.kind === "plan" ? (
        <ol data-testid="WorkItem--plan" className="ml-9 flex flex-col gap-1 py-1 text-[13px]">
          {item.steps.map((step, index) => (
            <li key={index} className="flex items-start gap-2">
              <span
                className={cn(
                  "mt-1 size-2 shrink-0 rounded-full border",
                  step.status === "completed"
                    ? "border-success bg-success"
                    : step.status === "inProgress"
                      ? "border-primary bg-primary/40"
                      : "border-muted-foreground",
                )}
              />
              <span
                className={step.status === "completed" ? "text-muted-foreground line-through" : "text-foreground/90"}
              >
                {step.step}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      {isOpen && isExpandable ? (
        <div
          data-testid="WorkItem--details"
          className="mt-1 mb-2 ml-7 overflow-hidden rounded-lg border border-border bg-card"
        >
          <Details item={item} />
        </div>
      ) : null}
    </li>
  );
}
