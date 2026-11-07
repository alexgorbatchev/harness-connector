import createOxlintConfig from "@alexgorbatchev/typescript-ai-policy/oxlint-config";

export default createOxlintConfig({
  ignorePatterns: ["packages/claude-codex-connector/src/codex/protocol/**"],
});
