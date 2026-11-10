import type { Effect, Scope } from "effect";

import type { ConnectorError } from "./ConnectorError";
import type { IAgentThread } from "./IAgentThread";
import type { ProviderKind, ProviderStatus, ThreadOptions, UsageLimits } from "./types";

export interface IAgentConnector {
  readonly provider: ProviderKind;
  readonly getStatus: Effect.Effect<ProviderStatus>;
  readonly getUsageLimits: Effect.Effect<UsageLimits, ConnectorError>;
  /** The thread's processes and pending approvals are released when the scope closes. */
  readonly startThread: (options: ThreadOptions) => Effect.Effect<IAgentThread, ConnectorError, Scope.Scope>;
}
