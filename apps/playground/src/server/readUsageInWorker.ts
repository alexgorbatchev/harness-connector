import type { UsageDay, UsageHistoryOptions } from "@alexgorbatchev/harness-connector";

function isUsageDays(value: unknown): value is UsageDay[] {
  return Array.isArray(value);
}

/** Scans transcripts in a worker; parsing gigabytes of JSONL on the server thread would stall live sessions. */
export function readUsageInWorker(options: UsageHistoryOptions): Promise<UsageDay[]> {
  const worker = new Worker(new URL("./usageWorker.ts", import.meta.url));
  return new Promise<UsageDay[]>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent) => {
      if (isUsageDays(event.data)) resolve(event.data);
      else reject(new Error("Usage worker returned an unexpected payload."));
    };
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(options);
  }).finally(() => worker.terminate());
}
