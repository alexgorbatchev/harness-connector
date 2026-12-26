import type {
  ApprovalKind,
  CommandItem,
  FileChange,
  FileChangeItem,
  PlanItem,
  PlanStepStatus,
  ToolCallItem,
  ToolCallResult,
  WebSearchItem,
} from "../types";

/** The item kinds a Claude `tool_use` block can become. */
export type ClaudeToolItem = CommandItem | FileChangeItem | WebSearchItem | PlanItem | ToolCallItem;

type ToolInput = Record<string, unknown>;

const FILE_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);

function readString(input: ToolInput, key: string): string {
  const value = input[key];
  return typeof value === "string" ? value : "";
}

function prefixLines(text: string, prefix: string): string[] {
  if (text.length === 0) return [];
  return text.split("\n").map((line) => `${prefix}${line}`);
}

function editDiff(oldText: string, newText: string): string {
  return [...prefixLines(oldText, "-"), ...prefixLines(newText, "+")].join("\n");
}

function fileChanges(name: string, input: ToolInput): FileChange[] {
  const path = readString(input, "file_path") || readString(input, "notebook_path");
  if (name === "Write") return [{ path, kind: "add", diff: prefixLines(readString(input, "content"), "+").join("\n") }];
  if (name === "MultiEdit" && Array.isArray(input["edits"])) {
    const hunks: string[] = [];
    for (const edit of input["edits"]) {
      if (typeof edit !== "object" || edit === null) continue;
      const oldText = "old_string" in edit && typeof edit.old_string === "string" ? edit.old_string : "";
      const newText = "new_string" in edit && typeof edit.new_string === "string" ? edit.new_string : "";
      hunks.push(editDiff(oldText, newText));
    }
    return [{ path, kind: "update", diff: hunks.join("\n@@\n") }];
  }
  if (name === "NotebookEdit") {
    return [{ path, kind: "update", diff: prefixLines(readString(input, "new_source"), "+").join("\n") }];
  }
  return [{ path, kind: "update", diff: editDiff(readString(input, "old_string"), readString(input, "new_string")) }];
}

function todoStatus(status: unknown): PlanStepStatus {
  if (status === "completed") return "completed";
  if (status === "in_progress") return "inProgress";
  return "pending";
}

type McpToolName = {
  server: string | null;
  tool: string;
};

const MCP_PREFIX = "mcp__";
const MCP_SEPARATOR = "__";

/**
 * Splits `mcp__<server>__<tool>`. Server names may themselves contain `__`, so a configured name that matches
 * wins over the first separator.
 */
function splitMcpToolName(name: string, mcpServerNames: readonly string[]): McpToolName {
  if (!name.startsWith(MCP_PREFIX)) return { server: null, tool: name };
  const rest = name.slice(MCP_PREFIX.length);
  const known = mcpServerNames
    .filter((server) => rest.startsWith(`${server}${MCP_SEPARATOR}`))
    .toSorted((a, b) => b.length - a.length)[0];
  if (known !== undefined) return { server: known, tool: rest.slice(known.length + MCP_SEPARATOR.length) };
  const separator = rest.indexOf(MCP_SEPARATOR);
  if (separator <= 0) return { server: null, tool: name };
  return { server: rest.slice(0, separator), tool: rest.slice(separator + MCP_SEPARATOR.length) };
}

/** Maps a Claude `tool_use` block to the shared item model, before its result arrives. */
export function claudeToolUseToItem(
  id: string,
  name: string,
  input: ToolInput,
  mcpServerNames: readonly string[] = [],
): ClaudeToolItem {
  if (name === "Bash") {
    return {
      kind: "command",
      id,
      command: readString(input, "command"),
      cwd: null,
      output: "",
      exitCode: null,
      status: "inProgress",
    };
  }
  if (FILE_TOOLS.has(name)) return { kind: "fileChange", id, changes: fileChanges(name, input), status: "inProgress" };
  if (name === "WebSearch") return { kind: "webSearch", id, query: readString(input, "query"), status: "inProgress" };
  if (name === "TodoWrite" && Array.isArray(input["todos"])) {
    const steps = input["todos"].flatMap((todo) =>
      typeof todo === "object" && todo !== null && "content" in todo && typeof todo.content === "string"
        ? [{ step: todo.content, status: todoStatus("status" in todo ? todo.status : undefined) }]
        : [],
    );
    return { kind: "plan", id, explanation: null, steps };
  }
  const { server, tool } = splitMcpToolName(name, mcpServerNames);
  return {
    kind: "toolCall",
    id,
    name,
    server,
    tool,
    input,
    output: "",
    result: null,
    error: null,
    status: "inProgress",
  };
}

/** The raw result of a finished tool call. */
export type ClaudeToolOutcome = {
  /** Text of the `tool_result` block. */
  output: string;
  isError: boolean;
  /** The `tool_result` block's `content`: a string or content blocks. */
  content?: unknown;
  /** The SDK's `tool_use_result`; for MCP tools `{ content, structuredContent }` when the tool returned structured content. */
  toolUseResult?: unknown;
};

const UNFINISHED_TOOL_ERROR = "The tool call did not finish.";

function contentBlocks(content: unknown): unknown[] {
  if (typeof content === "string") return content.length > 0 ? [{ type: "text", text: content }] : [];
  return Array.isArray(content) ? content : [];
}

function structuredContent(toolUseResult: unknown): unknown {
  if (typeof toolUseResult !== "object" || toolUseResult === null || Array.isArray(toolUseResult)) return null;
  return "structuredContent" in toolUseResult ? (toolUseResult.structuredContent ?? null) : null;
}

function mcpResult(outcome: ClaudeToolOutcome): ToolCallResult {
  return {
    content: contentBlocks(outcome.content ?? outcome.output),
    structuredContent: structuredContent(outcome.toolUseResult),
  };
}

/** Completes a tool item with its `tool_result`. */
export function completeClaudeToolItem(item: ClaudeToolItem, outcome: ClaudeToolOutcome): ClaudeToolItem {
  const { output, isError } = outcome;
  const status = isError ? "failed" : "completed";
  switch (item.kind) {
    case "command":
      return { ...item, output, status, exitCode: isError ? 1 : 0 };
    case "fileChange":
    case "webSearch":
      return { ...item, status };
    case "toolCall":
      return {
        ...item,
        output,
        status,
        result: isError || item.server === null ? null : mcpResult(outcome),
        error: isError ? output || UNFINISHED_TOOL_ERROR : null,
      };
    default:
      return item;
  }
}

/** Approval kinds a Claude tool call can raise; permission grants are Codex-only. */
export type ClaudeApprovalKind = Exclude<ApprovalKind, "permissions">;

export function claudeApprovalKind(toolName: string): ClaudeApprovalKind {
  if (toolName === "Bash") return "command";
  if (FILE_TOOLS.has(toolName)) return "fileChange";
  return "tool";
}

export function claudeApprovalDetail(toolName: string, input: ToolInput): string {
  if (toolName === "Bash") return readString(input, "command");
  if (FILE_TOOLS.has(toolName)) return readString(input, "file_path") || readString(input, "notebook_path");
  return JSON.stringify(input, null, 2);
}

/** Flattens `tool_result` content (string or text blocks) to plain text. */
export function claudeToolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .flatMap((block) =>
      typeof block === "object" && block !== null && "type" in block && block.type === "text" && "text" in block
        ? [String(block.text)]
        : [],
    )
    .join("\n");
}
