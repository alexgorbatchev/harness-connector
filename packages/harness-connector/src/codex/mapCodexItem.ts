import type { FileChangeKind, ItemStatus, ThreadItem, ToolCallResult } from "../types";
import type { CodexThreadItem } from "./codexSchemas";

function toItemStatus(status: string | undefined, isCompleted: boolean): ItemStatus {
  if (status === "failed" || status === "declined" || status === "completed") return status;
  return isCompleted ? "completed" : "inProgress";
}

function toFileChangeKind(kind: string): FileChangeKind {
  if (kind === "add" || kind === "delete") return kind;
  return "update";
}

function stringifyJson(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

/** Reads an MCP `CallToolResult` (`{ content, structuredContent }`); anything else is not a result. */
function toolCallResult(result: unknown): ToolCallResult | null {
  if (typeof result !== "object" || result === null || !("content" in result) || !Array.isArray(result.content)) {
    return null;
  }
  const structured = "structuredContent" in result ? (result.structuredContent ?? null) : null;
  return { content: result.content, structuredContent: structured };
}

function userInputText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  const texts: string[] = [];
  for (const entry of content) {
    if (typeof entry === "object" && entry !== null && "text" in entry && typeof entry.text === "string") {
      texts.push(entry.text);
    }
  }
  return texts.join("\n");
}

function reasoningText(item: CodexThreadItem): string {
  const summary = item.summary ?? [];
  if (summary.length > 0) return summary.join("\n\n");
  return Array.isArray(item.content) ? item.content.filter((part) => typeof part === "string").join("\n\n") : "";
}

/** Maps a Codex `ThreadItem` to the shared item model; returns undefined for item types the model does not show. */
export function mapCodexItem(item: CodexThreadItem, isCompleted: boolean): ThreadItem | undefined {
  const id = item.id ?? `${item.type}:${crypto.randomUUID()}`;
  switch (item.type) {
    case "userMessage":
      return { kind: "userMessage", id, text: userInputText(item.content) };
    case "agentMessage":
      return {
        kind: "assistantMessage",
        id,
        text: item.text ?? "",
        status: isCompleted ? "completed" : "inProgress",
      };
    case "reasoning":
      return { kind: "reasoning", id, text: reasoningText(item), status: isCompleted ? "completed" : "inProgress" };
    case "commandExecution":
      return {
        kind: "command",
        id,
        command: item.command ?? "",
        cwd: item.cwd ?? null,
        output: item.aggregatedOutput ?? "",
        exitCode: item.exitCode ?? null,
        status: toItemStatus(item.status, isCompleted),
      };
    case "fileChange":
      return {
        kind: "fileChange",
        id,
        changes: (item.changes ?? []).map((change) => ({
          path: change.path,
          kind: toFileChangeKind(change.kind.type),
          diff: change.diff,
        })),
        status: toItemStatus(item.status, isCompleted),
      };
    case "mcpToolCall":
    case "dynamicToolCall": {
      const error = item.error?.message ?? null;
      return {
        kind: "toolCall",
        id,
        name: [item.server, item.tool].filter(Boolean).join("."),
        server: item.type === "mcpToolCall" ? (item.server ?? null) : null,
        tool: item.tool ?? "",
        input: item.arguments ?? null,
        output: error ?? stringifyJson(item.result),
        result: error === null ? toolCallResult(item.result) : null,
        error,
        status: toItemStatus(item.status, isCompleted),
      };
    }
    case "webSearch":
      return { kind: "webSearch", id, query: item.query ?? "", status: isCompleted ? "completed" : "inProgress" };
    case "plan":
      return { kind: "plan", id, explanation: item.text ?? null, steps: [] };
    default:
      return undefined;
  }
}
