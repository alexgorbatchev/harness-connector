import type {
  ApprovalResponseRequest,
  InputResponseRequest,
  CreateThreadRequest,
  ErrorResponse,
  LimitsResponse,
  ProvidersResponse,
  SendMessageRequest,
  ThreadDetail,
  ThreadSummary,
  UpdateThreadRequest,
  UsageHistoryResponse,
} from "../../shared/types";

type ThreadListResponse = { threads: ThreadSummary[] };
type ThreadResponse = { thread: ThreadSummary };

function hasError(value: unknown): value is ErrorResponse {
  return typeof value === "object" && value !== null && "error" in value && typeof value.error === "string";
}

async function send(path: string, init: RequestInit): Promise<Response> {
  const response = await fetch(path, {
    ...init,
    headers: init.body ? { "content-type": "application/json", ...init.headers } : init.headers,
  });
  if (response.ok) return response;
  const body: unknown = await response.json().catch(() => null);
  throw new Error(hasError(body) ? body.error : `${response.status} ${response.statusText}`);
}

/** The playground server and client share these response types, so the JSON body is trusted as `A`. */
async function request<A>(path: string, init: RequestInit = {}): Promise<A> {
  const body: A = await (await send(path, init)).json();
  return body;
}

async function command(path: string, init: RequestInit): Promise<void> {
  await send(path, init);
}

function post<A>(path: string, body: unknown): Promise<A> {
  return request<A>(path, { method: "POST", body: JSON.stringify(body) });
}

function postCommand(path: string, body: unknown): Promise<void> {
  return command(path, { method: "POST", body: JSON.stringify(body) });
}

export const playgroundApi = {
  providers: (isForced: boolean) => request<ProvidersResponse>(`/api/providers${isForced ? "?refresh" : ""}`),
  limits: (isForced: boolean) => request<LimitsResponse>(`/api/limits${isForced ? "?refresh" : ""}`),
  usage: (days: number) => request<UsageHistoryResponse>(`/api/usage?days=${days}`),
  threads: () => request<ThreadListResponse>("/api/threads"),
  thread: (id: string) => request<ThreadDetail>(`/api/threads/${id}`),
  createThread: (body: CreateThreadRequest) => post<ThreadResponse>("/api/threads", body),
  updateThread: (id: string, body: UpdateThreadRequest) =>
    request<ThreadResponse>(`/api/threads/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteThread: (id: string) => command(`/api/threads/${id}`, { method: "DELETE" }),
  sendMessage: (id: string, body: SendMessageRequest) => postCommand(`/api/threads/${id}/messages`, body),
  interrupt: (id: string) => postCommand(`/api/threads/${id}/interrupt`, {}),
  respondToApproval: (id: string, body: ApprovalResponseRequest) => postCommand(`/api/threads/${id}/approvals`, body),
  respondToInput: (id: string, body: InputResponseRequest) => postCommand(`/api/threads/${id}/inputs`, body),
};
