import { describe, expect, it } from "bun:test";

import { describeConsentUrl } from "../describeConsentUrl";

describe("describeConsentUrl", () => {
  it("splits the URL around its host", () => {
    expect(describeConsentUrl("https://docs.example.com/connect?id=1")).toEqual({
      prefix: "https://",
      host: "docs.example.com",
      rest: "/connect?id=1",
      warnings: [],
    });
  });

  it("warns about punycode hosts, plain http, and embedded credentials", () => {
    expect(describeConsentUrl("http://user@xn--pple-43d.com/login")?.warnings).toEqual([
      "This link is not encrypted (http).",
      "The host uses international characters that can imitate another domain.",
      "The link embeds credentials before the host.",
    ]);
  });

  it("rejects non-web URLs", () => {
    expect(describeConsentUrl("javascript:alert(1)")).toBeNull();
  });
});
