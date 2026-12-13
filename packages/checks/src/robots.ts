import type { FindBot } from "@rigora/protocol";

// robots.txt as RFC 9309 reads it: groups of user-agents with allow and disallow rules; the longest match wins.
export interface Robots {
  groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[];
  sitemaps: string[];
}

export function parseRobots(text: string): Robots {
  const robots: Robots = { groups: [], sitemaps: [] };
  let current: Robots["groups"][number] | undefined;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const [key, value] = [m[1].toLowerCase(), m[2].trim()];
    if (key === "sitemap") robots.sitemaps.push(value);
    else if (key === "user-agent") {
      if (!lastWasAgent || !current) robots.groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
    } else if ((key === "allow" || key === "disallow") && current && value) current.rules.push({ allow: key === "allow", path: value });
    lastWasAgent = key === "user-agent";
  }
  return robots;
}

const matches = (pattern: string, path: string) =>
  new RegExp("^" + pattern.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\?\$$/, "$")).test(path);

export function isAllowed(robots: Robots, agent: string, path: string): boolean {
  const name = agent.toLowerCase();
  const own = robots.groups.filter((g) => g.agents.some((a) => a !== "*" && name.includes(a)));
  const rules = (own.length ? own : robots.groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  const hit = rules.filter((r) => matches(r.path, path)).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
  return hit?.allow ?? true;
}

export const AI_BOTS: Omit<FindBot, "allowed">[] = [
  { name: "OAI-SearchBot", org: "OpenAI", kind: "search" },
  { name: "ChatGPT-User", org: "OpenAI", kind: "user" },
  { name: "Claude-SearchBot", org: "Anthropic", kind: "search" },
  { name: "PerplexityBot", org: "Perplexity", kind: "search" },
  { name: "GPTBot", org: "OpenAI", kind: "training" },
  { name: "ClaudeBot", org: "Anthropic", kind: "training" },
  { name: "Google-Extended", org: "Google", kind: "training" },
];
