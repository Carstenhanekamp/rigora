import type { BlogTemplate } from "@rigora/protocol";

// Templates for new posts (plan 0024, decision 0026): Markdown with frontmatter, the same format as a project's
// own `.rigora/templates/blog/<name>.md`. The built-ins are written for SEO and GEO: a question as heading, the
// short answer first, a list, and a sources line. Copy one into the project folder to change it.

// The keys stay Dutch: a project template with the same file name overrides a built-in.
export const BUILT_IN: Record<string, string> = {
  artikel: `---
label: Article
title: What is …?
excerpt: In one sentence, what the reader knows after this article.
description: The answer to the question in the title, in 120 to 155 characters, with the keyword in it.
slug: "{title}"
---
Give the direct answer to the question from the title here, in two or three sentences.

## Why does this matter?

Explain who this is for and what it brings. Name concrete numbers, such as 3 in 10 customers or within 30 days.

## How does it work?

- First point
- Second point
- Third point

## What do you have to arrange yourself?

Describe what the reader has to do. Link to [a related post](/blog).

Sources: [name of the source](https://example.com)`,

  "how-to": `---
label: How-to
title: How do you …?
excerpt: Step by step: how to get it done in fifteen minutes.
description: How to do it in a few steps, with what you need and the mistakes you avoid.
slug: "{title}"
---
Short answer: in three steps, in about 15 minutes. Below is exactly how.

## What do you need?

- First requirement
- Second requirement

## How do you go about it?

1. First step
2. Second step
3. Third step

## What often goes wrong?

Name the two or three most common mistakes and how to avoid them. See also [a related post](/blog).

Sources: [name of the source](https://example.com)`,

  lijst: `---
label: List
title: 5 … to …
excerpt: The main points in a row, with why each one counts.
description: The five main points in a row, each with a short explanation and an example.
slug: "{title}"
---
The short version: these are the five points that make the most difference.

## Which points count most?

1. First point: why it counts
2. Second point: why it counts
3. Third point: why it counts
4. Fourth point: why it counts
5. Fifth point: why it counts

## Where do you start?

Say which point the reader best starts with, and link to [a related post](/blog).

Sources: [name of the source](https://example.com)`,

  faq: `---
label: FAQ
title: Frequently asked questions about …
excerpt: Short answers to the questions asked most often.
description: Short, direct answers to the questions customers ask most often about this topic.
slug: "{title}"
---
Below are the questions we get most often, each with a short answer.

## What is …?

Answer in two or three sentences.

## How much does … cost?

Name an amount or a range, and what it depends on.

## How long does … take?

Name a time frame in days or weeks.

## What are the steps?

- First step
- Second step

Want to know more? Read [a related post](/blog). Sources: [name of the source](https://example.com)`,
};

const unquote = (v: string) => {
  const t = v.trim();
  return /^".*"$/.test(t) ? t.slice(1, -1).replace(/\\"/g, '"') : /^'.*'$/.test(t) ? t.slice(1, -1).replace(/''/g, "'") : t;
};

// One template file. A file without frontmatter is a body only; the name is the file name without `.md`.
export function parseTemplate(name: string, text: string, source: BlogTemplate["source"]): BlogTemplate {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^﻿/, ""));
  const meta: Record<string, string> = {};
  for (const line of (m?.[1] ?? "").split(/\r?\n/)) {
    const kv = /^(\w+)\s*:\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = unquote(kv[2]);
  }
  return {
    name,
    label: meta.label || name,
    title: meta.title ?? "",
    ...(meta.excerpt ? { excerpt: meta.excerpt } : {}),
    ...(meta.description ? { description: meta.description } : {}),
    slug: meta.slug || "{title}",
    body: (m ? m[2] : text).replace(/\r\n?/g, "\n").trim(),
    source,
  };
}

// An example title from a template: an ellipsis or a {field}. Rigora never creates a post with one.
export const PLACEHOLDER = /…|\.\.\.|\{[^}]*\}/;
export const needsTitle = (t: { title: string }) => !t.title.trim() || PLACEHOLDER.test(t.title);

export const slugify = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");

// `{title}` and `{date}` (YYYY-MM-DD) in a slug pattern; the result is a clean slug.
export const slugOf = (pattern: string, title: string, today = new Date()) =>
  slugify(pattern.replace(/\{title\}/g, title).replace(/\{date\}/g, today.toISOString().slice(0, 10)));
