import { ArrowUp, Square } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";

import type { ModelOption, PermissionMode, ReasoningEffort } from "@alexgorbatchev/harness-connector";

import { cn } from "../lib/cn";
import { formatTokens } from "../lib/formatUtils";
import { Icon } from "./Icon";

type ComposerProps = {
  models: ModelOption[];
  model: string | null;
  effort: ReasoningEffort | null;
  permissionMode: PermissionMode;
  isRunning: boolean;
  isDisabled: boolean;
  contextTokens: number | null;
  contextWindow: number | null;
  placeholder: string;
  startEnhancer?: ReactNode;
  onModelChange: (model: string | null) => void;
  onEffortChange: (effort: ReasoningEffort | null) => void;
  onPermissionModeChange: (mode: PermissionMode) => void;
  onSend: (text: string) => Promise<void> | void;
  onStop: () => void;
};

const PERMISSION_LABELS: Record<PermissionMode, string> = {
  ask: "Ask before acting",
  acceptEdits: "Auto-accept edits",
  fullAccess: "Full access",
};

const EFFORTS: ReasoningEffort[] = ["low", "medium", "high", "xhigh", "max"];

function isPermissionMode(value: string): value is PermissionMode {
  return value === "ask" || value === "acceptEdits" || value === "fullAccess";
}

function isEffort(value: string): value is ReasoningEffort {
  return EFFORTS.some((effort) => effort === value);
}

const CHIP =
  "h-7 max-w-48 truncate rounded-md border-0 bg-transparent px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus:ring-1 focus:ring-primary focus:outline-none";

export function Composer({
  models,
  model,
  effort,
  permissionMode,
  isRunning,
  isDisabled,
  contextTokens,
  contextWindow,
  placeholder,
  startEnhancer,
  onModelChange,
  onEffortChange,
  onPermissionModeChange,
  onSend,
  onStop,
}: ComposerProps) {
  const [text, setText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const selectedModel = models.find((option) => option.id === model) ?? models.find((option) => option.isDefault);
  const efforts = selectedModel?.reasoningEfforts ?? [];
  const canSend = text.trim().length > 0 && !isDisabled && !isSending;
  const contextPercent =
    contextTokens !== null && contextWindow ? Math.min(100, Math.round((contextTokens / contextWindow) * 100)) : null;

  const submit = async () => {
    if (!canSend) return;
    const message = text.trim();
    setIsSending(true);
    try {
      await onSend(message);
      setText("");
    } finally {
      setIsSending(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <form
      data-testid="Composer"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="rounded-2xl border border-border bg-card shadow-lg shadow-black/10 focus-within:border-input"
    >
      <label htmlFor="composer-input" className="sr-only">
        Message
      </label>
      <textarea
        id="composer-input"
        data-testid="Composer--input"
        value={text}
        rows={1}
        autoFocus
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        className="field-sizing-content max-h-72 min-h-14 w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[14.5px] leading-relaxed outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center gap-1 px-2 pb-2">
        {startEnhancer}
        <select
          aria-label="Model"
          data-testid="Composer--model"
          value={model ?? ""}
          onChange={(event) => onModelChange(event.target.value || null)}
          className={CHIP}
        >
          <option value="">Default model</option>
          {models.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
          {model && !models.some((option) => option.id === model) ? <option value={model}>{model}</option> : null}
        </select>
        {efforts.length > 0 ? (
          <select
            aria-label="Reasoning effort"
            data-testid="Composer--effort"
            value={effort ?? ""}
            onChange={(event) => onEffortChange(isEffort(event.target.value) ? event.target.value : null)}
            className={CHIP}
          >
            <option value="">Default effort</option>
            {efforts.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        ) : null}
        <select
          aria-label="Permissions"
          data-testid="Composer--permissions"
          value={permissionMode}
          onChange={(event) => {
            if (isPermissionMode(event.target.value)) onPermissionModeChange(event.target.value);
          }}
          className={cn(CHIP, permissionMode === "fullAccess" ? "text-warning" : "")}
        >
          {Object.entries(PERMISSION_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span className="ml-auto" />
        {contextPercent !== null && contextTokens !== null ? (
          <span
            data-testid="Composer--context"
            title={`${formatTokens(contextTokens)} of ${formatTokens(contextWindow ?? 0)} context tokens`}
            className="mr-1 font-mono text-[11px] text-muted-foreground tabular-nums"
          >
            {contextPercent}% context
          </span>
        ) : null}
        {isRunning ? (
          <button
            type="button"
            aria-label="Stop"
            data-testid="Composer--stop"
            onClick={onStop}
            className="flex size-8 items-center justify-center rounded-full bg-foreground text-background hover:bg-foreground/85"
          >
            <Icon icon={Square} size="xs" isFilled />
          </button>
        ) : null}
        {isRunning && !canSend ? null : (
          <button
            type="submit"
            aria-label={isRunning ? "Steer the running turn" : "Send"}
            title={isRunning ? "Add this to the running turn" : undefined}
            data-testid="Composer--send"
            disabled={!canSend}
            className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity hover:bg-primary/90 disabled:opacity-30"
          >
            <Icon icon={ArrowUp} size="md" />
          </button>
        )}
      </div>
    </form>
  );
}
