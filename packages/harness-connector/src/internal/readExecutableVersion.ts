import { Effect } from "effect";

const VERSION_PATTERN = /(\d+\.\d+\.\d+(?:[-+][\w.]+)?)/;

/** Runs `<executable> --version` and extracts the first semver-looking token; undefined when it cannot run. */
export const readExecutableVersion = (executablePath: string): Effect.Effect<string | null> =>
  Effect.promise(async () => {
    try {
      const child = Bun.spawn([executablePath, "--version"], { stdout: "pipe", stderr: "pipe" });
      const [output, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
      if (exitCode !== 0) return null;
      return VERSION_PATTERN.exec(output)?.[1] ?? null;
    } catch {
      return null;
    }
  });
