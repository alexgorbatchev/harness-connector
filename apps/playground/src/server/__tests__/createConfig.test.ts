import { describe, expect, it } from "bun:test";

import { createConfig } from "../createConfig";

describe("createConfig", () => {
  it("derives defaults from HOME and the app directory", () => {
    expect(createConfig({ PORT: "5000", HOME: "/home/u" }, "/app")).toEqual({
      port: 5000,
      homeDirectory: "/home/u",
      stateDirectory: "/app/.state",
      defaultCwd: "/home/u",
    });
  });

  it("rejects a port that is not a TCP port", () => {
    expect(() => createConfig({ PORT: "abc" }, "/app")).toThrow("PORT must be a TCP port, got abc");
  });
});
