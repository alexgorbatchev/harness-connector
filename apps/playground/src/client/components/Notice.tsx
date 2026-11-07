import { X } from "lucide-react";
import { Icon } from "./Icon";

type NoticeProps = {
  message: string;
  onDismiss: () => void;
};

export function Notice({ message, onDismiss }: NoticeProps) {
  return (
    <div
      data-testid="Notice"
      role="alert"
      className="fixed right-4 bottom-4 z-50 flex max-w-md items-start gap-3 rounded-lg border border-danger/40 bg-card px-4 py-3 text-sm shadow-xl"
    >
      <span data-testid="Notice--message" className="min-w-0 flex-1 break-words text-foreground">
        {message}
      </span>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Icon icon={X} size="md" />
      </button>
    </div>
  );
}
