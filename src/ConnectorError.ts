import { Data } from "effect";

import type { ProviderKind } from "./types";

export type ConnectorErrorReason =
  | "notInstalled"
  | "spawnFailed"
  | "processExited"
  | "protocol"
  | "request"
  | "unknownApproval"
  | "unknownInputRequest"
  | "noActiveTurn"
  | "threadClosed";

export type ConnectorErrorFields = {
  readonly provider: ProviderKind;
  readonly reason: ConnectorErrorReason;
  readonly message: string;
  readonly cause?: unknown;
};

export class ConnectorError extends Data.TaggedError("ConnectorError")<ConnectorErrorFields> {}
