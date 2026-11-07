import type { Effect, Scope, Stream } from "effect";

import type { ConnectorError } from "./ConnectorError";
import type { AgentEvent, ApprovalDecision, ProviderKind, TurnInput } from "./types";

export interface IAgentThread {
  readonly provider: ProviderKind;
  /** Provider-native thread id (Claude session id, Codex thread id); pass it back as `resumeThreadId`. */
  readonly threadId: string;
  /** Model reported by the provider; Claude reports it after the first turn starts. */
  readonly model: string | null;
  /**
   * Subscribes to live events. The subscription is registered when this effect completes, so
   * subscribe before `sendMessage`; earlier events are not replayed. It ends with the scope.
   */
  readonly subscribe: Effect.Effect<Stream.Stream<AgentEvent>, never, Scope.Scope>;
  readonly sendMessage: (input: TurnInput) => Effect.Effect<string, ConnectorError>;
  readonly interrupt: Effect.Effect<void, ConnectorError>;
  readonly respondToApproval: (requestId: string, decision: ApprovalDecision) => Effect.Effect<void, ConnectorError>;
}
