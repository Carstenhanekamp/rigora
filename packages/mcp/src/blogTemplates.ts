import type { BlogTemplate } from "@rigora/protocol";

// Templates for new posts (plan 0024, decision 0026): Markdown with frontmatter, the same format as a project's
// own `.rigora/templates/blog/<name>.md`. The built-ins are written for SEO and GEO: a question as heading, the
// short answer first, a list, and a sources line. Copy one into the project folder to change it.

export const BUILT_IN: Record<string, string> = {
  artikel: `---
label: Artikel
title: Wat is …?
excerpt: In één zin wat de lezer na dit artikel weet.
description: Het antwoord op de vraag in de titel, in 120 tot 155 tekens, met de zoekterm erin.
slug: "{title}"
---
Geef hier in twee of drie zinnen het directe antwoord op de vraag uit de titel.

## Waarom is dit belangrijk?

Leg uit voor wie dit speelt en wat het oplevert. Noem concrete getallen, zoals 3 van de 10 klanten of binnen 30 dagen.

## Hoe werkt het?

- Eerste punt
- Tweede punt
- Derde punt

## Wat moet je zelf regelen?

Beschrijf wat de lezer zelf moet doen. Link naar [een verwante post](/blog).

Bronnen: [naam van de bron](https://voorbeeld.nl)`,

  "how-to": `---
label: How-to
title: Hoe … je …?
excerpt: Stap voor stap: zo regel je het in een kwartier.
description: Zo doe je het in een paar stappen, met wat je nodig hebt en de fouten die je voorkomt.
slug: "{title}"
---
Kort antwoord: in drie stappen, in ongeveer 15 minuten. Hieronder staat precies hoe.

## Wat heb je nodig?

- Eerste benodigdheid
- Tweede benodigdheid

## Hoe pak je het aan?

1. Eerste stap
2. Tweede stap
3. Derde stap

## Wat gaat er vaak mis?

Noem de twee of drie meest gemaakte fouten en hoe je ze voorkomt. Zie ook [een verwante post](/blog).

Bronnen: [naam van de bron](https://voorbeeld.nl)`,

  lijst: `---
label: Lijst
title: 5 … om te …
excerpt: De belangrijkste punten op een rij, met per punt waarom het telt.
description: De vijf belangrijkste punten op een rij, elk met een korte uitleg en een voorbeeld.
slug: "{title}"
---
De korte versie: dit zijn de vijf punten die het meeste verschil maken.

## Welke punten tellen het meest?

1. Eerste punt: waarom het telt
2. Tweede punt: waarom het telt
3. Derde punt: waarom het telt
4. Vierde punt: waarom het telt
5. Vijfde punt: waarom het telt

## Waar begin je?

Zeg met welk punt de lezer het best begint, en link naar [een verwante post](/blog).

Bronnen: [naam van de bron](https://voorbeeld.nl)`,

  faq: `---
label: FAQ
title: Veelgestelde vragen over …
excerpt: Korte antwoorden op de vragen die het vaakst gesteld worden.
description: Korte, directe antwoorden op de vragen die klanten het vaakst stellen over dit onderwerp.
slug: "{title}"
---
Hieronder staan de vragen die we het vaakst krijgen, elk met een kort antwoord.

## Wat is …?

Antwoord in twee of drie zinnen.

## Hoeveel kost …?

Noem een bedrag of een bandbreedte, en waar het van afhangt.

## Hoe lang duurt …?

Noem een termijn in dagen of weken.

## Welke stappen zijn er?

- Eerste stap
- Tweede stap

Meer weten? Lees [een verwante post](/blog). Bronnen: [naam van de bron](https://voorbeeld.nl)`,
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
