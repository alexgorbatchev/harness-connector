import { cn } from "../lib/cn";

type DiffViewProps = {
  diff: string;
};

function lineTone(line: string): string {
  if (line.startsWith("+++") || line.startsWith("---")) return "text-muted-foreground";
  if (line.startsWith("@@")) return "text-primary";
  if (line.startsWith("+")) return "bg-success/10 text-success";
  if (line.startsWith("-")) return "bg-danger/10 text-danger";
  return "text-foreground/80";
}

export function DiffView({ diff }: DiffViewProps) {
  if (diff.trim().length === 0) {
    return (
      <p data-testid="DiffView" className="px-3 py-2 text-xs text-muted-foreground">
        No diff available.
      </p>
    );
  }
  return (
    <pre data-testid="DiffView" className="max-h-96 overflow-auto py-1 font-mono text-[12px] leading-[1.55]">
      {diff.split("\n").map((line, index) => (
        <div key={index} className={cn("px-3 whitespace-pre", lineTone(line))}>
          {line || " "}
        </div>
      ))}
    </pre>
  );
}
