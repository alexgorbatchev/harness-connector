import { readUsageHistory, type UsageHistoryOptions } from "@alexgorbatchev/harness-connector";
import { Effect } from "effect";

declare const self: Worker;

function isUsageHistoryOptions(value: unknown): value is UsageHistoryOptions {
  return (
    typeof value === "object" &&
    value !== null &&
    "sinceMs" in value &&
    typeof value.sinceMs === "number" &&
    "homeDirectory" in value &&
    typeof value.homeDirectory === "string"
  );
}

self.onmessage = (event: MessageEvent) => {
  if (!isUsageHistoryOptions(event.data)) return;
  void Effect.runPromise(readUsageHistory(event.data)).then((days) => self.postMessage(days));
};
