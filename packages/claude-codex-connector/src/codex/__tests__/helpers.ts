import { chmod, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * A scripted stand-in for `codex app-server`: answers the handshake, starts threads, and plays one turn
 * that streams a message, asks to run a command, and completes once the approval arrives.
 */
const FAKE_APP_SERVER = `#!/usr/bin/env bun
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
    if (message.method === 'initialize') send({ id: message.id, result: { userAgent: 'fake' } });
    if (message.method === 'thread/start') send({ id: message.id, result: { thread: { id: threadId }, model: 'fake-model' } });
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

export type FakeCodex = {
  executablePath: string;
  cleanup: () => Promise<void>;
};

export async function createFakeCodex(): Promise<FakeCodex> {
  const directory = await mkdtemp(join(tmpdir(), "ccc-fake-codex-"));
  const executablePath = join(directory, "codex");
  await Bun.write(executablePath, FAKE_APP_SERVER);
  await chmod(executablePath, 0o755);
  return { executablePath, cleanup: () => rm(directory, { recursive: true, force: true }) };
}
