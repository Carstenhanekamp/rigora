"use client";

export function Lookup({ kind, url }: { kind: string; url: string }) {
  const any = () => fetch(`/api/${kind}`);
  const tags = () => fetch("/api/tags");
  const other = () => fetch(url);
  const external = () => fetch("https://example.com/feed");
  return <button onClick={() => [any(), tags(), other(), external()]}>Look up</button>;
}
