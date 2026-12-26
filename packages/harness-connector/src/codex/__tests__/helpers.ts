import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Effect, Stream } from "effect";

import type { IAgentThread } from "../../IAgentThread";
import type { AgentEvent, ApprovalDecision } from "../../types";

/**
 * A scripted stand-in for `codex app-server`: answers the handshake, starts threads, and plays one turn
 * that streams a message, asks to run a command, and completes once the approval arrives. Every message it
 * receives is appended to `requests.jsonl` beside the script.
 */
const FAKE_APP_SERVER = `#!/usr/bin/env bun
import { appendFileSync } from 'node:fs';
const requestLog = import.meta.dir + '/requests.jsonl';
if (process.argv.includes('--version')) {
  console.log('codex-cli 0.180.0');
  process.exit(0);
}
const send = (message) => process.stdout.write(JSON.stringify(message) + '\\n');
const threadId = 'thread-1';
const turnId = 'turn-1';
let buffer = '';
for await (const chunk of Bun.stdin.stream()) {
  buffer += new TextDecoder().decode(chunk);
  let newline = buffer.indexOf('\\n');
  while (newline !== -1) {
    const message = JSON.parse(buffer.slice(0, newline));
    buffer = buffer.slice(newline + 1);
    newline = buffer.indexOf('\\n');
    appendFileSync(requestLog, JSON.stringify(message) + '\\n');
    if (message.method === 'initialize') send({ id: message.id, result: { userAgent: 'fake' } });
    if (message.method === 'thread/start') send({ id: message.id, result: { thread: { id: threadId }, model: 'fake-model' } });
    if (message.method === 'account/read') send({ id: message.id, result: { account: { type: 'chatgpt', email: 'dev@example.com', planType: 'pro' }, requiresOpenaiAuth: true } });
    if (message.method === 'model/list') send({ id: message.id, result: { data: [{ id: 'm1', model: 'gpt-test', displayName: 'GPT Test', description: 'Default', hidden: false, isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'minimal' }] }, { id: 'm2', model: 'gpt-hidden', displayName: 'Hidden', description: '', hidden: true, isDefault: false, supportedReasoningEfforts: [] }], nextCursor: null } });
    if (message.method === 'account/rateLimits/read') send({ id: message.id, result: { rateLimits: { planType: 'pro', primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: null }, secondary: null } } });
    if (message.method === 'thread/resume') send({ id: message.id, result: { thread: { id: message.params.threadId }, model: 'fake-model' } });
    if (message.method === 'turn/start' && message.params.input[0].text === 'extras') {
      const tokens = { totalTokens: 30, inputTokens: 20, cachedInputTokens: 5, outputTokens: 10, reasoningOutputTokens: 2 };
      send({ id: message.id, result: { turn: { id: 'turn-x' } } });
      send({ method: 'turn/started', params: { threadId, turn: { id: 'turn-x', status: 'inProgress' } } });
      send({ method: 'turn/plan/updated', params: { threadId, turnId: 'turn-x', explanation: 'Plan', plan: [{ step: 'look', status: 'inProgress' }, { step: 'fix', status: 'pending' }] } });
      send({ method: 'turn/plan/updated', params: { threadId, turnId: 'turn-x', explanation: 'Plan', plan: [{ step: 'look', status: 'completed' }, { step: 'fix', status: 'inProgress' }] } });
      send({ method: 'thread/tokenUsage/updated', params: { threadId, turnId: 'turn-x', tokenUsage: { total: tokens, last: tokens, modelContextWindow: 1000 } } });
      send({ method: 'account/rateLimits/updated', params: { rateLimits: { planType: 'plus', primary: { usedPercent: 10, windowDurationMins: 300, resetsAt: null }, secondary: null } } });
      send({ method: 'error', params: { threadId, turnId: 'turn-x', willRetry: true, error: { message: 'stream reset' } } });
      send({ id: 905, method: 'item/fileChange/requestApproval', params: { threadId, turnId: 'turn-x', itemId: 'patch-1', reason: null, grantRoot: '/repo' } });
      continue;
    }
    if (message.id === 905) {
      send({ method: 'item/completed', params: { threadId, turnId: 'turn-x', item: { type: 'agentMessage', id: 'echo-905', text: JSON.stringify(message.result) } } });
      send({ id: 906, method: 'item/permissions/requestApproval', params: { threadId, turnId: 'turn-x', itemId: 'perm-1', cwd: '/repo', reason: 'network', permissions: { network: true } } });
      continue;
    }
    if (message.id === 906) {
      send({ method: 'item/completed', params: { threadId, turnId: 'turn-x', item: { type: 'agentMessage', id: 'echo-906', text: JSON.stringify(message.result) } } });
      send({ method: 'turn/completed', params: { threadId, turn: { id: 'turn-x', status: 'failed', error: { message: 'gave up' } } } });
      continue;
    }
    if (message.method === 'turn/start' && message.params.input[0].text === 'mcp') {
      const call = { type: 'mcpToolCall', id: 'mcp-1', server: 'omi', tool: 'add', arguments: { a: 2, b: 3 }, status: 'inProgress', result: null, error: null };
      send({ id: message.id, result: { turn: { id: 'turn-m' } } });
      send({ method: 'turn/started', params: { threadId, turn: { id: 'turn-m', status: 'inProgress' } } });
      send({ method: 'item/started', params: { threadId, turnId: 'turn-m', item: call } });
      send({ method: 'item/completed', params: { threadId, turnId: 'turn-m', item: { ...call, status: 'completed', result: { content: [{ type: 'text', text: 'sum is 5' }], structuredContent: { sum: 5 }, _meta: null } } } });
      send({ method: 'turn/completed', params: { threadId, turn: { id: 'turn-m', status: 'completed', error: null } } });
      continue;
    }
    if (message.method === 'turn/start' && message.params.input[0].text === 'questions') {
      send({ id: message.id, result: { turn: { id: 'turn-q' } } });
      send({ method: 'turn/started', params: { threadId, turn: { id: 'turn-q', status: 'inProgress' } } });
      send({ id: 902, method: 'item/tool/requestUserInput', params: { threadId, turnId: 'turn-q', itemId: 'ask-1', isBlocking: true, autoResolutionMs: null, questions: [{ id: 'color', header: 'Color', question: 'Pick a color?', isOther: false, isSecret: false, options: [{ label: 'red', description: 'warm' }, { label: 'blue', description: 'cool' }] }] } });
      continue;
    }
    if (message.id === 902) {
      send({ method: 'item/completed', params: { threadId, turnId: 'turn-q', item: { type: 'agentMessage', id: 'echo-902', text: JSON.stringify(message.result) } } });
      send({ id: 903, method: 'mcpServer/elicitation/request', params: { threadId, turnId: 'turn-q', serverName: 'docs', mode: 'form', _meta: null, message: 'Configure search', requestedSchema: { type: 'object', properties: { limit: { type: 'integer', title: 'Limit' }, exact: { type: 'boolean' } }, required: ['limit'] } } });
      continue;
    }
    if (message.id === 903) {
      send({ method: 'item/completed', params: { threadId, turnId: 'turn-q', item: { type: 'agentMessage', id: 'echo-903', text: JSON.stringify(message.result) } } });
      send({ method: 'turn/completed', params: { threadId, turn: { id: 'turn-q', status: 'completed', error: null } } });
      continue;
    }
    if (message.method === 'turn/start' && message.params.input[0].text === 'url') {
      send({ id: message.id, result: { turn: { id: 'turn-u' } } });
      send({ method: 'turn/started', params: { threadId, turn: { id: 'turn-u', status: 'inProgress' } } });
      send({ id: 904, method: 'mcpServer/elicitation/request', params: { threadId, turnId: 'turn-u', serverName: 'docs', mode: 'url', _meta: null, message: 'Sign in to Docs', url: 'https://docs.example.com/connect', elicitationId: 'el-9' } });
      continue;
    }
    if (message.id === 904) {
      send({ method: 'item/completed', params: { threadId, turnId: 'turn-u', item: { type: 'agentMessage', id: 'echo-904', text: JSON.stringify(message.result) } } });
      send({ method: 'mcpServer/event/stream/notification', params: { subscriptionId: 's', notification: { method: 'notifications/elicitation/complete', params: { elicitationId: 'el-9' } } } });
      send({ method: 'turn/completed', params: { threadId, turn: { id: 'turn-u', status: 'completed', error: null } } });
      continue;
    }
    if (message.method === 'turn/steer') {
      send({ id: message.id, result: { turnId: message.params.expectedTurnId } });
      send({ method: 'item/completed', params: { threadId, turnId: message.params.expectedTurnId, item: { type: 'userMessage', id: 'steer-1', content: message.params.input } } });
      continue;
    }
    if (message.method === 'turn/start') {
      send({ id: message.id, result: { turn: { id: turnId } } });
      send({ method: 'turn/started', params: { threadId, turn: { id: turnId, status: 'inProgress' } } });
      send({ method: 'item/started', params: { threadId, turnId, item: { type: 'agentMessage', id: 'msg-1', text: '' } } });
      send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: 'msg-1', delta: 'Hel' } });
      send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: 'msg-1', delta: 'lo' } });
      send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'agentMessage', id: 'msg-1', text: 'Hello' } } });
      send({ id: 900, method: 'item/commandExecution/requestApproval', params: { threadId, turnId, itemId: 'cmd-1', command: 'rm -rf build', reason: 'cleanup' } });
      send({ id: 901, method: 'item/tool/requestUserInput', params: { threadId, turnId } });
    }
    if (message.id === 900 && message.result) {
      send({ method: 'item/completed', params: { threadId, turnId, item: { type: 'commandExecution', id: 'cmd-1', command: 'rm -rf build', cwd: '/tmp', aggregatedOutput: 'ok', exitCode: 0, status: 'completed' } } });
      send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed', error: null } } });
    }
    if (message.id === 901 && message.error) send({ method: 'warning', params: { rejected: message.error.code } });
  }
}
`;

export type FakeCodexRequest = {
  id?: number;
  method?: string;
  params?: unknown;
};

export type FakeCodex = {
  executablePath: string;
  /** Messages the fake received so far, in order. */
  requests: () => Promise<FakeCodexRequest[]>;
  cleanup: () => Promise<void>;
};

export async function createFakeCodex(): Promise<FakeCodex> {
  const directory = await mkdtemp(join(tmpdir(), "ccc-fake-codex-"));
  const executablePath = join(directory, "codex");
  await Bun.write(executablePath, FAKE_APP_SERVER);
  await chmod(executablePath, 0o755);
  const requestLog = Bun.file(join(directory, "requests.jsonl"));
  const requests = async (): Promise<FakeCodexRequest[]> => {
    if (!(await requestLog.exists())) return [];
    const lines = (await requestLog.text()).split("\n").filter((line) => line.length > 0);
    return lines.map((line): FakeCodexRequest => JSON.parse(line));
  };
  return { executablePath, requests, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

type ApprovalRequestedEvent = Extract<AgentEvent, { type: "approval.requested" }>;

/** Answers the approvals `events` requests, in order, with `decisions`; stops after the last decision. */
export function answerApprovals(
  thread: IAgentThread,
  events: Stream.Stream<AgentEvent>,
  decisions: readonly ApprovalDecision[],
): Effect.Effect<void, unknown> {
  return events.pipe(
    Stream.filter((event): event is ApprovalRequestedEvent => event.type === "approval.requested"),
    Stream.map((event) => event.request.requestId),
    Stream.take(decisions.length),
    Stream.zipWithIndex,
    Stream.runForEach(([requestId, index]) => thread.respondToApproval(requestId, decisions[index] ?? "cancel")),
  );
}
