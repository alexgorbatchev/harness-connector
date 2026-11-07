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
