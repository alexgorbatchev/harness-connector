import { FilePen, ShieldAlert, Terminal, Wrench } from "lucide-react";

import type { ApprovalDecision, ApprovalRequest } from "@alexgorbatchev/harness-connector";
import { Icon } from "./Icon";

type ApprovalPanelProps = {
  request: ApprovalRequest;
  remaining: number;
  onDecision: (decision: ApprovalDecision) => void;
};

function KindIcon({ kind }: Pick<ApprovalRequest, "kind">) {
  if (kind === "command") return <Icon icon={Terminal} size="md" />;
  if (kind === "fileChange") return <Icon icon={FilePen} size="md" />;
  return <Icon icon={Wrench} size="md" />;
}

export function ApprovalPanel({ request, remaining, onDecision }: ApprovalPanelProps) {
  return (
    <section
      data-testid="ApprovalPanel"
      aria-label="Approval required"
      className="rounded-xl border border-warning/40 bg-warning/5 p-3 shadow-sm"
    >
      <header className="mb-2 flex items-center gap-2 text-sm font-medium">
        <Icon icon={ShieldAlert} size="md" tone="warning" />
        <span>Approval required</span>
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <KindIcon kind={request.kind} />
          {request.title}
        </span>
        {remaining > 1 ? <span className="ml-auto text-xs text-muted-foreground">+{remaining - 1} more</span> : null}
      </header>
      {request.detail ? (
        <pre
          data-testid="ApprovalPanel--detail"
          className="mb-2 max-h-48 overflow-auto rounded-lg border border-border bg-card px-3 py-2 font-mono text-[12px] whitespace-pre-wrap"
        >
          {request.detail}
        </pre>
      ) : null}
      {request.reason ? <p className="mb-2 text-[13px] text-muted-foreground">{request.reason}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onDecision("accept")}
          className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Approve
        </button>
        <button
          type="button"
          onClick={() => onDecision("acceptForSession")}
          className="rounded-md border border-border bg-card px-3 py-1.5 text-sm hover:bg-muted"
        >
          Always allow this session
        </button>
        <button
          type="button"
          onClick={() => onDecision("decline")}
          className="rounded-md border border-border bg-card px-3 py-1.5 text-sm hover:bg-muted"
        >
          Decline
        </button>
        <button
          type="button"
          onClick={() => onDecision("cancel")}
          className="ml-auto rounded-md px-3 py-1.5 text-sm text-danger hover:bg-danger/10"
        >
          Stop turn
        </button>
      </div>
    </section>
  );
}
