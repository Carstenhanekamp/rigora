import { payloadKeyName } from "@rigora/mcp/blog-key";
import { cellText } from "@rigora/mcp/content-fields";
import type { Content, ContentPage, ContentTarget, DataModel, DataTable, Field, FieldChange, IndexStatus, Project } from "@rigora/protocol";
import { Button, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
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

// Live counts and sample rows come from Payload's REST API with the Content screen's login (plan 0041). Counts are
// kept a minute per place, so switching screens or places does not ask Payload again.
type Live = { t: Target; secret?: Secret; content?: Content; error?: string }; // content undefined: loading
const counted = new Map<string, { at: number; content: Content }>();
const COUNT_MS = 60_000;
const nl = (n: number) => n.toLocaleString("nl-NL");
const moved = (e: unknown) => /adres van Payload is gewijzigd/.test((e as Error).message);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

const kindLabel = { collection: "Collection", global: "Global", model: "Model" } as const;
const changeText = (c: FieldChange, ref: string) => (c.change === "only-here" ? "alleen hier" : c.change === "only-there" ? `alleen op ${ref}` : `${c.here} hier, ${c.there} op ${ref}`);
function rules(f: Field): string {
  const parts = [f.relationTo ? `relatie → ${f.relationTo.join(", ")}` : f.options ? f.options.join(" · ") : f.type];
  if (f.list) parts.push("lijst");
  if (f.unique) parts.push("uniek");
  if (f.required) parts.push("verplicht");
  return parts.join(" · ");
}
const promptFor = (project: string, t: DataTable) =>
  [
    `Ik wil ${kindLabel[t.kind].toLowerCase()} ${t.name} in ${project} wijzigen (${t.file}).`,
    `Velden nu: ${t.fields.map((f) => `${f.name} (${rules(f)})`).join(", ") || "geen"}.`,
    `Pas alleen de code aan (schema en, als het project die gebruikt, een migratie); raak de database zelf niet aan. Gebruik rigora_get_db_schema (table: "${t.name}") voor de details. Wat ik wil veranderen:`,
  ].join("\n");
const shortType = (f: Field) => (f.relationTo ? `→ ${f.relationTo[0]}${f.relationTo.length > 1 ? " …" : ""}` : f.type);

type Box = { t: DataTable; x: number; y: number; h: number; fields: Field[]; more: number; there: boolean };

function layout(tables: DataTable[], onlyThere: DataTable[], changes: Record<string, FieldChange[]>) {
  const all = [...tables.map((t) => ({ t, there: false })), ...onlyThere.map((t) => ({ t, there: true }))];
  const cols = all.length > 9 ? 4 : Math.max(1, Math.min(3, all.length));
  const boxes: Box[] = [];
  let y = PAD;
  for (let i = 0; i < all.length; i += cols) {
    const row = all.slice(i, i + cols).map(({ t, there }, c) => {
      // Fields that exist only on the other branch are shown in the card too, after its own.
      const extra = (changes[t.name] ?? []).filter((x) => x.change === "only-there").map((x): Field => ({ name: x.field, type: x.there ?? "" }));
      const list = [...t.fields, ...extra];
      const fields = list.slice(0, MAX_FIELDS);
      const more = list.length - fields.length;
      return { t, there, x: PAD + c * (W + GAP), y, fields, more, h: HEAD + (fields.length + (more ? 1 : 0)) * ROW + 8 };
    });
    boxes.push(...row);
    y += Math.max(...row.map((b) => b.h)) + 40;
  }
  return { boxes, width: PAD * 2 + cols * W + (cols - 1) * GAP, height: y - 40 + PAD };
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

// Board Database (3.2): the data model from Payload and Prisma, read only, and what differs from another branch.
export function DatabasePage({ project, index, git, onLogin }: { project: Project; index?: IndexStatus; git: GitLoad; onLogin: () => void }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [compare, setCompare] = useState("");
  const [comparing, setComparing] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [selected, setSelected] = useState<string>();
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
      else setLoad({ state: "error", message: "De projectindex is nog niet klaar." });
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
  const changes = diff?.changes ?? {};
  const branches = git.state === "ready" ? (git.git?.branches.filter((b) => !b.remote).map((b) => b.name) ?? []) : [];
  const { boxes, width, height } = layout(model?.tables ?? [], diff?.onlyThere ?? [], changes);
  const current = boxes.find((b) => b.t.name === selected) ?? boxes[0];
  const byName = new Map(boxes.map((b) => [b.t.name, b]));
  const n = model?.tables.length ?? 0;
  const payload = !!n && model!.tables.every((t) => t.source === "payload");
  const detail = model && `${n} ${payload ? (n === 1 ? "collection" : "collections") : n === 1 ? "tabel" : "tabellen"} · alleen lezen`;
  const here = git.state === "ready" ? git.git?.branches.find((b) => b.current)?.name : undefined;
  const changeOf = (table: string, field: string) => changes[table]?.find((c) => c.field === field);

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
  const rowsOf = (n: number) => `${nl(n)} ${n === 1 ? "rij" : "rijen"}`;
  const liveTable = current && current.t.source === "payload" && current.t.kind === "collection" && !current.there;

  return (
    <>
      <TopBar crumbs={[project.name, "Database"]} detail={detail}>
        {hasPayload && targets && targets.length > 1 && <Segmented label="Omgeving" value={target} onChange={choose} options={targets.map((t) => ({ id: t.id, label: targetLabel[t.id] }))} />}
        {model && model.tables.length > 0 && (
          <label className="flex items-center gap-2 text-fg-2">
            <span className="sr-only sm:not-sr-only">Vergelijk met</span>
            <select
              value={compare}
              disabled={comparing}
              onChange={(e) => (setCompare(e.target.value), fetch(e.target.value))}
              className="h-(--size-button) rounded-full border-0 bg-bg px-3 text-(length:--text-ui) font-medium text-fg shadow-[0_0_0_1px_var(--color-line)] outline-none focus-visible:ring-2 focus-visible:ring-accent-4"
            >
              <option value="">Geen branch</option>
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
          <PanelState error title="Het datamodel kon niet worden gelezen" text={load.state === "error" ? load.message : ""}>
            <Button onPress={() => (setLoad({ state: "loading" }), fetch(""))}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : !boxes.length ? (
        <Panel title="Database">
          <PanelState title="Geen datamodel gevonden" text="Rigora leest Payload-collections en Prisma-schema's (prisma/schema.prisma). Voeg er een toe, dan verschijnt hier het diagram." />
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 flex-wrap content-start items-start gap-3 overflow-y-auto">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
            {failed && (
              <div role="alert" className="text-(length:--text-sm) text-error-fg">
                {failed}
              </div>
            )}
            {comparing && <div className="text-(length:--text-sm) text-fg-2">Vergelijken…</div>}
            <section
              aria-label="Datamodel"
              className="overflow-x-auto rounded-(--radius-md) border border-line bg-surface bg-[radial-gradient(var(--color-line)_1px,transparent_1px)] bg-size-[16px_16px] py-2"
            >
              <div className="relative mx-auto" style={{ width, height }}>
                <svg aria-hidden="true" width={width} height={height} className="absolute inset-0" fill="none" strokeWidth="1.5">
                  {boxes.flatMap((b) =>
                    b.fields.flatMap((f, i) =>
                      (f.relationTo ?? [])
                        .map((r) => byName.get(r))
                        .filter((to): to is Box => !!to)
                        .map((to) => {
                          const on = current && (b === current || to === current);
                          return <path key={`${b.t.name}.${f.name}>${to.t.name}`} d={edge(b, i, to)} className={on ? "stroke-fg" : "stroke-fg-3 opacity-50"} />;
                        }),
                    ),
                  )}
                </svg>
                {boxes.map((b) => {
                  const on = b === current;
                  const tableChanged = b.there || diff?.onlyHere.includes(b.t.name) || !!changes[b.t.name];
                  return (
                    <button
                      key={`${b.t.source}:${b.t.name}`}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSelected(b.t.name)}
                      className={`absolute overflow-hidden rounded-(--radius-md) bg-bg text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${on ? "shadow-[0_0_0_1.5px_var(--color-accent-6)]" : b.there ? "border border-dashed border-warning-fg" : "border border-line"}`}
                      style={{ left: b.x, top: b.y, width: W, height: b.h }}
                    >
                      <span className="flex h-7.5 items-center justify-between gap-2 border-b border-line px-2.5 font-semibold">
                        <span className="truncate">{b.t.name}</span>
                        {tableChanged ? (
                          <span className="text-(length:--text-xs) font-normal text-warning-fg">{b.there ? `op ${diff?.ref}` : diff?.onlyHere.includes(b.t.name) ? "nieuw" : "gewijzigd"}</span>
                        ) : (
                          liveOf(b)?.count !== undefined && <span className="text-(length:--text-xs) font-normal text-fg-2 tabular-nums">{nl(liveOf(b)!.count!)}</span>
                        )}
                      </span>
                      <span className={`block px-2.5 pb-2 text-(length:--text-xs) ${mono}`}>
                        {b.fields.map((f) => (
                          <span key={f.name} className="flex h-4.5 items-center justify-between gap-1.5">
                            <span className={`truncate ${changeOf(b.t.name, f.name) || b.there ? "text-warning-fg" : ""}`}>{f.name}</span>
                            <span className="truncate text-fg-2">{shortType(f)}</span>
                          </span>
                        ))}
                        {b.more > 0 && <span className="flex h-4.5 items-center font-(family-name:--font-sans) text-fg-2">+ {b.more} meer</span>}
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
                  {current.t.source === "prisma" ? " · Prisma" : ""}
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
                    <li key={f.name} className="flex justify-between gap-2 border-b border-line py-1.5">
                      <span className={`${mono} ${c ? "text-warning-fg" : ""}`}>{f.name}</span>
                      <span className="text-right text-fg-2">{c && diff ? changeText(c, diff.ref) : rules(f)}</span>
                    </li>
                  );
                })}
                {(changes[current.t.name] ?? [])
                  .filter((c) => c.change === "only-there")
                  .map((c) => (
                    <li key={c.field} className="flex justify-between gap-2 border-b border-line py-1.5">
                      <span className={`text-warning-fg ${mono}`}>{c.field}</span>
                      <span className="text-right text-fg-2">{changeText(c, diff!.ref)}</span>
                    </li>
                  ))}
              </ul>
              {diff && (current.there || changes[current.t.name] || diff.onlyHere.includes(current.t.name)) && (
                <div className="rounded-(--radius-sm) bg-warning-bg px-3 py-2.5 text-warning-fg">
                  <span className="font-semibold">Verschil met {diff.ref}:</span>{" "}
                  {current.there
                    ? `deze tabel bestaat alleen op ${diff.ref}.`
                    : diff.onlyHere.includes(current.t.name)
                      ? `deze tabel bestaat niet op ${diff.ref}.`
                      : changes[current.t.name].slice(0, 3).map((c, i) => (
                          <Fragment key={c.field}>
                            {i ? ", " : ""}veld <span className={mono}>{c.field}</span>{" "}
                            {c.change === "only-here" ? `bestaat alleen op ${here ?? "deze branch"}` : c.change === "only-there" ? `bestaat alleen op ${diff.ref}` : `is ${c.here} hier en ${c.there} op ${diff.ref}`}
                          </Fragment>
                        ))}
                  {!current.there && !diff.onlyHere.includes(current.t.name) && (changes[current.t.name].length > 3 ? ` +${changes[current.t.name].length - 3}.` : ".")}
                </div>
              )}
              {liveTable && live && !current.t.auth && (
                <section aria-label="Voorbeeldrijen" className="flex flex-col gap-1">
                  <h3 className="m-0 text-(length:--text-sm) font-medium text-fg-2">Voorbeeldrijen{target === "local" ? "" : ` · ${targetLabel[target].toLowerCase()}`}</h3>
                  {!live.content && !live.error ? (
                    <PanelSkeleton rows={2} />
                  ) : live.error ? (
                    <div className="text-(length:--text-sm) text-fg-2">{live.error}</div>
                  ) : live.content!.state === "login" ? (
                    <div>
                      <Button onPress={onLogin}>Inloggen</Button>
                    </div>
                  ) : live.content!.state === "offline" ? (
                    <div className="text-(length:--text-sm) text-fg-2">{target === "local" ? "De dev-server draait niet." : `${targetLabel[target]} antwoordt niet.`}</div>
                  ) : !col ? null : sample?.table !== col.slug || sample.rows.state === "loading" ? (
                    <PanelSkeleton rows={2} />
                  ) : sample.rows.state === "error" ? (
                    <div className="text-(length:--text-sm) text-fg-2">{sample.rows.message}</div>
                  ) : !sample.rows.page.docs.length ? (
                    <div className="text-(length:--text-sm) text-fg-2">Nog geen rijen.</div>
                  ) : (
                    <ul className="m-0 list-none p-0">
                      {sample.rows.page.docs.map((d) => (
                        <li key={String(d.id)} className="truncate border-b border-line py-1.5">
                          <span className="font-medium">{oneLine(col.title === "id" ? String(d.id) : cellText(undefined, d[col.title])) || "Zonder naam"}</span>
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
                    onPress={() => navigator.clipboard.writeText(promptFor(project.name, current.t)).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)), () => setFailed("Kopiëren lukte niet."))}
                  >
                    {copied ? "Gekopieerd" : "Vraag Claude om wijziging"}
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
