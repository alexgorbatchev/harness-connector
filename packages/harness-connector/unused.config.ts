import { defineConfig } from "ts-unused";

export default defineConfig({
  // `codex app-server generate-ts` output; only the parts the connector types its requests with are used.
  ignoreFilePatterns: ["src/codex/protocol/**"],
  packageMode: true,
});
