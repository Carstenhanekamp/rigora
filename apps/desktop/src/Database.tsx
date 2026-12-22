import { payloadKeyName } from "@rigora/mcp/blog-key";
import { cellText } from "@rigora/mcp/content-fields";
import type { Content, ContentPage, ContentTarget, DataModel, DataTable, Field, FieldChange, IndexStatus, Policy, Project } from "@rigora/protocol";
import { Button, ErrorLine, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { Fragment, useEffect, useRef, useState } from "react";
import type { Secret } from "./Blog.tsx";
import { openFile } from "./editor.ts";
import type { GitLoad } from "./Git.tsx";
import { placeOf, remember, storedLogin, type Target, targetLabel } from "./payloadPlace.ts";
import { call } from "./sidecar.ts";

type Load = { state: "loading" } | { state: "ready"; model: DataModel } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";

// Diagram geometry, as on the board: cards of 170 px, 18 px per field.
const W = 170;
const GAP = 49;
const HEAD = 30;
const ROW = 18;
const MAX_FIELDS = 12;
const PAD = 16;
const ALL_LINES = 12; // up to this many tables the overview shows every line (decision 0111)
const MAX_MATCHES = 10;

// Live counts and sample rows come from Payload's REST API with the Content screen's login (plan 0041). Counts are
// kept a minute per place, so switching screens or places does not ask Payload again.
type Live = { t: Target; secret?: Secret; content?: Content; error?: string }; // content undefined: loading
const counted = new Map<string, { at: number; content: Content }>();
const COUNT_MS = 60_000;
const num = (n: number) => n.toLocaleString("en-GB");
const moved = (e: unknown) => /adres van Payload is gewijzigd|Payload address has changed/.test((e as Error).message);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

const kindLabel = { collection: "Collection", global: "Global", model: "Model", table: "Table" } as const;
const sourceLabel = { payload: "", prisma: " · Prisma", supabase: " · Supabase" } as const;
const changeText = (c: FieldChange, ref: string) => (c.access && c.change === "type" && c.here === c.there ? `other condition on ${ref}` : c.change === "only-here" ? "only here" : c.change === "only-there" ? `only on ${ref}` : `${c.here} here, ${c.there} on ${ref}`);
function rules(f: Field): string {
  const parts = [f.relationTo ? `relation → ${f.relationTo.join(", ")}` : f.options ? f.options.join(" · ") : f.type];
  if (f.list) parts.push("list");
  if (f.unique) parts.push("unique");
  if (f.required) parts.push("required");
  return parts.join(" · ");
}
const promptFor = (project: string, t: DataTable) =>
  [
    `I want to change ${kindLabel[t.kind].toLowerCase()} ${t.name} in ${project} (${t.file}).`,
    `Fields now: ${t.fields.map((f) => `${f.name} (${rules(f)})`).join(", ") || "none"}.`,
    `${t.source === "supabase" ? "Change only the code, with a new migration in supabase/migrations; never edit an existing one, and keep row level security on" : "Change only the code (the schema and, if the project uses them, a migration)"}; do not touch the database itself. Use rigora_get_db_schema (table: "${t.name}") for the details. What I want to change:`,
  ].join("\n");
const shortType = (f: Field) => (f.relationTo ? `→ ${f.relationTo[0]}${f.relationTo.length > 1 ? " …" : ""}` : f.type);

// The names that match a search, the best one first: the name itself, then names that start with it.
export function matchTables(tables: DataTable[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rank = (name: string) => (name === q ? 0 : name.startsWith(q) ? 1 : 2);
  return tables
    .map((t) => t.name)
    .filter((n) => n.toLowerCase().includes(q))
    .sort((a, b) => rank(a.toLowerCase()) - rank(b.toLowerCase()));
}

// The other tables that a table points to, and that point to it.
export function relationsOf(tables: DataTable[], name: string): { to: string[]; by: string[] } {
  const targets = (t?: DataTable) => new Set(t?.fields.flatMap((f) => f.relationTo ?? []));
  const to = targets(tables.find((t) => t.name === name));
  const others = tables.filter((t) => t.name !== name);
  return { to: others.filter((t) => to.has(t.name)).map((t) => t.name), by: others.filter((t) => targets(t).has(name)).map((t) => t.name) };
}

type Side = "to" | "by"; // in the focus view: left or right of the table in the middle
type Box = { t: DataTable; x: number; y: number; w: number; h: number; fields: Field[]; more: number; there: boolean; side?: Side };
type Line = { d: string; from: string; to: string };
type Item = { t: DataTable; there: boolean };

// Fields that exist only on the other branch are shown in the card too, after its own.
const cardFields = (t: DataTable, changes: Record<string, FieldChange[]>): Field[] => [
  ...t.fields,
  ...(changes[t.name] ?? []).filter((x) => x.change === "only-there" && !x.access).map((x): Field => ({ name: x.field, type: x.there ?? "" })),
];

function layout(all: Item[], changes: Record<string, FieldChange[]>): { boxes: Box[]; lines: Line[]; width: number; height: number } {
  const cols = all.length > 9 ? 4 : Math.max(1, Math.min(3, all.length));
  const boxes: Box[] = [];
  let y = PAD;
  for (let i = 0; i < all.length; i += cols) {
    const row = all.slice(i, i + cols).map(({ t, there }, c) => {
      const list = cardFields(t, changes);
      const fields = list.slice(0, MAX_FIELDS);
      const more = list.length - fields.length;
      return { t, there, x: PAD + c * (W + GAP), y, w: W, fields, more, h: HEAD + (fields.length + (more ? 1 : 0)) * ROW + 8 };
    });
    boxes.push(...row);
    y += Math.max(...row.map((b) => b.h)) + 40;
  }
  const byName = new Map(boxes.map((b) => [b.t.name, b]));
  const lines = boxes.flatMap((b) =>
    // A field that does not fit in the card starts at its "+ n more" row.
    b.t.fields.flatMap((f, i) => (f.relationTo ?? []).flatMap((r): Line[] => (byName.has(r) ? [{ d: edge(b, Math.min(i, b.fields.length), byName.get(r)!), from: b.t.name, to: r }] : []))),
  );
  return { boxes, lines, width: PAD * 2 + cols * W + (cols - 1) * GAP, height: y - 40 + PAD };
}

// The focus view: one table with all its fields, the tables it points to on the left, and the ones that use it, with the fields that do, on the right.
const FOCUS_W = 220;
const FOCUS_GAP = 84;
const FOCUS_TOP = PAD + 24; // room for the headings
const columnX = (i: number) => PAD + i * (FOCUS_W + FOCUS_GAP);
function focusLayout(item: Item, all: Item[], changes: Record<string, FieldChange[]>): ReturnType<typeof layout> {
  const name = item.t.name;
  const near = relationsOf(all.map((x) => x.t), name);
  const box = (x: Item, col: number, y: number, fields: Field[], side?: Side): Box => ({ ...x, x: columnX(col), y, w: FOCUS_W, h: HEAD + (fields.length ? fields.length * ROW + 8 : 0), fields, more: 0, side });
  const mid = box(item, 1, FOCUS_TOP, cardFields(item.t, changes));
  const column = (names: string[], col: number, side: Side) => {
    let y = FOCUS_TOP;
    return all
      .filter((x) => names.includes(x.t.name))
      .map((x) => {
        const b = box(x, col, y, side === "to" ? [] : x.t.fields.filter((f) => f.relationTo?.includes(name)), side);
        y += b.h + 12;
        return b;
      });
  };
  const left = column(near.to, 0, "to");
  const right = column(near.by, 2, "by");
  const row = (b: Box, i: number) => b.y + HEAD + i * ROW + ROW / 2;
  const curve = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;
  // On the left every line has its own end, so curves keep them apart. On the right all end at this table, so they share one trunk.
  const lines = [
    ...left.flatMap((b) => mid.fields.flatMap((f, i): Line[] => (f.relationTo?.includes(b.t.name) ? [{ d: curve(mid.x, row(mid, i), b.x + b.w, b.y + HEAD / 2), from: name, to: b.t.name }] : []))),
    ...right.flatMap((b) => b.fields.map((_, i): Line => ({ d: `M${b.x} ${row(b, i)}H${b.x - FOCUS_GAP / 2}V${mid.y + HEAD / 2}H${mid.x + mid.w}`, from: b.t.name, to: name }))),
  ];
  const boxes = [mid, ...left, ...right];
  return { boxes, lines, width: columnX(2) + FOCUS_W + PAD, height: Math.max(...boxes.map((b) => b.y + b.h)) + PAD };
}

// An elbow from the field's row to the side of the target's header, through the gap next to the source.
// shortcut: a line to a table two columns away runs behind the card between them; route around cards if users miss lines.
function edge(from: Box, index: number, to: Box): string {
  const y1 = from.y + HEAD + index * ROW + ROW / 2;
  const y2 = to.y + HEAD / 2;
  if (to.x < from.x) {
    const gx = from.x - GAP / 2;
    return `M${from.x} ${y1}H${gx}V${y2}H${to.x + W}`;
  }
  const gx = from.x + W + GAP / 2;
  return to.x > from.x ? `M${from.x + W} ${y1}H${gx}V${y2}H${to.x}` : `M${from.x + W} ${y1}H${gx}V${y2}H${to.x + W}`;
}

// Board Database (3.2): the data model from Payload, Prisma and Supabase migrations, read only, and what differs from another branch.
export function DatabasePage({ project, index, git, onLogin }: { project: Project; index?: IndexStatus; git: GitLoad; onLogin: () => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [compare, setCompare] = useState("");
  const [comparing, setComparing] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<string>(); // the table in the middle of the focus view; a search picks one itself
  const [hover, setHover] = useState<string>();
  const scroller = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const ticket = useRef(0);
  const [targets, setTargets] = useState<Target[]>();
  const [target, setTarget] = useState<ContentTarget>(placeOf(project));
  const [live, setLive] = useState<Live>();
  const [sample, setSample] = useState<{ table: string; rows: { state: "loading" } | { state: "ready"; page: ContentPage } | { state: "error"; message: string } }>();
  const tickets = useRef({ live: 0, sample: 0 });
  // After a project switch the sidecar answers for the new project: drop what was still on its way.
  useEffect(() => () => void (tickets.current.live++, tickets.current.sample++), []);

  const fetch = async (ref = compare) => {
    const mine = ++ticket.current; // only the last answer counts when the branch changes quickly
    setComparing(!!ref);
    setFailed(undefined);
    try {
      const model = await call<DataModel | null>("database.get", { compare: ref });
      if (mine !== ticket.current) return;
      if (model) setLoad({ state: "ready", model });
      else setLoad({ state: "error", message: "The project index is not ready yet." });
    } catch (e) {
      if (mine !== ticket.current) return;
      if (load.state === "ready" && ref) {
        // Back to this checkout alone, so no differences with an older branch stay on screen.
        setCompare("");
        await fetch("");
        setFailed((e as Error).message);
      } else setLoad({ state: "error", message: (e as Error).message });
    } finally {
      if (mine === ticket.current) setComparing(false);
    }
  };
  const indexedAt = index?.state === "ready" ? index.summary.indexedAt : undefined;
  useEffect(() => {
    if (index?.state === "error") setLoad({ state: "error", message: index.message });
    else if (indexedAt) fetch();
  }, [indexedAt, index?.state]);

  // Counts never hold up the diagram: they are asked once the model from the code is on screen.
  const fetchLive = async (t: Target) => {
    const mine = ++tickets.current.live;
    setLive({ t });
    const { secret } = await storedLogin(project, t); // none for a hosted address not trusted yet: Inloggen leads to Content
    if (mine !== tickets.current.live) return;
    if (!secret) return setLive({ t, content: { state: "login", url: t.url } });
    const key = await payloadKeyName(JSON.stringify([project.path, t.id, t.url, secret])); // a hash: another login is asked again
    const hit = counted.get(key);
    if (mine !== tickets.current.live) return;
    if (hit && Date.now() - hit.at < COUNT_MS) return setLive({ t, secret, content: hit.content });
    try {
      // The address goes along, so the sidecar refuses when Hosting now names another (decision 0036).
      const content = await call<Content | null>("content.get", { target: t.id, url: t.url, secret });
      if (mine !== tickets.current.live || !content) return;
      if (content.state === "ready") counted.set(key, { at: Date.now(), content });
      setLive({ t, secret, content });
    } catch (e) {
      if (mine !== tickets.current.live) return;
      if (moved(e)) return void startLive(); // asks the login for the new address
      setLive({ t, error: (e as Error).message });
    }
  };
  const startLive = () =>
    call<Target[]>("content.targets").then(
      (list) => {
        setTargets(list);
        const t = list.find((x) => x.id === target) ?? list[0];
        setTarget(remember(project, t.id));
        fetchLive(t);
      },
      () => setTargets([]),
    );
  const choose = (id: ContentTarget) => {
    const t = targets?.find((x) => x.id === id);
    if (t) (setTarget(remember(project, id)), fetchLive(t));
  };

  const model = load.state === "ready" ? load.model : undefined;
  const diff = model?.compare;
  const changes: Record<string, FieldChange[]> = Object.assign(Object.create(null), diff?.changes); // a table can be called "constructor"
  const branches = git.state === "ready" ? (git.git?.branches.filter((b) => !b.remote).map((b) => b.name) ?? []) : [];
  const all: Item[] = [...(model?.tables ?? []).map((t) => ({ t, there: false })), ...(diff?.onlyThere ?? []).map((t) => ({ t, there: true }))];
  const tables = all.map((x) => x.t);
  const large = all.length > ALL_LINES;
  const hits = matchTables(tables, query);
  const wanted = query.trim() || large ? (tables.some((t) => t.name === focus) ? focus : hits[0]) : undefined;
  const focused = all.find((x) => x.t.name === wanted);
  const { boxes, lines, width, height } = focused ? focusLayout(focused, all, changes) : layout(all, changes);
  const current = focused ? boxes[0] : (boxes.find((b) => b.t.name === selected) ?? boxes[0]);
  const relations = current && relationsOf(tables, current.t.name);
  const near = large && !focused && hover ? relationsOf(tables, hover) : undefined;
  const hot = hover ?? (large || focused ? undefined : current?.t.name);
  const isHot = (l: Line) => l.from === hot || l.to === hot; // drawn last, on top of the others
  const pick = (name: string) => (setSelected(name), setFocus(large || query.trim() ? name : undefined), setHover(undefined));
  const search = (text: string) => (setQuery(text), setFocus(undefined), setHover(undefined));
  const showAll = () => (setSelected(current?.t.name), search(""));
  // Another table in the middle starts at the top; back in the overview the same table is in view. Keyboard focus follows when its button is gone.
  useEffect(() => {
    if (!scroller.current || !(focused || selected)) return;
    const card = scroller.current.querySelector<HTMLElement>("[data-table][aria-pressed=true]");
    if (focused) scroller.current.scrollTop = 0;
    else card?.scrollIntoView({ block: "nearest" });
    if (document.activeElement === document.body) card?.focus({ preventScroll: true });
  }, [focused?.t.name, selected]);
  const n = model?.tables.length ?? 0;
  const payload = !!n && model!.tables.every((t) => t.source === "payload");
  const detail = model && `${n} ${payload ? (n === 1 ? "collection" : "collections") : n === 1 ? "table" : "tables"} · read only`;
  const here = git.state === "ready" ? git.git?.branches.find((b) => b.current)?.name : undefined;
  const changeOf = (table: string, field: string) => changes[table]?.find((c) => c.field === field && !c.access);

  const hasPayload = !!model?.tables.some((t) => t.source === "payload" && t.kind === "collection");
  useEffect(() => {
    if (hasPayload) startLive();
  }, [hasPayload]);
  const liveCols = live?.content?.state === "ready" ? new Map(live.content.collections.map((c) => [c.slug, c])) : undefined;
  const liveOf = (b: Box) => (b.t.source === "payload" && !b.there ? liveCols?.get(b.t.name) : undefined);
  const col = current && !current.t.auth ? liveOf(current) : undefined;
  // Five rows of the selected collection; never of an auth collection (the sidecar refuses those too).
  useEffect(() => {
    const mine = ++tickets.current.sample; // also when there is nothing to ask: a late answer from the old place is dropped
    if (!col || !live?.secret) return setSample(undefined);
    const table = col.slug;
    setSample({ table, rows: { state: "loading" } });
    call<ContentPage>("content.sample", { target: live.t.id, url: live.t.url, secret: live.secret, collection: table }).then(
      (page) => mine === tickets.current.sample && setSample({ table, rows: { state: "ready", page } }),
      (e) => {
        if (mine !== tickets.current.sample) return;
        if (moved(e)) return void startLive();
        setSample({ table, rows: { state: "error", message: (e as Error).message } });
      },
    );
  }, [col?.slug, live]);
  const rowsOf = (n: number) => `${num(n)} ${n === 1 ? "row" : "rows"}`;
  const liveTable = current && current.t.source === "payload" && current.t.kind === "collection" && !current.there;

  return (
    <>
      <TopBar crumbs={[project.name, "Database"]} detail={detail}>
        {hasPayload && targets && targets.length > 1 && <Segmented label="Environment" value={target} onChange={choose} options={targets.map((t) => ({ id: t.id, label: targetLabel[t.id] }))} />}
        {model && model.tables.length > 0 && (
          <input
            type="search"
            aria-label="Find table"
            placeholder="Find table"
            value={query}
            onChange={(e) => search(e.target.value)}
            className="h-(--size-button) w-40 rounded-full border-0 bg-bg px-3 text-(length:--text-ui) text-fg shadow-[0_0_0_1px_var(--color-line)] outline-none focus-visible:ring-2 focus-visible:ring-accent-4"
          />
        )}
        {model && model.tables.length > 0 && (
          <label className="flex items-center gap-2 text-fg-2">
            <span className="sr-only sm:not-sr-only">Compare with</span>
            <select
              value={compare}
              disabled={comparing}
              onChange={(e) => (setCompare(e.target.value), fetch(e.target.value))}
              className="h-(--size-button) rounded-full border-0 bg-bg px-3 text-(length:--text-ui) font-medium text-fg shadow-[0_0_0_1px_var(--color-line)] outline-none focus-visible:ring-2 focus-visible:ring-accent-4"
            >
              <option value="">No branch</option>
              {branches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </label>
        )}
      </TopBar>
      {load.state === "loading" ? (
        <Panel title="Database">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" || !model ? (
        <Panel title="Database">
          <PanelState error title="The data model could not be read" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), fetch(""))}>Try again</Button>
          </PanelState>
        </Panel>
      ) : !boxes.length || (query.trim() && !focused) ? (
        <Panel title="Database">
          {boxes.length ? (
            <PanelState title={`No table matches “${query.trim()}”`}>
              <Button onPress={showAll}>Show all tables</Button>
            </PanelState>
          ) : (
            <PanelState title="No data model found" text="Rigora reads Payload collections, Prisma schemas (prisma/schema.prisma) and Supabase migrations (supabase/migrations). Add one and the diagram shows here." />
          )}
        </Panel>
      ) : (
        <div ref={scroller} className="flex min-h-0 flex-1 flex-wrap content-start items-start gap-3 overflow-y-auto">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
            {failed && <ErrorLine>{failed}</ErrorLine>}
            {comparing && <div className="text-(length:--text-sm) text-fg-2">Comparing…</div>}
            {focused && (
              <div className="flex flex-wrap items-center gap-2">
                <Button onPress={showAll}>All tables</Button>
                {hits.length > 1 && (
                  <>
                    <span className="ml-1 text-(length:--text-sm) text-fg-2">Matches</span>
                    {hits.slice(0, MAX_MATCHES).map((h) => (
                      <TableLink key={h} name={h} current={h === focused.t.name} onPick={pick} />
                    ))}
                    {hits.length > MAX_MATCHES && <span className="text-(length:--text-sm) text-fg-2">+ {hits.length - MAX_MATCHES} more</span>}
                  </>
                )}
              </div>
            )}
            <section
              aria-label="Data model"
              className="overflow-x-auto rounded-(--radius-md) border border-line bg-surface bg-[radial-gradient(var(--color-line)_1px,transparent_1px)] bg-size-[16px_16px] py-2"
            >
              <div className="relative mx-auto" style={{ width, height }}>
                <svg aria-hidden="true" width={width} height={height} className="absolute inset-0" fill="none" strokeWidth="1.5">
                  {[...lines.filter((l) => !isHot(l)), ...lines.filter(isHot)].map((l, i) => {
                    const on = isHot(l);
                    return (on || focused || !large) && <path key={i} d={l.d} className={on ? "stroke-fg" : focused ? "stroke-fg-3" : "stroke-fg-3 opacity-50"} />;
                  })}
                </svg>
                {focused &&
                  (["to", "by"] as const).map(
                    (side) =>
                      boxes.some((b) => b.side === side) && (
                        <div key={side} className="absolute text-(length:--text-sm) font-medium text-fg-2" style={{ left: columnX(side === "to" ? 0 : 2), top: PAD - 4 }}>
                          {sideLabel[side]}
                        </div>
                      ),
                  )}
                {boxes.map((b) => {
                  const on = b === current;
                  const faded = near && b.t.name !== hover && !near.to.includes(b.t.name) && !near.by.includes(b.t.name);
                  const tableChanged = b.there || diff?.onlyHere.includes(b.t.name) || !!changes[b.t.name];
                  return (
                    <button
                      key={`${b.t.source}:${b.t.name}:${b.side ?? ""}`}
                      type="button"
                      data-table={b.t.name}
                      aria-pressed={on}
                      onClick={() => pick(b.t.name)}
                      onPointerEnter={() => setHover(b.t.name)}
                      onPointerLeave={() => setHover(undefined)}
                      onFocus={() => setHover(b.t.name)}
                      onBlur={() => setHover(undefined)}
                      className={`absolute overflow-hidden *:transition-opacity *:duration-150 ${faded ? "*:opacity-35" : ""} rounded-(--radius-md) bg-bg text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${on ? "shadow-[0_0_0_1.5px_var(--color-accent-6)]" : b.there ? "border border-dashed border-warning-fg" : "border border-line"}`}
                      style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
                    >
                      <span className="flex h-7.5 items-center justify-between gap-2 border-b border-line px-2.5 font-semibold">
                        <span className="truncate">{b.t.name}</span>
                        {tableChanged ? (
                          <span className="text-(length:--text-xs) font-normal text-warning-fg">{b.there ? `on ${diff?.ref}` : diff?.onlyHere.includes(b.t.name) ? "new" : "changed"}</span>
                        ) : b.t.rls === false && !b.t.name.includes(".") ? (
                          <span className="shrink-0 text-(length:--text-xs) font-normal text-warning-fg">RLS off</span>
                        ) : (
                          liveOf(b)?.count !== undefined && <span className="text-(length:--text-xs) font-normal text-fg-2 tabular-nums">{num(liveOf(b)!.count!)}</span>
                        )}
                      </span>
                      <span className={`block px-2.5 pb-2 text-(length:--text-xs) ${mono}`}>
                        {b.fields.map((f) => (
                          <span key={f.name} className="flex h-4.5 items-center justify-between gap-1.5">
                            <span className={`truncate ${changeOf(b.t.name, f.name) || b.there ? "text-warning-fg" : ""}`}>{f.name}</span>
                            <span className="truncate text-fg-2">{shortType(f)}</span>
                          </span>
                        ))}
                        {b.more > 0 && <span className="flex h-4.5 items-center font-(family-name:--font-sans) text-fg-2">+ {b.more} more</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {current && (
            <aside aria-label={current.t.name} className={`${card} flex max-w-[300px] min-w-0 flex-[1_1_260px] flex-col gap-3 p-4`}>
              <div>
                <div className="text-(length:--text-sm) font-medium text-fg-2">
                  {kindLabel[current.t.kind]}
                  {sourceLabel[current.t.source]}
                </div>
                <h2 className="m-0 mt-0.5 text-(length:--text-md) font-semibold">{current.t.name}</h2>
                <div className="text-(length:--text-sm) text-fg-2">
                  <span className={`break-all ${mono}`}>{current.t.file}</span>
                  {liveOf(current)?.count !== undefined && <span className="tabular-nums"> · {rowsOf(liveOf(current)!.count!)}</span>}
                </div>
              </div>
              <ul className="m-0 list-none p-0">
                {current.t.fields.map((f) => {
                  const c = changeOf(current.t.name, f.name);
                  return (
                    <li key={f.name} className="flex flex-wrap justify-between gap-x-2 border-b border-line py-1.5">
                      <span className={`wrap-anywhere ${mono} ${c ? "text-warning-fg" : ""}`}>{f.name}</span>
                      <span className="ml-auto text-right wrap-anywhere text-fg-2">{c && diff ? changeText(c, diff.ref) : rules(f)}</span>
                    </li>
                  );
                })}
                {(changes[current.t.name] ?? [])
                  .filter((c) => c.change === "only-there" && !c.access)
                  .map((c) => (
                    <li key={c.field} className="flex flex-wrap justify-between gap-x-2 border-b border-line py-1.5">
                      <span className={`wrap-anywhere text-warning-fg ${mono}`}>{c.field}</span>
                      <span className="ml-auto text-right wrap-anywhere text-fg-2">{changeText(c, diff!.ref)}</span>
                    </li>
                  ))}
              </ul>
              {(["to", "by"] as const).map(
                (side) =>
                  relations![side].length > 0 && (
                    <section key={side} aria-label={sideLabel[side]} className="flex flex-col gap-1.5">
                      <h3 className="m-0 text-(length:--text-sm) font-medium text-fg-2">
                        {sideLabel[side]} · {relations![side].length}
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {relations![side].map((name) => (
                          <TableLink key={name} name={name} onPick={pick} />
                        ))}
                      </div>
                    </section>
                  ),
              )}
              {current.t.policies && <AccessRules table={current.t} policies={current.t.policies} changes={(changes[current.t.name] ?? []).filter((c) => c.access)} compareWith={diff?.ref} />}
              {diff && (current.there || changes[current.t.name] || diff.onlyHere.includes(current.t.name)) && (
                <div className="rounded-(--radius-sm) bg-warning-bg px-3 py-2.5 text-warning-fg">
                  <span className="font-semibold">Difference with {diff.ref}:</span>{" "}
                  {current.there
                    ? `this table exists only on ${diff.ref}.`
                    : diff.onlyHere.includes(current.t.name)
                      ? `this table does not exist on ${diff.ref}.`
                      : changes[current.t.name].slice(0, 3).map((c, i) => (
                          <Fragment key={c.field}>
                            {i ? ", " : ""}
                            {c.access ? (c.field === "row level security" ? "" : "policy ") : "field "}
                            <span className={c.access ? "" : mono}>{c.field}</span>{" "}
                            {c.access && c.here === c.there ? `has another condition on ${diff.ref}` : c.change === "only-here" ? `exists only on ${here ?? "this branch"}` : c.change === "only-there" ? `exists only on ${diff.ref}` : `is ${c.here} here and ${c.there} on ${diff.ref}`}
                          </Fragment>
                        ))}
                  {!current.there && !diff.onlyHere.includes(current.t.name) && (changes[current.t.name].length > 3 ? ` +${changes[current.t.name].length - 3}.` : ".")}
                </div>
              )}
              {liveTable && live && !current.t.auth && (
                <section aria-label="Sample rows" className="flex flex-col gap-1">
                  <h3 className="m-0 text-(length:--text-sm) font-medium text-fg-2">Sample rows{target === "local" ? "" : ` · ${targetLabel[target].toLowerCase()}`}</h3>
                  {!live.content && !live.error ? (
                    <PanelSkeleton rows={2} />
                  ) : live.error ? (
                    <div className="text-(length:--text-sm) text-fg-2">{live.error}</div>
                  ) : live.content!.state === "login" ? (
                    <div>
                      <Button onPress={onLogin}>Sign in</Button>
                    </div>
                  ) : live.content!.state === "offline" ? (
                    <div className="text-(length:--text-sm) text-fg-2">{target === "local" ? "The dev server is not running." : `${targetLabel[target]} does not answer.`}</div>
                  ) : !col ? null : sample?.table !== col.slug || sample.rows.state === "loading" ? (
                    <PanelSkeleton rows={2} />
                  ) : sample.rows.state === "error" ? (
                    <div className="text-(length:--text-sm) text-fg-2">{sample.rows.message}</div>
                  ) : !sample.rows.page.docs.length ? (
                    <div className="text-(length:--text-sm) text-fg-2">No rows yet.</div>
                  ) : (
                    <ul className="m-0 list-none p-0">
                      {sample.rows.page.docs.map((d) => (
                        <li key={String(d.id)} className="truncate border-b border-line py-1.5">
                          <span className="font-medium">{oneLine(col.title === "id" ? String(d.id) : cellText(undefined, d[col.title])) || "Untitled"}</span>
                          {col.columns.map((f) => (
                            <span key={f.name} className="text-fg-2">
                              {" · "}
                              {oneLine(cellText(f, d[f.name])) || "–"}
                            </span>
                          ))}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
              {!current.there && (
                <div className="flex flex-wrap gap-2">
                  <Button onPress={() => openFile(project.path, current.t.file).catch((e) => setFailed(String(e)))}>Open in editor</Button>
                  <Button
                    variant="primary"
                    onPress={() => navigator.clipboard.writeText(promptFor(project.name, current.t)).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)), () => setFailed("Copy failed."))}
                  >
                    {copied ? "Copied" : "Copy prompt"}
                  </Button>
                </div>
              )}
            </aside>
          )}
        </div>
      )}
    </>
  );
}

const sideLabel: Record<Side, string> = { to: "Points to", by: "Used by" };
const TableLink = ({ name, current, onPick }: { name: string; current?: boolean; onPick: (name: string) => void }) => (
  <button
    type="button"
    aria-current={current || undefined}
    onClick={() => onPick(name)}
    className={`max-w-full cursor-pointer truncate rounded-full border-0 px-2.5 py-1 text-(length:--text-sm) text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${current ? "bg-bg font-medium shadow-[0_0_0_1.5px_var(--color-accent-6)]" : "bg-surface hover:shadow-[0_0_0_1px_var(--color-line)]"}`}
  >
    {name}
  </button>
);

// Row level security of a Supabase table: who may do what, as the migrations say it. No verdict on whether a rule is right.
function AccessRules({ table, policies, changes, compareWith }: { table: DataTable; policies: Policy[]; changes: FieldChange[]; compareWith?: string }) {
  const state =
    table.rls === undefined
      ? "Set by a do block or event trigger in the migrations, which Rigora cannot read."
      : !table.rls
        ? "Row level security is off."
        : policies.length
          ? undefined
          : "No access through the API, only for the server.";
  const changeOf = (name: string) => changes.find((c) => c.field === name);
  return (
    <section aria-label="Access rules" className="flex flex-col gap-1">
      <h3 className="m-0 text-(length:--text-sm) font-medium text-fg-2">Access rules</h3>
      {state && <div className={`text-(length:--text-sm) ${table.rls === false && !table.name.includes(".") ? "text-warning-fg" : "text-fg-2"}`}>{state}</div>}
      <ul className="m-0 list-none p-0">
        {policies.map((p) => {
          const c = changeOf(p.name);
          return (
            <li key={p.name} className="border-b border-line py-1.5">
              <details>
                <summary className="cursor-pointer">
                  <span className={`font-medium wrap-anywhere ${c ? "text-warning-fg" : ""}`}>{p.name}</span>
                  <span className="block text-(length:--text-sm) text-fg-2">
                    {[p.command, p.roles.join(", "), p.restrictive && "restrictive", c && compareWith && changeText(c, compareWith)].filter(Boolean).join(" · ")}
                  </span>
                </summary>
                {(["using", "check"] as const).map(
                  (k) =>
                    p[k] && (
                      <div key={k} className="mt-1.5">
                        <div className="text-(length:--text-sm) text-fg-2">{k === "using" ? "Using" : "With check"}</div>
                        <pre className={`m-0 mt-0.5 rounded-(--radius-sm) bg-surface p-2 text-(length:--text-xs) wrap-anywhere whitespace-pre-wrap ${mono}`}>{p[k]}</pre>
                      </div>
                    ),
                )}
                <div className={`mt-1.5 text-(length:--text-xs) break-all text-fg-2 ${mono}`}>{p.file}</div>
              </details>
            </li>
          );
        })}
        {changes
          .filter((c) => c.change === "only-there")
          .map((c) => (
            <li key={c.field} className="border-b border-line py-1.5">
              <span className="font-medium wrap-anywhere text-warning-fg">{c.field}</span>
              <span className="block text-(length:--text-sm) text-fg-2">
                {c.there} · {changeText(c, compareWith ?? "")}
              </span>
            </li>
          ))}
      </ul>
    </section>
  );
}
