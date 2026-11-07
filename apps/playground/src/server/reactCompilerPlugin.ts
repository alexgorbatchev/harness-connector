import type { BunPlugin } from "bun";

type BundlerLog = BuildMessage | ResolveMessage;

function isBuildMessage(item: unknown): item is BundlerLog {
  return typeof item === "object" && item !== null && "message" in item && "level" in item;
}

function printBuildLog(log: BundlerLog): void {
  const location = log.position ? `${log.position.file}:${log.position.line}:${log.position.column}: ` : "";
  const text = `${location}${log.message}`;
  if (log.level === "error") console.error(text);
  else if (log.level === "warning") console.warn(text);
  else console.info(text);
}

/** Applies Bun's native React Compiler to client modules served by `Bun.serve` HTML routes. */
export const reactCompilerPlugin: BunPlugin = {
  name: "react-compiler",
  setup(build) {
    build.onLoad({ filter: /\/src\/client\/.*\.[jt]sx$/, namespace: "file" }, async (args) => {
      try {
        const result = await Bun.build({
          entrypoints: [args.path],
          reactCompiler: true,
          target: "browser",
          external: ["*"],
        });
        for (const log of result.logs) printBuildLog(log);
        const output = result.outputs[0];
        if (!result.success || !output) return undefined;
        return { contents: await output.text(), loader: "js" };
      } catch (error) {
        if (error instanceof AggregateError) {
          for (const item of error.errors) {
            if (isBuildMessage(item)) printBuildLog(item);
            else console.error(item instanceof Error ? item.message : String(item));
          }
        } else {
          console.error(error instanceof Error ? error.message : String(error));
        }
        return undefined;
      }
    });
  },
};

export default reactCompilerPlugin;
