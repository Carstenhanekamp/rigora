import type { FindabilityOverview, FindabilityReport, FindCategory, FindIssue, FindPage, FindRule, Project } from "@rigora/protocol";
import { Badge, Button, Dialog, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Mark } from "./Domains.tsx";
import { openFile } from "./editor.ts";
import { ago } from "./Git.tsx";
import { call } from "./sidecar.ts";

// Boards Vindbaarheid, VindPaginas, VindTechniek and VindAI (plan 0020): four tabs over one crawl of the live site.

type Load = { state: "loading" } | { state: "ready"; data: FindabilityOverview } | { state: "error"; message: string };
type Tab = "overview" | "pages" | "tech" | "ai";

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
const DAY = 86_400_000;
const nl = (n: number, digits = 1) => n.toLocaleString("nl-NL", { maximumFractionDigits: digits });
const pagesText = (n: number) => (n === 1 ? "1 pagina" : `${n} pagina's`);
const scoreTone = (n?: number) => (n === undefined ? "text-fg-2" : n >= 80 ? "text-live-fg" : n >= 60 ? "text-warning-fg" : "text-error-fg");
const isStale = (d: FindabilityOverview) => !!d.site && (!d.report || d.report.site !== d.site || Date.now() - d.report.checkedAt > DAY);

export const categoryLabel: Record<FindCategory, string> = {
  index: "Indexering",
  sitemap: "Sitemaps",
  canonical: "Canonicals",
  redirect: "Redirects",
  robots: "Robots en crawlers",
  speed: "Snelheid",
  schema: "Gestructureerde data",
  links: "Links",
  img: "Afbeeldingen",
  meta: "Titels en beschrijvingen",
  content: "Inhoud",
  mobile: "Mobiel",
  https: "HTTPS",
};
const stateLabel: Record<FindPage["state"], string> = { ok: "Indexeerbaar", noindex: "Uitgesloten", redirect: "Doorgestuurd", error: "Fout" };
const stateTone = { ok: "live", noindex: "neutral", redirect: "neutral", error: "error" } as const;

function Tiles({ tiles }: { tiles: { label: string; value: ReactNode; sub: string; tone?: string }[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-px overflow-hidden rounded-(--radius-md) border border-line bg-line">
      {tiles.map((t) => (
        <div key={t.label} className="bg-bg px-4 py-3">
          <div className="text-(length:--text-sm) font-medium text-fg-2">{t.label}</div>
          <div className={`mt-0.5 text-(length:--text-lg) font-semibold tabular-nums ${t.tone ?? ""}`}>{t.value}</div>
          <div className="truncate text-fg-2">{t.sub}</div>
        </div>
      ))}
    </div>
  );
}

function Card({ title, detail, children }: { title: string; detail?: ReactNode; children: ReactNode }) {
  return (
    <section className={`${card} overflow-hidden`}>
      <div className="flex h-10 items-center gap-2 border-b border-line px-4">
        <h2 className="m-0 text-(length:--text-ui) font-semibold">{title}</h2>
        {detail && <div className="ml-auto text-(length:--text-sm) text-fg-2">{detail}</div>}
      </div>
      {children}
    </section>
  );
}

// One problem: what, how many pages, where to change it; the pages fold open.
function IssueRows({ issues, onOpen, showCategory }: { issues: FindIssue[]; onOpen: (file: string) => void; showCategory?: boolean }) {
  const [open, setOpen] = useState<string>();
  return (
    <ul className="m-0 list-none p-0">
      {issues.map((i) => {
        const key = `${i.rule}:${i.severity}`;
        const on = open === key;
        return (
          <li key={key} className="border-t border-line first:border-t-0">
            <div className="flex items-start gap-3 px-4 py-2.5">
              <button type="button" aria-expanded={on} disabled={!i.paths.length} onClick={() => setOpen(on ? undefined : key)} className="min-w-0 flex-1 cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 disabled:cursor-default">
                <Mark state={i.severity}>
                  <span className="font-medium text-fg">{i.title}</span>
                </Mark>
                <div className="text-fg-2">{[i.paths.length ? pagesText(i.paths.length) : "hele site", showCategory && categoryLabel[i.category], i.cms && `CMS: ${i.cms}`].filter(Boolean).join(" · ")}</div>
              </button>
              {i.file && (
                <div className="flex shrink-0 items-center gap-2">
                  <span className={`hidden max-w-[220px] truncate text-(length:--text-sm) text-fg-2 lg:inline ${mono}`}>{i.file}</span>
                  <Button onPress={() => onOpen(i.file!)}>Open in editor</Button>
                </div>
              )}
            </div>
            {on && (
              <ul className="m-0 list-none bg-surface px-4 py-2">
                {i.paths.map((p) => (
                  <li key={p} className={`py-0.5 text-(length:--text-sm) ${mono}`}>
                    {p}
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function speedText(r: FindabilityReport) {
  if (!r.speed) return { value: "Niet gemeten", sub: "PageSpeed Insights", tone: "text-fg-2" };
  if ("error" in r.speed) return { value: "Onbekend", sub: r.speed.error, tone: "text-fg-2" };
  const s = r.speed;
  const bad = (s.lcp ?? 0) > 4000 || (s.inp ?? 0) > 500 || (s.cls ?? 0) > 0.25;
  const meh = (s.lcp ?? 0) > 2500 || (s.inp ?? 0) > 200 || (s.cls ?? 0) > 0.1;
  const sub = [s.lcp !== undefined && `LCP ${nl(s.lcp / 1000)} s`, s.inp !== undefined && `INP ${Math.round(s.inp)} ms`, s.cls !== undefined && `CLS ${nl(s.cls, 2)}`].filter(Boolean).join(" · ");
  return { value: bad ? "Slecht" : meh ? "Matig" : "Goed", sub: `${sub}${s.source === "lab" ? " · test" : ""}`, tone: bad ? "text-error-fg" : meh ? "text-warning-fg" : "text-live-fg" };
}

function Overview({ r, onOpen }: { r: FindabilityReport; onOpen: (file: string) => void }) {
  const indexable = r.pages.filter((p) => p.state === "ok").length;
  const errors = r.issues.filter((i) => i.severity === "error").length;
  const search = r.bots.filter((b) => b.kind !== "training");
  const speed = speedText(r);
  const sources: [string, ReactNode, boolean][] = [
    ["robots.txt", r.robots.found ? "Gevonden" : "Niet gevonden", r.robots.found],
    ["sitemap.xml", r.sitemap.found ? `${r.sitemap.urls} URL's` : "Niet gevonden", r.sitemap.found],
    ["llms.txt", r.llms.found ? "Gevonden" : "Niet gevonden", r.llms.found],
    ["PageSpeed Insights", !r.speed ? "Niet gemeten" : "error" in r.speed ? "Geen antwoord" : "Gemeten, zonder sleutel", !!r.speed && !("error" in r.speed)],
    ["Google Search Console", "Niet gekoppeld", false],
    ["Bing Webmaster Tools", "Niet gekoppeld", false],
  ];
  return (
    <>
      <Tiles
        tiles={[
          { label: "Gezondheid", value: r.health !== undefined ? `${r.health} / 100` : "–", sub: "gemiddelde SEO-score", tone: scoreTone(r.health) },
          { label: "Pagina's", value: `${indexable} van ${r.pages.length}`, sub: "indexeerbaar" },
          { label: "Problemen", value: `${errors} ${errors === 1 ? "fout" : "fouten"}`, sub: `${r.issues.length - errors} waarschuwingen`, tone: errors ? "text-error-fg" : "" },
          { label: "AI-zoekcrawlers", value: `${search.filter((b) => b.allowed).length} van ${search.length}`, sub: "toegestaan in robots.txt" },
          { label: "Core Web Vitals", value: speed.value, sub: speed.sub, tone: speed.tone },
        ]}
      />
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-3">
          <Card title="Eerst oplossen" detail="op impact">
            {r.issues.length ? <IssueRows issues={r.issues.slice(0, 6)} onOpen={onOpen} showCategory /> : <PanelState title="Niets op te lossen" />}
          </Card>
          <Panel title="Zoekprestaties">
            <PanelState title="Search Console niet gekoppeld" text="Klikken, vertoningen en posities komen uit Google Search Console. Koppelen kan nog niet zonder eigen sleutel." />
          </Panel>
        </div>
        <div className="min-w-0 flex-[1_1_260px]">
          <Card title="Bronnen">
            <dl className="m-0">
              {sources.map(([name, value, ok]) => (
                <div key={name} className="flex items-center gap-3 border-t border-line px-4 py-2 first:border-t-0">
                  <dt className="min-w-0 flex-1 truncate">{name}</dt>
                  <dd className={`m-0 text-(length:--text-sm) ${ok ? "text-live-fg" : "text-fg-2"}`}>{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}

const groups: [FindRule["group"], string][] = [
  ["seo", "Zoekmachines"],
  ["tech", "Techniek"],
  ["ai", "AI-antwoorden"],
];

function Pages({ r, host, onOpen }: { r: FindabilityReport; host: string; onOpen: (file: string) => void }) {
  const [filter, setFilter] = useState<"all" | "issues" | "out">("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string>();
  const problems = (p: FindPage) => p.rules.some((x) => x.state !== "ok");
  const counts = { all: r.pages.length, issues: r.pages.filter((p) => p.state === "ok" && problems(p)).length, out: r.pages.filter((p) => p.state !== "ok").length };
  const list = r.pages
    .filter((p) => (filter === "issues" ? p.state === "ok" && problems(p) : filter === "out" ? p.state !== "ok" : true))
    .filter((p) => !q || `${p.path} ${p.title ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const cur = r.pages.find((p) => p.path === sel) ?? list[0];
  return (
    <div className="flex flex-wrap items-start gap-3">
      <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Filter"
            value={filter}
            onChange={setFilter}
            options={[
              { id: "all", label: `Alle ${counts.all}` },
              { id: "issues", label: `Met problemen ${counts.issues}` },
              { id: "out", label: `Uitgesloten ${counts.out}` },
            ]}
          />
          <input
            aria-label="Zoek een pagina"
            placeholder="Zoek een pagina"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="ml-auto h-(--size-button) w-56 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4"
          />
        </div>
        <section className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[560px] border-collapse text-left">
            <thead>
              <tr className="text-(length:--text-sm) text-fg-2">
                <th scope="col" className="px-4 py-2 font-medium">Pagina</th>
                <th scope="col" className="w-32 px-4 py-2 font-medium">Status</th>
                <th scope="col" className="w-16 px-4 py-2 text-right font-medium">SEO</th>
                <th scope="col" className="w-16 px-4 py-2 text-right font-medium">GEO</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => {
                const on = cur?.path === p.path;
                return (
                  <tr key={p.path} className={`border-t border-line ${on ? "bg-surface-hover" : "hover:bg-surface"}`}>
                    <th scope="row" className="max-w-0 px-4 py-2 font-normal">
                      <button type="button" aria-pressed={on} onClick={() => setSel(p.path)} className="w-full cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4">
                        <div className="truncate font-medium">{p.title ?? p.path}</div>
                        <div className={`truncate text-(length:--text-sm) text-fg-2 ${mono}`}>{p.path}</div>
                      </button>
                    </th>
                    <td className="px-4 py-2">
                      <Badge tone={stateTone[p.state]}>{p.state === "error" && p.status ? `Fout ${p.status}` : stateLabel[p.state]}</Badge>
                    </td>
                    <td className={`px-4 py-2 text-right font-semibold tabular-nums ${scoreTone(p.seo)}`}>{p.seo ?? "–"}</td>
                    <td className={`px-4 py-2 text-right font-semibold tabular-nums ${scoreTone(p.geo)}`}>{p.geo ?? "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!list.length && <PanelState title="Geen pagina's die hieraan voldoen" />}
        </section>
      </div>
      {cur && <PageDetail p={cur} host={host} onOpen={onOpen} />}
    </div>
  );
}

function PageDetail({ p, host, onOpen }: { p: FindPage; host: string; onOpen: (file: string) => void }) {
  const t = p.title?.length ?? 0;
  const m = p.description?.length ?? 0;
  return (
    <aside aria-label={p.path} className={`${card} flex max-w-[380px] min-w-0 flex-[1_1_320px] flex-col gap-3.5 p-4`}>
      <div>
        <div className="truncate text-(length:--text-sm) text-fg-2">{[host, ...p.path.split("/").filter(Boolean)].join(" › ")}</div>
        <div className="mt-0.5 text-(length:--text-md) font-medium">{p.title ? (t > 60 ? `${p.title.slice(0, 57)}…` : p.title) : "Geen titel"}</div>
        <div className={`mt-0.5 ${p.description ? "text-fg-2" : "text-error-fg"}`}>{p.description ?? "Geen meta-description"}</div>
        {p.state === "ok" && (
          <div className="mt-2 flex gap-4 text-(length:--text-sm) text-fg-2 tabular-nums">
            <span className={t > 60 || (t > 0 && t < 30) ? "text-warning-fg" : t ? "" : "text-error-fg"}>Titel {t} / 60</span>
            <span className={m > 155 || (m > 0 && m < 50) ? "text-warning-fg" : m ? "" : "text-error-fg"}>Beschrijving {m} / 155</span>
          </div>
        )}
      </div>
      {p.state === "ok" ? (
        <div className="flex gap-6 border-t border-line pt-3">
          {(
            [
              ["SEO", p.seo],
              ["GEO", p.geo],
            ] as const
          ).map(([label, n]) => (
            <div key={label}>
              <div className={`text-(length:--text-lg) font-semibold tabular-nums ${scoreTone(n)}`}>{n}</div>
              <div className="text-(length:--text-sm) text-fg-2">{label}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="border-t border-line pt-3 text-fg-2">
          {p.state === "redirect" ? <>Stuurt door naar <span className={mono}>{p.to}</span></> : p.state === "noindex" ? "Bewust uitgesloten met noindex" : p.status ? `De pagina geeft ${p.status}` : p.rules[0]?.text}
        </div>
      )}
      {p.state === "ok" &&
        groups.map(([g, label]) => {
          const rules = p.rules.filter((x) => x.group === g);
          return rules.length ? (
            <div key={g} className="border-t border-line pt-3">
              <div className="mb-1 text-(length:--text-sm) font-medium text-fg-2">{label}</div>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {rules.map((x) => (
                  <li key={x.id}>
                    <Mark state={x.state}>{x.text}</Mark>
                  </li>
                ))}
              </ul>
            </div>
          ) : null;
        })}
      {p.schema.length > 0 && (
        <div className="border-t border-line pt-3">
          <div className="mb-1.5 text-(length:--text-sm) font-medium text-fg-2">Gestructureerde data</div>
          <div className="flex flex-wrap gap-1.5">
            {p.schema.map((s) => (
              <Badge key={s}>{s}</Badge>
            ))}
          </div>
        </div>
      )}
      {p.source && (
        <div className="border-t border-line pt-3">
          <div className="mb-1 text-(length:--text-sm) font-medium text-fg-2">Waar dit staat</div>
          <div className="mb-2">
            {p.source.kind === "cms" ? `CMS · ${p.source.collection}` : "Code"} · <span className={`text-(length:--text-sm) ${mono}`}>{p.source.file}</span>
          </div>
          <Button onPress={() => onOpen(p.source!.file)}>Open in editor</Button>
        </div>
      )}
    </aside>
  );
}

function Tech({ r, onOpen }: { r: FindabilityReport; onOpen: (file: string) => void }) {
  const [cat, setCat] = useState<FindCategory | "all">("all");
  const cats = Object.keys(categoryLabel) as FindCategory[];
  const list = cat === "all" ? r.issues : r.issues.filter((i) => i.category === cat);
  const errors = r.issues.filter((i) => i.severity === "error");
  const hit = (l: FindIssue[]) => new Set(l.flatMap((i) => i.paths)).size;
  const speed = speedText(r);
  const passed = r.passed.filter((p) => cat === "all" || p.category === cat);
  return (
    <>
      <Tiles
        tiles={[
          { label: "Gecrawlde URL's", value: r.pages.length, sub: `gecrawld ${ago(r.checkedAt)}` },
          { label: "Fouten", value: errors.length, sub: `raken ${pagesText(hit(errors))}`, tone: errors.length ? "text-error-fg" : "" },
          { label: "Waarschuwingen", value: r.issues.length - errors.length, sub: `raken ${pagesText(hit(r.issues.filter((i) => i.severity === "warning")))}`, tone: r.issues.length > errors.length ? "text-warning-fg" : "" },
          { label: "Core Web Vitals", value: speed.value, sub: speed.sub, tone: speed.tone },
        ]}
      />
      <div className="flex flex-wrap items-start gap-3">
        <nav aria-label="Categorieën" className={`${card} flex min-w-0 flex-[1_1_200px] flex-col p-1.5 sm:max-w-[240px]`}>
          {(["all", ...cats] as const).map((c) => {
            const l = c === "all" ? r.issues : r.issues.filter((i) => i.category === c);
            return (
              <button
                key={c}
                type="button"
                aria-pressed={cat === c}
                onClick={() => setCat(c)}
                className={`flex cursor-pointer items-center gap-2 rounded-(--radius-sm) px-2.5 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${cat === c ? "bg-surface-hover font-medium" : "hover:bg-surface"}`}
              >
                <span className="min-w-0 flex-1 truncate">{c === "all" ? "Alle problemen" : categoryLabel[c]}</span>
                {l.length > 0 && <Badge tone={l.some((i) => i.severity === "error") ? "error" : "warning"}>{l.length}</Badge>}
              </button>
            );
          })}
        </nav>
        <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-3">
          <Card title={cat === "all" ? "Alle problemen" : categoryLabel[cat]} detail={list.length ? `${list.length} ${list.length === 1 ? "probleem" : "problemen"}` : "alles in orde"}>
            {list.length ? <IssueRows issues={list} onOpen={onOpen} showCategory={cat === "all"} /> : <PanelState title="Geen problemen in deze categorie" />}
          </Card>
          {passed.length > 0 && (
            <Card title="In orde">
              <ul className="m-0 flex list-none flex-col gap-1 px-4 py-2.5">
                {passed.map((p) => (
                  <li key={p.text}>
                    <Mark state="ok">{p.text}</Mark>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

const kindLabel = { search: "Zoeken", user: "Op verzoek", training: "Training" } as const;

function Ai({ r }: { r: FindabilityReport }) {
  const ok = r.pages.filter((p) => p.state === "ok");
  const search = r.bots.filter((b) => b.kind !== "training");
  const has = (p: FindPage, id: string) => p.rules.find((x) => x.id === id || x.id.startsWith(`${id}-`));
  const articles = ok.filter((p) => has(p, "ai-author"));
  const faqs = ok.filter((p) => has(p, "ai-faq"));
  const withSchema = ok.filter((p) => p.schema.length).length;
  const home = r.pages.find((p) => p.path === "/");
  const signals: [string, string, boolean][] = [
    ["llms.txt", r.llms.found ? `${r.llms.linked} van ${ok.length} pagina's` : "ontbreekt", r.llms.found],
    ["Organization-schema", home?.schema.includes("Organization") ? "op de homepage" : "niet op de homepage", !!home?.schema.includes("Organization")],
    ["Article-schema", articles.length ? `${articles.filter((p) => p.schema.some((s) => /Article|BlogPosting/.test(s))).length} van ${articles.length} artikelen` : "geen artikelen gevonden", articles.every((p) => p.schema.some((s) => /Article|BlogPosting/.test(s)))],
    ["FAQPage-schema", faqs.length ? `${faqs.filter((p) => p.schema.includes("FAQPage")).length} van ${faqs.length} vraagpagina's` : "geen vraagpagina's", faqs.every((p) => p.schema.includes("FAQPage"))],
    ["Auteur en datum", articles.length ? `${articles.filter((p) => has(p, "ai-author")?.state === "ok").length} van ${articles.length} artikelen` : "geen artikelen gevonden", articles.every((p) => has(p, "ai-author")?.state === "ok")],
  ];
  return (
    <>
      <Tiles
        tiles={[
          { label: "AI-zoekcrawlers", value: `${search.filter((b) => b.allowed).length} van ${search.length}`, sub: "toegestaan in robots.txt", tone: search.every((b) => b.allowed) ? "text-live-fg" : "text-warning-fg" },
          { label: "llms.txt", value: r.llms.found ? "Gevonden" : "Ontbreekt", sub: r.llms.found ? `linkt ${r.llms.linked} van ${ok.length} pagina's` : "optioneel", tone: r.llms.found ? "text-live-fg" : "" },
          { label: "Gestructureerde data", value: `${withSchema} van ${ok.length}`, sub: "pagina's met JSON-LD" },
          { label: "GEO", value: r.geo !== undefined ? `${r.geo} / 100` : "–", sub: "gemiddeld over de pagina's", tone: scoreTone(r.geo) },
        ]}
      />
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-[1_1_320px]">
          <Card title="AI-crawlers" detail={<span className={mono}>robots.txt</span>}>
            <ul className="m-0 list-none p-0">
              {r.bots.map((b) => (
                <li key={b.name} className="flex items-center gap-3 border-t border-line px-4 py-2 first:border-t-0">
                  <div className="min-w-0 flex-1">
                    <div className={`text-(length:--text-sm) font-medium ${mono}`}>{b.name}</div>
                    <div className="text-(length:--text-sm) text-fg-2">
                      {b.org} · {kindLabel[b.kind]}
                    </div>
                  </div>
                  <Badge tone={b.allowed ? (b.kind === "training" ? "neutral" : "live") : b.kind === "training" ? "neutral" : "error"}>{b.allowed ? "Toegestaan" : "Geblokkeerd"}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-3">
          <Card title="Signalen voor AI">
            <ul className="m-0 list-none p-0">
              {signals.map(([name, sub, good]) => (
                <li key={name} className="flex items-center gap-3 border-t border-line px-4 py-2 first:border-t-0">
                  <Mark state={good ? "ok" : "warning"}>
                    <span className="text-fg">{name}</span>
                  </Mark>
                  <span className="ml-auto text-(length:--text-sm) text-fg-2">{sub}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Panel title="Genoemd in AI-antwoorden">
            <PanelState title="Nog niet gekoppeld" text="Citaties komen uit Bing Webmaster Tools; testvragen aan ChatGPT, Gemini, Perplexity en Claude volgen later." />
          </Panel>
        </div>
      </div>
    </>
  );
}

const MAX_SITES = 5; // the sidecar checks this too (plan 0025)
const hostOf = (site: string) => new URL(site).host;
const bare = (site: string) => new URL(site).hostname.replace(/^www\./, "");
// What a user typed as a site's origin, or undefined; the sidecar has the last word.
const originOf = (input: string) => {
  const s = input.trim();
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url.origin : undefined;
  } catch {
    return undefined;
  }
};

// Sites en bronnen (board Vindbaarheid): add and remove the addresses Vindbaarheid checks.
function SitesDialog({ isOpen, initial, onClose, onSaved }: { isOpen: boolean; initial: string[]; onClose: () => void; onSaved: (d: FindabilityOverview) => void }) {
  const [sites, setSites] = useState(initial);
  const [input, setInput] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => void (isOpen && (setSites(initial), setInput(""), setProblem(undefined))), [isOpen]);

  const add = (e: FormEvent) => {
    e.preventDefault();
    const site = originOf(input);
    if (!site) return setProblem(`${input.trim()} is geen adres van een site`);
    if (sites.some((s) => bare(s) === bare(site))) return setProblem(`${hostOf(site)} staat er al`);
    setSites([...sites, site]);
    setInput("");
    setProblem(undefined);
  };
  const save = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      onSaved(await call<FindabilityOverview>("findability.sites", { sites }));
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const full = sites.length >= MAX_SITES;

  return (
    <Dialog title="Sites" isOpen={isOpen} isBusy={busy} onClose={onClose}>
      <ul className="m-0 mt-3 list-none border-t border-line p-0">
        {sites.map((s) => (
          <li key={s} className="flex items-center gap-2 border-b border-line py-2">
            <span className={`min-w-0 flex-1 truncate ${mono}`}>{s}</span>
            <Button variant="ghost" isDisabled={busy} onPress={() => setSites(sites.filter((x) => x !== s))}>
              Verwijderen
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-3 flex items-center gap-2">
        <label htmlFor="site-input" className="sr-only">
          Site
        </label>
        <input
          id="site-input"
          value={input}
          disabled={full || busy}
          onChange={(e) => setInput(e.target.value)}
          placeholder={full ? `Hoogstens ${MAX_SITES} sites` : "https://voorbeeld.nl"}
          spellCheck={false}
          autoCapitalize="off"
          className={`h-(--size-button) min-w-0 flex-1 rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4 disabled:bg-surface ${mono}`}
        />
        <Button type="submit" isDisabled={full || busy || !input.trim()}>
          Toevoegen
        </Button>
      </form>
      <div className="mt-1.5 text-(length:--text-sm) text-fg-2 tabular-nums">
        {sites.length} van {MAX_SITES}
      </div>
      {problem && (
        <div role="alert" className="mt-2 text-(length:--text-sm) text-error-fg">
          {problem}
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2 border-t border-line pt-3.5">
        <Button isDisabled={busy} onPress={onClose}>
          Annuleren
        </Button>
        <Button variant="primary" isDisabled={busy || !sites.length} onPress={save}>
          {busy ? "Opslaan…" : "Opslaan"}
        </Button>
      </div>
    </Dialog>
  );
}

export function FindabilityPage({ project, onChange, onNavigate }: { project: Project; onChange: () => void; onNavigate: (page: string) => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [crawling, setCrawling] = useState<ReadonlySet<string>>(new Set()); // sites being crawled
  const [failed, setFailed] = useState<string>(); // shown in the top bar, or in the state when there is no report
  const [tab, setTab] = useState<Tab>("overview");
  const [editing, setEditing] = useState(false);
  const shown = useRef<string | undefined>(undefined); // answers for a site that is no longer shown are dropped
  const custom = useRef(false); // a saved list is shown: a result of the automatic choice no longer applies
  const running = useRef(new Set<string>()); // one crawl per site at a time

  // speed: only from a click; the automatic crawl sends nothing to PageSpeed Insights (plan 0020).
  const crawl = async (d: FindabilityOverview, speed: boolean) => {
    const site = d.site;
    if (!site || running.current.has(site)) return;
    running.current.add(site);
    setCrawling(new Set(running.current));
    setFailed(undefined);
    try {
      const data = await call<FindabilityOverview>("findability.check", { speed, ...(d.custom ? { site } : {}) });
      if (shown.current === site && (d.custom || !custom.current)) {
        shown.current = data.site;
        setLoad({ state: "ready", data });
      }
      onChange(); // the issue list and its badge
    } catch (e) {
      if (shown.current === site && (d.custom || !custom.current)) setFailed(`Crawlen mislukt: ${(e as Error).message}`);
    } finally {
      running.current.delete(site);
      setCrawling(new Set(running.current));
    }
  };
  const show = (data: FindabilityOverview) => {
    shown.current = data.site;
    custom.current = data.custom;
    setFailed(undefined);
    setLoad({ state: "ready", data });
    if (isStale(data)) crawl(data, false);
  };
  const fetch = async (site?: string) => {
    shown.current = site;
    try {
      const data = await call<FindabilityOverview | null>("findability.get", site ? { site } : {});
      if (data && (shown.current === site || site === undefined)) show(data);
    } catch (e) {
      setLoad({ state: "error", message: (e as Error).message });
    }
  };
  useEffect(() => void fetch(), []);

  const d = load.state === "ready" ? load.data : undefined;
  const r = d?.report && d.report.site === d.site ? d.report : undefined;
  const host = d?.site ? hostOf(d.site) : "";
  const busy = !!d?.site && crawling.has(d.site);
  const onOpen = (file: string) => void openFile(project.path, file).catch((e) => setFailed(String(e)));
  const many = (d?.sites.length ?? 0) > 1;

  return (
    <>
      <TopBar crumbs={[project.name, "Vindbaarheid"]} detail={r ? (failed ?? `${pagesText(r.pages.length)} · gecrawld ${ago(r.checkedAt)}`) : undefined}>
        {d && many && d.site && (d.sites.length <= 3 ? (
          <Segmented label="Site" value={d.site} onChange={(s) => fetch(s)} options={d.sites.map((s) => ({ id: s, label: hostOf(s) }))} />
        ) : (
          <label className="flex items-center">
            <span className="sr-only">Site</span>
            <select
              value={d.site}
              onChange={(e) => fetch(e.target.value)}
              className={`h-(--size-button) rounded-full border-0 bg-bg px-3 text-(length:--text-ui) font-medium text-fg shadow-[0_0_0_1px_var(--color-line)] outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${mono}`}
            >
              {d.sites.map((s) => (
                <option key={s} value={s}>
                  {hostOf(s)}
                </option>
              ))}
            </select>
          </label>
        ))}
        {d && <Button onPress={() => setEditing(true)}>Sites</Button>}
        {d?.site && (
          <Button isDisabled={busy} onPress={() => crawl(d, true)}>
            {busy ? "Crawlen…" : "Opnieuw crawlen"}
          </Button>
        )}
      </TopBar>
      {d && (
        <SitesDialog
          isOpen={editing}
          initial={d.sites}
          onClose={() => setEditing(false)}
          onSaved={(data) => (setEditing(false), show(data), onChange())}
        />
      )}
      {load.state === "loading" ? (
        <Panel title="Vindbaarheid">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" || !d ? (
        <Panel title="Vindbaarheid">
          <PanelState error title="Vindbaarheid kon niet worden gelezen" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), fetch())}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : !d.site ? (
        <Panel title="Vindbaarheid">
          <PanelState title="Nog geen adres van de site" text="Rigora leest de live site. Kies de sites hier, of voeg het domein toe op Domeinen of het productie-adres op Hosting.">
            <Button variant="primary" onPress={() => setEditing(true)}>
              Sites kiezen
            </Button>
            <Button onPress={() => onNavigate("domains")}>Naar Domeinen</Button>
          </PanelState>
        </Panel>
      ) : !r ? (
        <Panel title="Vindbaarheid">
          {busy ? (
            <PanelSkeleton />
          ) : (
            <PanelState error={!!failed} title={failed ? "Crawlen mislukt" : "Nog niet gecrawld"} text={failed?.replace(/^Crawlen mislukt: /, "")}>
              <Button variant="primary" onPress={() => crawl(d, true)}>
                {failed ? "Opnieuw" : "Crawlen"}
              </Button>
            </PanelState>
          )}
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <div className="flex flex-wrap items-center gap-3">
            <Segmented
              label="Weergave"
              value={tab}
              onChange={setTab}
              options={[
                { id: "overview", label: "Overzicht" },
                { id: "pages", label: "Pagina's" },
                { id: "tech", label: "Techniek" },
                { id: "ai", label: "AI-zichtbaarheid" },
              ]}
            />
            {!many && <span className={`text-(length:--text-sm) text-fg-2 ${mono}`}>{host}</span>}
          </div>
          {tab === "overview" ? <Overview r={r} onOpen={onOpen} /> : tab === "pages" ? <Pages key={r.site} r={r} host={host} onOpen={onOpen} /> : tab === "tech" ? <Tech r={r} onOpen={onOpen} /> : <Ai r={r} />}
        </div>
      )}
    </>
  );
}
