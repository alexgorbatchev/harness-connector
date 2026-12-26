import { Glob } from "bun";
import { Effect } from "effect";

import type { UsageDay, UsageHistoryOptions, UsageRecord } from "../types";
import { parseClaudeUsageLine, parseCodexUsageLine, type CodexRolloutState } from "./parseUsageLines";

type LineVisitor = (line: string) => void;

async function forEachLine(path: string, visit: LineVisitor): Promise<void> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of Bun.file(path).stream()) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      visit(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
    }
  }
  if (buffer.length > 0) visit(buffer);
}

async function recentFiles(root: string, pattern: string, sinceMs: number): Promise<string[]> {
  const files: string[] = [];
  try {
    for await (const relativePath of new Glob(pattern).scan({ cwd: root, onlyFiles: true })) {
      const path = `${root}/${relativePath}`;
      if (Bun.file(path).lastModified >= sinceMs) files.push(path);
    }
  } catch {
    return [];
  }
  return files;
}

function localDate(timestampMs: number): string {
  const date = new Date(timestampMs);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Groups usage records into one row per local day, provider, and model, newest day first. */
export function aggregateUsageDays(records: readonly UsageRecord[]): UsageDay[] {
  const days = new Map<string, UsageDay>();
  for (const record of records) {
    const date = localDate(record.timestampMs);
    const key = `${date}|${record.provider}|${record.model}`;
    const day = days.get(key) ?? {
      date,
      provider: record.provider,
      model: record.model,
      requests: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      cacheWriteInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
      costUsd: null,
    };
    day.requests += 1;
    day.inputTokens += record.inputTokens;
    day.cachedInputTokens += record.cachedInputTokens;
    day.cacheWriteInputTokens += record.cacheWriteInputTokens;
    day.outputTokens += record.outputTokens;
    day.reasoningOutputTokens += record.reasoningOutputTokens;
    if (record.costUsd !== null) day.costUsd = (day.costUsd ?? 0) + record.costUsd;
    days.set(key, day);
  }
  return [...days.values()].sort(
    (left, right) => right.date.localeCompare(left.date) || left.provider.localeCompare(right.provider),
  );
}

async function readClaudeRecords(root: string, sinceMs: number): Promise<UsageRecord[]> {
  const records: UsageRecord[] = [];
  const seen = new Set<string>();
  for (const path of await recentFiles(root, "**/*.jsonl", sinceMs)) {
    await forEachLine(path, (line) => {
      const record = parseClaudeUsageLine(line, seen);
      if (record && record.timestampMs >= sinceMs) records.push(record);
    });
  }
  return records;
}

async function readCodexRecords(root: string, sinceMs: number): Promise<UsageRecord[]> {
  const records: UsageRecord[] = [];
  for (const path of await recentFiles(root, "**/rollout-*.jsonl", sinceMs)) {
    const state: CodexRolloutState = { model: "", previousTotal: -1, sessionId: path };
    await forEachLine(path, (line) => {
      const record = parseCodexUsageLine(line, state);
      if (record && record.timestampMs >= sinceMs) records.push(record);
    });
  }
  return records;
}

/**
 * Reads local Claude Code and Codex transcripts and returns daily token totals. Only files modified
 * since `sinceMs` are opened, and lines are pre-filtered by substring before parsing.
 */
export const readUsageHistory = (options: UsageHistoryOptions): Effect.Effect<UsageDay[]> =>
  Effect.promise(async () => {
    const claudeRoot = `${options.claudeConfigDirectory ?? `${options.homeDirectory}/.claude`}/projects`;
    const codexRoot = `${options.codexHomeDirectory ?? `${options.homeDirectory}/.codex`}/sessions`;
    const [claude, codex] = await Promise.all([
      readClaudeRecords(claudeRoot, options.sinceMs),
      readCodexRecords(codexRoot, options.sinceMs),
    ]);
    return aggregateUsageDays([...claude, ...codex]);
  });
