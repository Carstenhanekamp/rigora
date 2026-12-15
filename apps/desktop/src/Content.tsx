import { payloadKeyName } from "@rigora/mcp/blog-key";
import { cellText, dateInput, editable, fromDateInput, humanize } from "@rigora/mcp/content-fields";
import type { Content, ContentCollection, ContentDoc, ContentPage, ContentTarget, Field, IndexStatus, Project } from "@rigora/protocol";
import { Button, Panel, PanelSkeleton, PanelState, Segmented, Switch, TopBar } from "@rigora/ui";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { Login, type Secret } from "./Blog.tsx";
import { call } from "./sidecar.ts";
import { StartDevServer } from "./StartDevServer.tsx";

type Target = { id: ContentTarget; url: string };
type Load<T> = { state: "loading" } | { state: "ready"; value: T } | { state: "error"; message: string };

const targetLabel: Record<ContentTarget, string> = { local: "Lokaal", production: "Productie", staging: "Staging" };
// Unsaved edits per project, environment, collection and record survive a page switch (not a restart), with the
// record's updatedAt when the edit started: a save after someone else's change is refused, also after a reread.
const edits = new Map<string, { values: Record<string, unknown>; base?: string }>();

const card = "rounded-(--radius-md) border border-line bg-bg";
const input = "h-(--size-input) w-full rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4";
const label = "mb-1 flex justify-between text-(length:--text-sm) text-fg-2";
const count = (n?: number) => (n === undefined ? "–" : n.toLocaleString("nl-NL"));
const day = (iso: unknown) => (typeof iso === "string" && iso ? new Date(iso).toLocaleDateString("nl-NL", { day: "numeric", month: "short" }) : "");
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
// The dev server shares the Blog screen's login. A hosted Payload has its own per address, so a changed address never gets an old login.
const keyName = (project: Project, t: Target) => payloadKeyName(t.id === "local" ? project.path : `${project.path}\n${t.url}`);
// A hosted address comes from a file in the repo, so the user confirms it once on this computer before a login is asked or sent.
const TRUST = "rigora.payloadHosts";
const trusted = (url: string) => {
  try {
    return (JSON.parse(localStorage.getItem(TRUST) ?? "[]") as string[]).includes(url);
  } catch {
    return false;
  }
};
const trust = (url: string) => localStorage.setItem(TRUST, JSON.stringify([...(JSON.parse(localStorage.getItem(TRUST) ?? "[]") as string[]).filter((u) => u !== url), url]));

// Board Content: the records of the project's own Payload, on the dev server, production or staging (plan 0034).
export function ContentPage({ project, index }: { project: Project; index?: IndexStatus }) {
  const [targets, setTargets] = useState<Target[]>();
  const [target, setTarget] = useState<ContentTarget>("local");
  const [load, setLoad] = useState<Load<Content>>({ state: "loading" });
  const [login, setLogin] = useState<{ url: string; value: Secret }>(); // a login only goes to the address it was given for
  const [keychain, setKeychain] = useState<string>();
  const [slug, setSlug] = useState<string>();
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [list, setList] = useState<Load<ContentPage>>({ state: "loading" });
  const [selected, setSelected] = useState<string>(); // a record id, or "new"
  const [record, setRecord] = useState<Load<ContentDoc>>({ state: "loading" });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [, rerender] = useState(0);
  const tickets = useRef({ content: 0, list: 0, record: 0 });
  const ready = index?.state === "ready";
  const current = targets?.find((t) => t.id === target);
  const where = () => ({ target, url: current?.url, secret: current && login?.url === current.url ? login.value : undefined });
  // The address changed under an open screen (a pull, a branch switch): start over, so the login is asked for the new one.
  const moved = (message: string) => /adres van Payload is gewijzigd/.test(message) && (setLoad({ state: "error", message }), true);

  const fetchContent = async (t: Target) => {
    const mine = ++tickets.current.content;
    setLoad({ state: "loading" });
    try {
      const stored =
        t.id !== "local" && !trusted(t.url)
          ? null
          : await invoke<string | null>("secret_get", { name: await keyName(project, t) }).then(
              (v) => (setKeychain(undefined), v),
              (e) => (setKeychain(`Sleutelhanger niet bereikbaar: ${String(e)}`), null),
            );
      let s: Secret | undefined;
      try {
        s = stored ? (JSON.parse(stored) as Secret) : undefined;
      } catch {} // not ours: sign in again
      const content = await call<Content | null>("content.get", { target: t.id, url: t.url, secret: s });
      if (mine !== tickets.current.content || !content) return; // null: the index is not ready yet; it is asked again then
      setLogin(s && { url: t.url, value: s });
      setLoad({ state: "ready", value: content });
    } catch (error) {
      if (mine === tickets.current.content) setLoad({ state: "error", message: (error as Error).message });
    }
  };
  const start = () => (
    setLoad({ state: "loading" }),
    call<Target[]>("content.targets").then(
      (list) => {
        setTargets(list);
        const t = list.find((x) => x.id === target) ?? list[0];
        setTarget(t.id);
        fetchContent(t);
      },
      (e) => setLoad({ state: "error", message: (e as Error).message }),
    )
  );
  useEffect(() => {
    if (ready) start();
    else if (index?.state === "error") setLoad({ state: "error", message: index.message });
  }, [ready, index?.state]);

  const content = load.state === "ready" ? load.value : undefined;
  const collections = content?.state === "ready" && content.signedIn ? content.collections : [];
  const col: ContentCollection | undefined = collections.find((c) => c.slug === slug) ?? collections[0];

  // The search waits until typing stops, so Payload gets one request.
  useEffect(() => {
    const t = setTimeout(() => (setSearch(query.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [query]);

  const fetchList = () => {
    if (!col || !login) return;
    const mine = ++tickets.current.list;
    setList({ state: "loading" });
    call<ContentPage>("content.list", { ...where(), collection: col.slug, page, search }).then(
      (p) => mine === tickets.current.list && setList({ state: "ready", value: p }),
      (e) => mine === tickets.current.list && !moved((e as Error).message) && setList({ state: "error", message: (e as Error).message }),
    );
  };
  useEffect(fetchList, [col?.slug, page, search, login, target]);

  const rows = list.state === "ready" ? list.value.docs : [];
  const shown = selected ?? (rows[0] ? String(rows[0].id) : undefined);
  const key = col && shown ? [project.path, target, col.slug, shown].join("\0") : "";
  const draft = edits.get(key);
  const changes = draft?.values ?? {};
  const dirty = Object.keys(changes).length > 0;

  const fetchRecord = () => {
    if (!col || !shown || !login) return;
    const mine = ++tickets.current.record;
    setFailed(undefined);
    if (shown === "new") return setRecord({ state: "ready", value: { id: "" } });
    setRecord({ state: "loading" });
    call<ContentDoc>("content.record", { ...where(), collection: col.slug, id: shown }).then(
      (d) => mine === tickets.current.record && setRecord({ state: "ready", value: d }),
      (e) => mine === tickets.current.record && !moved((e as Error).message) && setRecord({ state: "error", message: (e as Error).message }),
    );
  };
  useEffect(fetchRecord, [col?.slug, shown, login, target]);

  const doc = record.state === "ready" ? record.value : undefined;
  const value = (f: Field) => (f.name in changes ? changes[f.name] : doc?.[f.name]);
  const edit = (name: string, v: unknown) => {
    const next = { ...changes, [name]: v };
    if (JSON.stringify(v ?? null) === JSON.stringify(doc?.[name] ?? null)) delete next[name];
    if (Object.keys(next).length) edits.set(key, { values: next, base: draft ? draft.base : doc?.updatedAt });
    else edits.delete(key);
    rerender((n) => n + 1);
  };

  // Only on a click; a draft record stays a draft, a published one is saved live.
  const save = async () => {
    if (!col || !doc || busy || !dirty) return;
    setBusy(true);
    setFailed(undefined);
    try {
      const isNew = shown === "new";
      const saved = await call<ContentDoc>("content.save", { ...where(), collection: col.slug, ...(isNew ? {} : { id: shown, base: draft?.base }), values: changes });
      edits.delete(key);
      setRecord({ state: "ready", value: saved });
      if (isNew) {
        setLoad((l) => (l.state === "ready" && l.value.state === "ready" ? { state: "ready", value: { ...l.value, collections: l.value.collections.map((c) => (c.slug === col.slug && c.count !== undefined ? { ...c, count: c.count + 1 } : c)) } } : l));
        setSelected(String(saved.id));
        if (page === 1 && !search) fetchList();
        else (setPage(1), setQuery(""));
      } else setList((l) => (l.state === "ready" ? { state: "ready", value: { ...l.value, docs: l.value.docs.map((d) => (String(d.id) === shown ? { ...d, ...saved } : d)) } } : l));
    } catch (error) {
      if (!moved((error as Error).message)) setFailed((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const restore = () => (edits.delete(key), fetchRecord());

  const choose = (t: ContentTarget) => {
    const next = targets?.find((x) => x.id === t);
    if (!next) return;
    setTarget(t);
    setSlug(undefined);
    setSelected(undefined);
    setPage(1);
    setQuery("");
    setSearch("");
    fetchContent(next);
  };
  const signOut = async () => {
    if (current) await invoke("secret_delete", { name: await keyName(project, current) }).catch((e) => setKeychain(String(e)));
    fetchContent(current!);
  };
  const open = (id?: string) => current && col && invoke("open_url", { url: `${current.url}/admin/collections/${encodeURIComponent(col.slug)}/${id ? encodeURIComponent(id) : "create"}` }).catch((e) => setFailed(String(e)));

  const signedIn = content?.state === "ready" && content.signedIn;
  const on = target === "local" ? "" : ` op ${targetLabel[target].toLowerCase()}`; // a save on a hosted Payload says where
  return (
    <>
      <TopBar crumbs={[project.name, "Content"]} detail={`Payload · ${targetLabel[target].toLowerCase()}`}>
        {targets && targets.length > 1 && <Segmented label="Omgeving" value={target} onChange={choose} options={targets.map((t) => ({ id: t.id, label: targetLabel[t.id] }))} />}
        {signedIn && (
          <Button variant="ghost" onPress={signOut}>
            Afmelden
          </Button>
        )}
        {signedIn && col && (
          <Button variant="primary" onPress={() => setSelected("new")}>
            Nieuwe {lower(col.singular)}
            {on}
          </Button>
        )}
      </TopBar>

      {load.state === "loading" ? (
        <Panel title="Content">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" ? (
        <Panel title="Content">
          <PanelState error title="De content kon niet worden gelezen" text={load.message}>
            <Button onPress={start}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : content!.state === "none" ? (
        <Panel title="Content">
          <PanelState title="Geen Payload gevonden" text="Rigora toont hier de collecties van Payload zodra de index er een vindt.">
            <Button onPress={start}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : content!.state === "offline" ? (
        <Panel title="Content">
          <PanelState title={target === "local" ? "De dev-server draait niet" : `${targetLabel[target]} antwoordt niet`} text={target === "local" ? `Rigora leest de content via ${content!.url}.` : `Rigora bereikt ${content!.url} niet.`}>
            {target === "local" ? <StartDevServer expected={content!.url} onReady={() => fetchContent(current!)} /> : <Button onPress={() => fetchContent(current!)}>Opnieuw</Button>}
          </PanelState>
        </Panel>
      ) : target !== "local" && !trusted(content!.url) ? (
        <Panel title="Content">
          <PanelState title={`${targetLabel[target]} op ${content!.url}`} text="Dit adres komt uit de Hosting-instellingen van het project. Vertrouw je het, dan vraagt Rigora je Payload-login voor dit adres.">
            <Button variant="primary" onPress={() => (trust(content!.url), rerender((n) => n + 1))}>
              Adres vertrouwen
            </Button>
          </PanelState>
        </Panel>
      ) : content!.state === "login" || !signedIn ? (
        <Panel title="Content">
          <Login
            url={content!.url}
            message={keychain ?? (content!.state === "login" ? content!.message : undefined)}
            onLogin={async (s) => {
              // The login belongs to this target and address; a switch or reload during the sign-in drops it.
              const mine = tickets.current.content;
              const t = current!;
              const answer = await call<Content | null>("content.get", { target: t.id, url: t.url, secret: s });
              if (mine !== tickets.current.content) return;
              if (answer?.state !== "ready") return answer?.state === "login" ? (answer.message ?? "Payload vraagt nog steeds om in te loggen") : "Payload antwoordt niet meer";
              // Signed in either way; a keychain that refuses only means signing in again next time.
              await invoke("secret_set", { name: await keyName(project, t), value: JSON.stringify(s) }).then(
                () => setKeychain(undefined),
                (e) => setKeychain(`Niet bewaard in de sleutelhanger: ${String(e)}`),
              );
              if (mine !== tickets.current.content) return;
              setLogin({ url: t.url, value: s });
              setLoad({ state: "ready", value: answer });
            }}
          />
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 items-start gap-3">
          <nav aria-label="Collections" className="flex w-[200px] shrink-0 flex-col gap-0.5">
            <div className="px-2.5 pb-1.5 text-(length:--text-sm) text-fg-2">Collections</div>
            {collections.map((c) => (
              <button
                key={c.slug}
                type="button"
                aria-current={c.slug === col?.slug ? "true" : undefined}
                onClick={() => (setSlug(c.slug), setSelected(undefined), setPage(1), setQuery(""), setSearch(""))}
                className={`flex items-center justify-between rounded-(--radius-sm) px-2.5 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${c.slug === col?.slug ? "bg-surface-hover font-medium" : "hover:bg-surface"}`}
              >
                <span className="min-w-0 truncate">{c.label}</span>
                <span className="text-(length:--text-sm) text-fg-2 tabular-nums">{count(c.count)}</span>
              </button>
            ))}
          </nav>

          {col && (
            <section aria-label={col.label} className={`${card} flex min-w-0 flex-1 flex-col overflow-hidden`}>
              <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-1.5">
                <h2 className="m-0 text-(length:--text-ui) font-semibold">{col.label}</h2>
                {col.title !== "id" && (
                  <label className="flex h-(--size-input) items-center gap-1.5 rounded-(--radius-sm) border border-line px-2 text-fg-2 focus-within:ring-2 focus-within:ring-accent-4">
                    <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
                      <circle cx="7" cy="7" r="4.5" />
                      <path d="m10.5 10.5 3 3" />
                    </svg>
                    <span className="sr-only">Zoek {lower(col.singular)}</span>
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Zoek ${lower(col.singular)}`} className="w-36 border-0 bg-transparent text-fg outline-none" />
                  </label>
                )}
              </div>
              {list.state === "loading" ? (
                <PanelSkeleton />
              ) : list.state === "error" ? (
                <PanelState error title="De records konden niet worden gelezen" text={list.message}>
                  <Button onPress={fetchList}>Opnieuw</Button>
                </PanelState>
              ) : !rows.length ? (
                search ? (
                  <PanelState title="Niets gevonden" text={`Geen ${lower(col.label)} met "${search}".`}>
                    <Button onPress={() => setQuery("")}>Zoekterm wissen</Button>
                  </PanelState>
                ) : (
                  <PanelState title={`Nog geen ${lower(col.label)}`} text="Een nieuw record verschijnt hier na Opslaan.">
                    <Button variant="primary" onPress={() => setSelected("new")}>
                      Nieuwe {lower(col.singular)}
                      {on}
                    </Button>
                  </PanelState>
                )
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[520px] border-collapse text-left">
                      <thead>
                        <tr className="text-(length:--text-sm) text-fg-2">
                          <th scope="col" className="px-3.5 py-2 font-medium">
                            {col.title === "id" ? "ID" : humanize(col.title)}
                          </th>
                          {col.columns.map((f) => (
                            <th key={f.name} scope="col" className={`px-3.5 py-2 font-medium ${f.type === "number" ? "text-right" : ""}`}>
                              {humanize(f.name)}
                            </th>
                          ))}
                          <th scope="col" className="px-3.5 py-2 font-medium">
                            Gewijzigd
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((d) => {
                          const id = String(d.id);
                          const on = id === shown;
                          return (
                            <tr key={id} onClick={() => setSelected(id)} className={`cursor-default border-t border-line ${on ? "bg-surface-hover" : "hover:bg-surface"}`}>
                              <th scope="row" className="max-w-0 px-3.5 py-2 text-left">
                                <button type="button" aria-current={on ? "true" : undefined} onClick={() => setSelected(id)} className={`block w-full truncate text-left outline-none focus-visible:underline ${on ? "font-semibold" : "font-medium"}`}>
                                  {(col.title === "id" ? id : cellText(undefined, d[col.title])) || "Zonder naam"}
                                  {edits.has([project.path, target, col.slug, id].join("\0")) && <span role="img" aria-label="Niet opgeslagen" className="ml-2 inline-block size-[7px] rounded-full bg-warning-fg align-middle" />}
                                </button>
                              </th>
                              {col.columns.map((f) => (
                                <td key={f.name} className={`max-w-0 truncate px-3.5 py-2 ${f.type === "number" ? "text-right tabular-nums" : "text-fg-2"}`}>
                                  {cellText(f, d[f.name])}
                                </td>
                              ))}
                              <td className="px-3.5 py-2 whitespace-nowrap text-fg-2 tabular-nums">{day(d.updatedAt)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {list.state === "ready" && list.value.pages > 1 && (
                    <div className="flex items-center justify-end gap-2 border-t border-line px-3.5 py-2 text-(length:--text-sm) text-fg-2 tabular-nums">
                      <span className="mr-auto">
                        {((list.value.page - 1) * 50 + 1).toLocaleString("nl-NL")}–{((list.value.page - 1) * 50 + rows.length).toLocaleString("nl-NL")} van {list.value.total.toLocaleString("nl-NL")}
                      </span>
                      <Button isDisabled={page <= 1} onPress={() => (setPage(page - 1), setSelected(undefined))}>
                        Vorige
                      </Button>
                      <Button isDisabled={page >= list.value.pages} onPress={() => (setPage(page + 1), setSelected(undefined))}>
                        Volgende
                      </Button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {col && shown && (shown === "new" || rows.length > 0) && (
            <aside aria-label={`${col.singular} bewerken`} className={`${card} flex w-[300px] shrink-0 flex-col gap-3 p-4`}>
              {record.state === "loading" ? (
                <PanelSkeleton rows={4} />
              ) : record.state === "error" ? (
                <PanelState error title="Dit record kon niet worden gelezen" text={record.message}>
                  <Button onPress={fetchRecord}>Opnieuw</Button>
                </PanelState>
              ) : (
                <>
                  <div>
                    <div className="text-(length:--text-sm) font-medium text-fg-2">{col.singular}</div>
                    <h2 className="m-0 mt-0.5 truncate text-(length:--text-md) font-semibold tracking-tight">{shown === "new" ? `Nieuwe ${lower(col.singular)}` : (col.title === "id" ? shown : cellText(undefined, value({ name: col.title, type: "text" }))) || "Zonder naam"}</h2>
                  </div>
                  {col.fields.map((f) => (
                    <FieldInput key={f.name} field={f} value={value(f)} old={doc?.[f.name]} onChange={(v) => edit(f.name, v)} />
                  ))}
                  {(failed ?? keychain) && (
                    <div role="alert" className="text-(length:--text-sm) text-error-fg">
                      {failed ?? keychain}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button variant="primary" isDisabled={!dirty || busy} onPress={save}>
                      Opslaan{on}
                    </Button>
                    {dirty && shown !== "new" && <Button onPress={restore}>Herstellen</Button>}
                    <Button onPress={() => open(shown === "new" ? undefined : shown)}>Open in Payload</Button>
                  </div>
                </>
              )}
            </aside>
          )}
        </div>
      )}
    </>
  );
}

// One field of the form: the simple types are edited here; rich text, relationships, uploads, arrays, blocks and
// groups are shown read only and edited in Payload's admin.
// shortcut: no localized values, conditions or field validation here; Payload's own validation answers on Opslaan.
function FieldInput({ field: f, value, old, onChange }: { field: Field; value: unknown; old: unknown; onChange: (v: unknown) => void }) {
  const name = humanize(f.name);
  const text = typeof value === "string" || typeof value === "number" ? String(value) : "";
  if (!editable(f))
    return (
      <div>
        <div className={label}>
          <span>{name}</span>
          <span className="text-fg-3">{f.readOnly ? "alleen lezen" : "in Payload"}</span>
        </div>
        <div className="min-h-(--size-input) truncate rounded-(--radius-sm) bg-surface px-2.5 py-1 text-(length:--text-ui) text-fg-2">{cellText(f, value) || "Leeg"}</div>
      </div>
    );
  if (f.type === "checkbox")
    return (
      <div className="flex items-center justify-between text-(length:--text-sm) text-fg-2">
        <span>{name}</span>
        <Switch label={name} isSelected={value === true} onChange={onChange} />
      </div>
    );
  return (
    <label className="block">
      <span className={label}>
        {name}
        {f.required && <span className="sr-only"> (verplicht)</span>}
      </span>
      {f.type === "textarea" ? (
        <textarea value={text} rows={3} onChange={(e) => onChange(e.target.value)} className="block w-full resize-y rounded-(--radius-sm) border border-line bg-bg px-2.5 py-1.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4" />
      ) : f.type === "select" ? (
        <select value={text} onChange={(e) => onChange(e.target.value || null)} className={input}>
          <option value="">–</option>
          {(f.options ?? (text ? [text] : [])).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : f.type === "date" ? (
        <input type="date" value={dateInput(value)} onChange={(e) => onChange(fromDateInput(e.target.value, old))} className={input} />
      ) : (
        <input type={f.type === "email" ? "email" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} value={text} onChange={(e) => onChange(f.type === "number" && e.target.value === "" ? null : e.target.value)} className={input} />
      )}
    </label>
  );
}
