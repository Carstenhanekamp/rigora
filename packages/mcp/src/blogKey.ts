// The keychain entry of a project's Payload login (service "rigora"): `payload:` and 16 hex of SHA-256(path).
// Web Crypto, so the Blog screen and `rigora mcp` use this one function.
export async function payloadKeyName(projectPath: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(projectPath)));
  return `payload:${[...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
