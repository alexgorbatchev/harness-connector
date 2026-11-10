import { describe, expect, it } from "bun:test";

import { childEnvironment } from "../childEnvironment";

describe("childEnvironment", () => {
  it("drops parent Claude Code session markers and applies overrides", () => {
    const environment = childEnvironment(
      { PATH: "/bin", CLAUDECODE: "1", CLAUDE_CODE_SESSION_ID: "parent", CLAUDE_CONFIG_DIR: "/c" },
      { CODEX_HOME: "/h" },
    );

    expect(environment).toEqual({ PATH: "/bin", CLAUDE_CONFIG_DIR: "/c", CODEX_HOME: "/h" });
  });
});
