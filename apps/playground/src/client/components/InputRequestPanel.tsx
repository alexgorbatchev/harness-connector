import { ExternalLink, MessageCircleQuestion } from "lucide-react";
import { useState } from "react";

import type { UserInputQuestion, UserInputRequest, UserInputResponse } from "claude-codex-connector";

import { cn } from "../lib/cn";
import { Icon } from "./Icon";

type InputRequestPanelProps = {
  request: UserInputRequest;
  remaining: number;
  onRespond: (response: UserInputResponse) => void;
};

type QuestionFieldProps = {
  question: UserInputQuestion;
  selected: string[];
  other: string;
  onToggle: (value: string) => void;
  onOtherChange: (value: string) => void;
};

function linkLabel(url: string): string {
  try {
    return `Open ${new URL(url).host}`;
  } catch {
    return "Open link";
  }
}

function QuestionField({ question, selected, other, onToggle, onOtherChange }: QuestionFieldProps) {
  const inputType = question.isSecret ? "password" : question.valueType === "string" ? "text" : "number";
  return (
    <fieldset data-testid="QuestionField" className="flex flex-col gap-2">
      <legend className="mb-1 flex items-center gap-2 text-[13px]">
        <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
          {question.header}
        </span>
        <span className="text-foreground">{question.question}</span>
        {question.isRequired ? null : <span className="text-[11px] text-muted-foreground">optional</span>}
      </legend>
      {question.options.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {question.options.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected.includes(option.value)}
              title={option.description ?? undefined}
              onClick={() => onToggle(option.value)}
              className={cn(
                "flex flex-col items-start rounded-md border px-2.5 py-1 text-left text-[13px] transition-colors",
                selected.includes(option.value)
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border bg-card text-foreground/85 hover:bg-muted",
              )}
            >
              <span>{option.label}</span>
              {option.description ? (
                <span className="text-[11px] text-muted-foreground">{option.description}</span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
      {question.allowsOther ? (
        <input
          type={inputType}
          value={other}
          aria-label={question.header}
          placeholder={question.options.length > 0 ? "Other…" : "Answer"}
          onChange={(event) => onOtherChange(event.target.value)}
          className="rounded-md border border-border bg-card px-2.5 py-1.5 text-[13px] outline-none focus:border-input"
        />
      ) : null}
    </fieldset>
  );
}

export function InputRequestPanel({ request, remaining, onRespond }: InputRequestPanelProps) {
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});

  const answerFor = (question: UserInputQuestion): string[] => {
    const typed = (other[question.id] ?? "").trim();
    return [...(selected[question.id] ?? []), ...(typed ? [typed] : [])];
  };
  const isComplete = request.questions.every((question) => !question.isRequired || answerFor(question).length > 0);

  const toggle = (question: UserInputQuestion, value: string) =>
    setSelected((current) => {
      const values = current[question.id] ?? [];
      const next = values.includes(value)
        ? values.filter((candidate) => candidate !== value)
        : question.isMultiSelect
          ? [...values, value]
          : [value];
      return { ...current, [question.id]: next };
    });

  const submit = () =>
    onRespond({
      action: "submit",
      answers: Object.fromEntries(request.questions.map((question) => [question.id, answerFor(question)])),
    });

  return (
    <section
      data-testid="InputRequestPanel"
      aria-label={request.title}
      className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3 shadow-sm"
    >
      <header className="flex items-center gap-2 text-sm font-medium">
        <Icon icon={MessageCircleQuestion} size="md" tone="primary" />
        <span>{request.title}</span>
        {remaining > 1 ? <span className="ml-auto text-xs text-muted-foreground">+{remaining - 1} more</span> : null}
      </header>
      {request.message ? <p className="text-[13px] text-foreground/90">{request.message}</p> : null}
      {request.url ? (
        <a
          href={request.url}
          target="_blank"
          rel="noreferrer"
          className="flex w-fit items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-[13px] hover:bg-muted"
        >
          <Icon icon={ExternalLink} size="sm" />
          {linkLabel(request.url)}
        </a>
      ) : null}
      {request.questions.map((question) => (
        <QuestionField
          key={question.id}
          question={question}
          selected={selected[question.id] ?? []}
          other={other[question.id] ?? ""}
          onToggle={(value) => toggle(question, value)}
          onOtherChange={(value) => setOther((current) => ({ ...current, [question.id]: value }))}
        />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!isComplete}
          onClick={submit}
          className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
        >
          {request.url && request.questions.length === 0 ? "Done" : "Submit"}
        </button>
        <button
          type="button"
          onClick={() => onRespond({ action: "decline", answers: {} })}
          className="rounded-md border border-border bg-card px-3 py-1.5 text-sm hover:bg-muted"
        >
          Decline
        </button>
        <button
          type="button"
          onClick={() => onRespond({ action: "cancel", answers: {} })}
          className="ml-auto rounded-md px-3 py-1.5 text-sm text-danger hover:bg-danger/10"
        >
          Cancel
        </button>
      </div>
    </section>
  );
}
