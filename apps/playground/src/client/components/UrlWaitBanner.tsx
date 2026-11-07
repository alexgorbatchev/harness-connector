import { Loader2, X } from "lucide-react";

import type { UrlWait } from "../../shared/types";
import { describeConsentUrl } from "../lib/describeConsentUrl";
import { Icon } from "./Icon";

type UrlWaitBannerProps = {
  wait: UrlWait;
  onDismiss: () => void;
};

export function UrlWaitBanner({ wait, onDismiss }: UrlWaitBannerProps) {
  const host = describeConsentUrl(wait.url)?.host ?? wait.url;
  return (
    <div
      data-testid="UrlWaitBanner"
      role="status"
      className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-[13px] text-muted-foreground"
    >
      <Icon icon={Loader2} size="sm" tone="primary" isSpinning />
      <span className="min-w-0 flex-1 truncate">
        {wait.title}: waiting for you to finish on <strong className="font-medium text-foreground">{host}</strong>
      </span>
      <button
        type="button"
        aria-label="Dismiss"
        title="Hide this if the page finished but the server never confirmed"
        onClick={onDismiss}
        className="rounded p-0.5 hover:bg-muted hover:text-foreground"
      >
        <Icon icon={X} size="sm" />
      </button>
    </div>
  );
}
