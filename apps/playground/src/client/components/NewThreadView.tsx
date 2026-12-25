import { AlertTriangle, Folder, RefreshCw } from "lucide-react";
import { useState } from "react";

import type { PermissionMode, ProviderKind, ProviderStatus, ReasoningEffort } from "@alexgorbatchev/harness-connector";

import { usePlaygroundStore } from "../hooks/usePlaygroundStore";
import { cn } from "../lib/cn";
import { Composer } from "./Composer";
import { ProviderBadge } from "./ProviderBadge";
import { Icon } from "./Icon";

type NewThreadViewProps = {
  providers: ProviderStatus[];
  defaultCwd: string;
  isLoading: boolean;
  onCreated: (threadId: string) => void;
};

const PROVIDERS: ProviderKind[] = ["claude", "codex"];

export function NewThreadView({ providers, defaultCwd, isLoading, onCreated }: NewThreadViewProps) {
  const store = usePlaygroundStore();
  const [provider, setProvider] = useState<ProviderKind>("claude");
  const [model, setModel] = useState<string | null>(null);
  const [effort, setEffort] = useState<ReasoningEffort | null>(null);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>("ask");
  const [cwd, setCwd] = useState<string | null>(null);
  const status = providers.find((candidate) => candidate.provider === provider);
  const isReady = status?.installed === true && status.auth.status !== "unauthenticated";
  const effectiveCwd = cwd ?? defaultCwd;

  const selectProvider = (next: ProviderKind) => {
    setProvider(next);
    setModel(null);
    setEffort(null);
  };

  return (
    <section data-testid="NewThreadView" className="flex h-full min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6">
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <h1 className="text-center text-2xl font-semibold tracking-tight">What should we work on?</h1>
          <div role="radiogroup" aria-label="Provider" className="flex justify-center gap-2">
            {PROVIDERS.map((candidate) => {
              const candidateStatus = providers.find((entry) => entry.provider === candidate);
              return (
                <button
                  key={candidate}
                  type="button"
                  role="radio"
                  aria-checked={provider === candidate}
                  data-testid="NewThreadView--provider"
                  onClick={() => selectProvider(candidate)}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors",
                    provider === candidate ? "border-primary bg-accent" : "border-border bg-card hover:bg-muted",
                  )}
                >
                  <ProviderBadge provider={candidate} size="md" />
                  <span className="flex flex-col items-start leading-tight">
                    <span className="font-medium capitalize">{candidate}</span>
                    <span
                      className={cn(
                        "text-[11px]",
                        provider === candidate ? "text-foreground/75" : "text-muted-foreground",
                      )}
                    >
                      {candidateStatus
                        ? [
                            candidateStatus.version ? `v${candidateStatus.version}` : null,
                            candidateStatus.auth.planLabel ?? candidateStatus.auth.email,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "not available"
                        : "checking…"}
                    </span>
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              aria-label="Refresh provider status"
              onClick={() => void store.refreshProviders(true)}
              className="rounded-lg px-2 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Icon icon={RefreshCw} size="md" isSpinning={isLoading} />
            </button>
          </div>
          {status?.message ? (
            <p className="flex items-center justify-center gap-2 text-sm text-warning">
              <Icon icon={AlertTriangle} size="md" />
              {status.message}
            </p>
          ) : null}
          <Composer
            models={status?.models ?? []}
            model={model}
            effort={effort}
            permissionMode={permissionMode}
            isRunning={false}
            isDisabled={!isReady}
            contextTokens={null}
            contextWindow={null}
            placeholder={`Ask ${provider === "claude" ? "Claude" : "Codex"} anything. Enter to send, Shift+Enter for a newline.`}
            onModelChange={setModel}
            onEffortChange={setEffort}
            onPermissionModeChange={setPermissionMode}
            onSend={async (text) => {
              const id = await store.createThread({ provider, model, effort, permissionMode, cwd: effectiveCwd, text });
              if (id) onCreated(id);
            }}
            onStop={() => undefined}
          />
          <label className="mx-auto flex w-full max-w-xl items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground focus-within:border-input">
            <Icon icon={Folder} size="sm" />
            <span className="shrink-0">Working directory</span>
            <input
              data-testid="NewThreadView--cwd"
              value={effectiveCwd}
              onChange={(event) => setCwd(event.target.value)}
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent font-mono text-foreground outline-none"
            />
          </label>
        </div>
      </div>
    </section>
  );
}
