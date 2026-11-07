export type ConsentUrl = {
  /** Text before the host, e.g. `https://`. */
  prefix: string;
  host: string;
  /** Path, query, and fragment after the host. */
  rest: string;
  warnings: string[];
};

/**
 * Splits a URL an MCP server asks the user to open so the host can be highlighted, and flags hosts
 * that are easy to spoof. Returns null when the text is not an http(s) URL.
 */
export function describeConsentUrl(text: string): ConsentUrl | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const hostIndex = text.indexOf(url.host);
  const warnings: string[] = [];
  if (url.protocol === "http:") warnings.push("This link is not encrypted (http).");
  if (url.hostname.split(".").some((label) => label.startsWith("xn--"))) {
    warnings.push("The host uses international characters that can imitate another domain.");
  }
  if (url.username || url.password) warnings.push("The link embeds credentials before the host.");
  return {
    prefix: hostIndex === -1 ? `${url.protocol}//` : text.slice(0, hostIndex),
    host: url.host,
    rest: hostIndex === -1 ? `${url.pathname}${url.search}${url.hash}` : text.slice(hostIndex + url.host.length),
    warnings,
  };
}
