import type { Effect, Scope, Stream } from "effect";

import type { ConnectorError } from "./ConnectorError";
import type { AgentEvent, ApprovalDecision, ProviderKind, TurnInput, UserInputResponse } from "./types";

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
  /** Adds input to the running turn; fails with `noActiveTurn` when no turn is running. */
  readonly steer: (input: TurnInput) => Effect.Effect<void, ConnectorError>;
  readonly interrupt: Effect.Effect<void, ConnectorError>;
  readonly respondToApproval: (requestId: string, decision: ApprovalDecision) => Effect.Effect<void, ConnectorError>;
  readonly respondToInput: (requestId: string, response: UserInputResponse) => Effect.Effect<void, ConnectorError>;
}
