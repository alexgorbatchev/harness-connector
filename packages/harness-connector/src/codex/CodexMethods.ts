import type { ClientRequest } from "./protocol/ClientRequest";

export type CodexRequestMethod = ClientRequest["method"];

/** Parameters the generated protocol declares for a client request method. */
export type CodexRequestParams<M extends CodexRequestMethod> = Extract<ClientRequest, { method: M }>["params"];

/** JSON-RPC request id as Codex sends it (`RequestId` in the generated protocol). */
export type CodexRequestId = string | number;

export type CodexServerRequest = {
  id: CodexRequestId;
  method: string;
  params: unknown;
};

export type CodexNotification = {
  method: string;
  params: unknown;
};
