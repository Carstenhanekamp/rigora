import { blogChecks, blogScore } from "@rigora/mcp/blog-checks";
import { payloadKeyName } from "@rigora/mcp/blog-key";
import { needsTitle } from "@rigora/mcp/blog-templates";
import type { Blog, BlogCheck, BlogFields, BlogPost, BlogPostDetail, BlogTemplate, IndexStatus, Project, Structure, StructureRoute } from "@rigora/protocol";
import { Badge, Button, Dialog, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { call } from "./sidecar.ts";
import { StartDevServer } from "./StartDevServer.tsx";

export type Secret = { email: string; password: string } | { apiKey: string };
type Load = { state: "loading" } | { state: "ready"; blog: Blog } | { state: "error"; message: string };
type Draft = { fields: BlogFields; base: string }; // an edit and the post's updatedAt it started from

// Unsaved edits per project and post survive a page switch (not a restart).
const drafts = new Map<string, Draft>();

const card = "rounded-(--radius-md) border border-line bg-bg";
const mono = "font-(family-name:--font-mono)";
const input = "h-(--size-input) w-full rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4";
const label = "mb-1 block text-(length:--text-sm) font-medium text-fg-2";
const readSecret = async (project: Project): Promise<Secret | undefined> => {
  const stored = await invoke<string | null>("secret_get", { name: await payloadKeyName(project.path) });
  try {
    return stored ? (JSON.parse(stored) as Secret) : undefined;
  } catch {
    return undefined; // not ours: sign in again
  }
};
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("nl-NL", { day: "numeric", month: "short" }) : "");
const time = (iso: string) => new Date(iso).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
const words = (s: string) => (s.replace(/<!--.*?-->/g, "").match(/\S+/g) ?? []).length;
const same = (a: BlogFields, b: BlogFields) => JSON.stringify(a) === JSON.stringify(b);

// The post's page on the site, for its focus keyword: the page route with one [param] at the end that reads the collection (/blog/[slug]).
export function postPath(routes: StructureRoute[], collection: string, slug?: string): string | undefined {
  const r = routes.find((r) => r.kind === "page" && r.collections.includes(collection) && /^[^[]*\/\[[^\].]+\]$/.test(r.path));
  return r && slug ? r.path.replace(/\[[^\]]+\]$/, encodeURIComponent(slug)) : undefined;
}

// Board Blog (5.4): the posts of the project's own Payload, edited through its running dev server.
export function BlogPage({ project, index }: { project: Project; index?: IndexStatus }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [secret, setSecret] = useState<Secret>();
  const [selected, setSelected] = useState<string>();
  const [posts, setPosts] = useState<Record<string, BlogPostDetail>>({});
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [, rerender] = useState(0);
  const [creating, setCreating] = useState(false);
  const [keychain, setKeychain] = useState<string>(); // a keychain error: the sign-in form shows it
  const [routes, setRoutes] = useState<StructureRoute[]>([]);
  const ticket = useRef(0);
  const ready = index?.state === "ready";

  const fetchBlog = async () => {
    const mine = ++ticket.current;
    setLoad({ state: "loading" });
    try {
      const s = await readSecret(project).then(
        (v) => (setKeychain(undefined), v),
        (e) => (setKeychain(`Sleutelhanger niet bereikbaar: ${String(e)}`), undefined),
      );
      const blog = await call<Blog | null>("blog.get", { secret: s });
      if (mine !== ticket.current || !blog) return; // null: the index is not ready yet; it is asked again then
      setSecret(s);
      setLoad({ state: "ready", blog });
    } catch (error) {
      if (mine === ticket.current) setLoad({ state: "error", message: (error as Error).message });
    }
  };
  useEffect(() => {
    if (ready) call<Structure | null>("structure.get").then((s) => setRoutes(s?.routes ?? []), () => setRoutes([]));
    if (ready) fetchBlog();
    else if (index?.state === "error") setLoad({ state: "error", message: index.message });
  }, [ready, index?.state]);

  const blog = load.state === "ready" ? load.blog : undefined;
  const list = blog?.state === "ready" && blog.signedIn ? blog.posts : [];
  const current = list.find((p) => p.id === selected) ?? list[0];
  const detail = current && posts[current.id];
  const key = current ? `${project.path}\0${current.id}` : "";
  const draft = drafts.get(key);
  const fields = draft?.fields ?? detail?.fields;
  const dirty = !!draft && !!detail && !same(draft.fields, detail.fields);

  useEffect(() => setFailed(undefined), [current?.id]);
  useEffect(() => {
    if (!current || posts[current.id] || !secret) return;
    call<BlogPostDetail>("blog.post", { id: current.id, secret }).then(
      (p) => setPosts((all) => ({ ...all, [p.id]: p })),
      (e) => setFailed((e as Error).message),
    );
  }, [current?.id, posts, secret]);

  const edit = (change: Partial<BlogFields>) => {
    if (!detail || !fields) return;
    const next = { ...fields, ...change };
    if (same(next, detail.fields)) drafts.delete(key);
    else drafts.set(key, { fields: next, base: draft?.base ?? detail.updatedAt });
    rerender((n) => n + 1);
  };

  // publish: false saves a draft version; true publishes. Both only on a click, and only on the local Payload.
  const save = async (publish: boolean) => {
    if (!current || !detail || !fields || busy) return;
    setBusy(true);
    setFailed(undefined);
    try {
      const saved = await call<BlogPostDetail>("blog.save", { id: current.id, fields, base: draft?.base ?? detail.updatedAt, publish, secret });
      const now = drafts.get(key);
      if (now?.fields === fields) drafts.delete(key);
      else if (now) drafts.set(key, { fields: now.fields, base: saved.updatedAt }); // typing during the save stays a draft
      setPosts((all) => ({ ...all, [saved.id]: saved }));
      setLoad((l) => (l.state === "ready" && l.blog.state === "ready" ? { state: "ready", blog: { ...l.blog, posts: l.blog.posts.map((p) => (p.id === saved.id ? { ...p, ...strip(saved) } : p)) } } : l));
    } catch (error) {
      setFailed((error as Error).message);
      if (/intussen gewijzigd/.test((error as Error).message)) drop(current.id); // read again; Herstellen then starts from it
    } finally {
      setBusy(false);
    }
  };
  const drop = (id: string) => setPosts(({ [id]: _, ...rest }) => rest);
  const signOut = async () => {
    await invoke("secret_delete", { name: await payloadKeyName(project.path) }).catch((e) => setKeychain(String(e)));
    setPosts({});
    fetchBlog();
  };

  const withDrafts = blog?.state === "ready" && blog.drafts;
  const checks = fields ? blogChecks(fields) : [];
  const page = blog?.state === "ready" ? postPath(routes, blog.collection, current?.slug) : undefined;
  const status = current && (current.status === "draft" ? "Concept" : current.status === "published" ? "Gepubliceerd" : undefined);

  return (
    <>
      <TopBar crumbs={[project.name, "Blog"]} detail={detail ? (dirty ? "Niet opgeslagen" : `Opgeslagen ${time(detail.updatedAt)}`) : undefined}>
        {blog?.state === "ready" && blog.signedIn && (
          <>
            <Button variant="ghost" onPress={signOut}>
              Afmelden
            </Button>
            {withDrafts && <Button onPress={() => setCreating(true)}>Nieuwe post</Button>}
            {dirty && <Button onPress={() => (drafts.delete(key), setFailed(undefined), drop(current!.id))}>Herstellen</Button>}
            {detail && withDrafts ? (
              <>
                <Button isDisabled={!dirty || busy} onPress={() => save(false)}>
                  Opslaan als concept
                </Button>
                <Button variant="primary" isDisabled={busy || (!dirty && current?.status === "published")} onPress={() => save(true)}>
                  Publiceren
                </Button>
              </>
            ) : (
              detail && (
                <Button variant="primary" isDisabled={!dirty || busy} onPress={() => save(true)}>
                  Opslaan
                </Button>
              )
            )}
          </>
        )}
      </TopBar>
      {creating && secret && (
        <NewPost
          onClose={() => setCreating(false)}
          onCreate={async (template, title) => {
            const made = await call<BlogPostDetail>("blog.create", { template, title, secret });
            setPosts((all) => ({ ...all, [made.id]: made }));
            setLoad((l) => (l.state === "ready" && l.blog.state === "ready" ? { state: "ready", blog: { ...l.blog, posts: [strip(made), ...l.blog.posts] } } : l));
            setSelected(made.id);
            setCreating(false);
          }}
        />
      )}

      {load.state === "loading" ? (
        <Panel title="Blog">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" ? (
        <Panel title="Blog">
          <PanelState error title="De blog kon niet worden gelezen" text={load.message}>
            <Button onPress={fetchBlog}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : blog!.state === "none" ? (
        <Panel title="Blog">
          <PanelState title="Geen blog gevonden" text="Rigora zoekt een Payload-collectie met rich text en een naam als posts, blog of articles." />
        </Panel>
      ) : blog!.state === "offline" ? (
        <Panel title="Blog">
          <PanelState title="De dev-server draait niet" text={`Rigora leest de posts uit ${blog!.collection} via ${blog!.url}.`}>
            <StartDevServer expected={blog!.url} onReady={fetchBlog} />
          </PanelState>
        </Panel>
      ) : blog!.state === "login" || !blog!.signedIn ? (
        <Panel title="Blog">
          <Login
            url={blog!.url}
            message={keychain ?? (blog!.state === "login" ? blog!.message : undefined)}
            onLogin={async (s) => {
              const answer = await call<Blog | null>("blog.get", { secret: s });
              if (answer?.state !== "ready") return answer?.state === "login" ? (answer.message ?? "Payload vraagt nog steeds om in te loggen") : "De dev-server antwoordt niet meer";
              // Signed in either way; a keychain that refuses only means signing in again next time.
              await invoke("secret_set", { name: await payloadKeyName(project.path), value: JSON.stringify(s) }).then(
                () => setKeychain(undefined),
                (e) => setKeychain(`Niet bewaard in de sleutelhanger: ${String(e)}`),
              );
              setSecret(s);
              setLoad({ state: "ready", blog: answer });
            }}
          />
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 gap-3">
          <nav aria-label="Posts" className={`${card} w-[240px] shrink-0 overflow-y-auto p-1.5`}>
            {(withDrafts
              ? ([
                  ["Concepten", list.filter((p) => p.status === "draft")],
                  ["Gepubliceerd", list.filter((p) => p.status !== "draft")],
                ] as const)
              : ([["Posts", list]] as const)
            ).map(([title, group], g) => (
              <div key={title}>
                <div className={`px-2.5 pb-1 text-(length:--text-sm) font-medium text-fg-2 ${g ? "pt-3.5" : "pt-1"}`}>{title}</div>
                {group.map((p) => (
                  <PostButton key={p.id} post={p} unsaved={drafts.has(`${project.path}\0${p.id}`)} selected={p.id === current?.id} onSelect={() => setSelected(p.id)} />
                ))}
                {group.length === 0 && <div className="px-2.5 pb-2 text-(length:--text-sm) text-fg-3">Geen</div>}
              </div>
            ))}
          </nav>

          <section aria-label="Post" className={`${card} flex min-w-0 flex-1 flex-col overflow-hidden`}>
            {!current ? (
              <PanelState title="Nog geen posts" text={withDrafts ? "Begin een concept vanuit een sjabloon." : `Maak de eerste post in Payload (${blog!.url}/admin); hij verschijnt dan hier.`}>
                {withDrafts ? <Button variant="primary" onPress={() => setCreating(true)}>Nieuwe post</Button> : <Button onPress={fetchBlog}>Opnieuw</Button>}
              </PanelState>
            ) : !fields && failed ? (
              <PanelState error title="Deze post kon niet worden gelezen" text={failed} />
            ) : !fields ? (
              <div className="p-6">
                <PanelSkeleton />
              </div>
            ) : (
              <>
                {(failed ?? keychain) && (
                  <div role="alert" className="border-b border-line px-3.5 py-2 text-(length:--text-sm) text-error-fg">
                    {failed ?? keychain}
                  </div>
                )}
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-10 py-8">
                  <label>
                    <span className="sr-only">Titel</span>
                    <input value={fields.title} onChange={(e) => edit({ title: e.target.value })} className="w-full border-0 bg-transparent p-0 text-2xl font-semibold tracking-tight outline-none" />
                  </label>
                  {fields.excerpt !== undefined && (
                    <label className="mt-2 block">
                      <span className="sr-only">Intro</span>
                      <textarea value={fields.excerpt} onChange={(e) => edit({ excerpt: e.target.value })} rows={2} placeholder="Intro" className="block w-full resize-none border-0 bg-transparent p-0 text-(length:--text-md) leading-relaxed text-fg-2 outline-none" />
                    </label>
                  )}
                  <label className="mt-5 flex min-h-80 flex-1 border-t border-line pt-5">
                    <span className="sr-only">Tekst in Markdown</span>
                    <textarea
                      value={fields.body}
                      onChange={(e) => edit({ body: e.target.value })}
                      onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "s" && (e.preventDefault(), dirty && save(!withDrafts))}
                      className="block w-full flex-1 resize-none border-0 bg-transparent p-0 text-(length:--text-md) leading-relaxed outline-none"
                    />
                  </label>
                </div>
                <div className="flex h-8 shrink-0 items-center gap-3 border-t border-line px-3.5 text-(length:--text-sm) text-fg-2 tabular-nums">
                  <span>{words(fields.body)} woorden</span>
                  {/<!-- \S+ \d+ -->/.test(fields.body) && <span title="Afbeeldingen, blokken en tabellen staan als <!-- … --> in de tekst en blijven zoals ze zijn; bewerk ze in Payload.">Vaste blokken uit Payload</span>}
                </div>
              </>
            )}
          </section>

          {fields && current && (
            <aside aria-label="Details" className={`${card} w-[280px] shrink-0 overflow-y-auto`}>
              <Section title="Post">
                {status && (
                  <Row name="Status">
                    <Badge tone={current.status === "published" ? "live" : "neutral"}>{status}</Badge>
                    {current.date && <span className="ml-2 text-fg-2">{day(current.date)}</span>}
                  </Row>
                )}
                {fields.slug !== undefined && (
                  <label className="mt-2.5 block">
                    <span className={label}>URL</span>
                    <input value={fields.slug} onChange={(e) => edit({ slug: e.target.value })} spellCheck={false} autoCapitalize="off" className={`${input} ${mono}`} />
                  </label>
                )}
              </Section>
              <Section title="Zoekmachines en AI">
                <div className="flex gap-5">
                  <Score name="SEO" value={blogScore(checks, "seo")} />
                  <Score name="GEO" value={blogScore(checks, "geo")} />
                </div>
                {page && <FocusKeyword key={page} path={page} />}
                {fields.description !== undefined && (
                  <label className="mt-2.5 block">
                    <span className={`${label} flex justify-between`}>
                      Meta-description
                      <span className={`font-normal tabular-nums ${fields.description.length > 155 ? "text-error-fg" : ""}`}>{fields.description.length} / 155</span>
                    </span>
                    <textarea value={fields.description} onChange={(e) => edit({ description: e.target.value })} rows={4} className="block w-full resize-none rounded-(--radius-sm) border border-line bg-bg px-2.5 py-1.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4" />
                  </label>
                )}
                {(
                  [
                    ["seo", "Zoekmachines"],
                    ["geo", "AI-antwoorden"],
                  ] as const
                ).map(([group, title]) => (
                  <div key={group} className="mt-3">
                    <div className="text-(length:--text-sm) font-medium text-fg-2">{title}</div>
                    <ul aria-label={title} className="m-0 mt-1 list-none p-0">
                      {checks
                        .filter((c) => c.group === group)
                        .map((c) => (
                          <CheckRow key={c.text} check={c} />
                        ))}
                    </ul>
                  </div>
                ))}
              </Section>
            </aside>
          )}
        </div>
      )}
    </>
  );
}

const strip = ({ fields: _, checks: __, ...post }: BlogPostDetail): BlogPost => post;

function PostButton({ post: p, selected, unsaved, onSelect }: { post: BlogPost; selected: boolean; unsaved: boolean; onSelect: () => void }) {
  return (
    <button type="button" aria-current={selected ? "true" : undefined} onClick={onSelect} className={`mt-0.5 block w-full rounded-(--radius-sm) px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${selected ? "bg-surface-hover" : "hover:bg-surface"}`}>
      <span className="flex items-center gap-2">
        <span className="min-w-0 truncate font-medium">{p.title || "Zonder titel"}</span>
        {unsaved && <span role="img" aria-label="Niet opgeslagen" className="size-[7px] shrink-0 rounded-full bg-warning-fg" />}
      </span>
      <span className="mt-0.5 block truncate text-(length:--text-xs) text-fg-2 tabular-nums">{day(p.date ?? p.updatedAt)}</span>
    </button>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-b border-line px-3.5 py-3 last:border-b-0">
    <h3 className="m-0 mb-2.5 text-(length:--text-ui) font-semibold">{title}</h3>
    {children}
  </section>
);

const Row = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex items-center text-(length:--text-sm)">
    <span className="w-20 text-fg-2">{name}</span>
    {children}
  </div>
);

const tone = (n: number) => (n >= 80 ? "var(--live-fg)" : n >= 60 ? "var(--warning-fg)" : "var(--error-fg)");

function Score({ name, value }: { name: string; value: number }) {
  const L = 2 * Math.PI * 16;
  return (
    <div className="flex items-center gap-2">
      <svg aria-hidden="true" width="40" height="40" viewBox="0 0 40 40">
        <circle cx="20" cy="20" r="16" fill="none" stroke="var(--line)" strokeWidth="3.5" />
        <circle cx="20" cy="20" r="16" fill="none" stroke={tone(value)} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${(L * value) / 100} ${L}`} transform="rotate(-90 20 20)" />
        <text x="20" y="24" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--text)">
          {value}
        </text>
      </svg>
      <span className="text-(length:--text-sm) font-medium">
        {name}
        <span className="sr-only"> score {value}</span>
      </span>
    </div>
  );
}

function CheckRow({ check: c }: { check: BlogCheck }) {
  const color = c.state === "ok" ? "var(--live-fg)" : c.state === "warn" ? "var(--warning-fg)" : "var(--error-fg)";
  return (
    <li className="flex items-start gap-2 py-1 text-(length:--text-sm)">
      <svg role="img" aria-label={c.state === "ok" ? "Goed" : c.state === "warn" ? "Waarschuwing" : "Probleem"} width="14" height="14" viewBox="0 0 16 16" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0">
        {c.state === "ok" ? <path d="m3.5 8.5 3 3 6-7" /> : <path d="M8 4v5M8 11.8v.1" />}
      </svg>
      <span className="min-w-0">{c.text}</span>
    </li>
  );
}

// The focus keyword of the post's page, shared with Vindbaarheid (findability.keywords in .rigora/config.json).
// Without a site (no production address or domain yet) there is nowhere to keep it, so the field is not shown.
function FocusKeyword({ path }: { path: string }) {
  const [saved, setSaved] = useState<{ site: string; keyword: string }>();
  const [kw, setKw] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    call<{ site?: string; keyword: string }>("findability.keywordOf", { path }).then(
      (k) => void (k.site && (setSaved({ site: k.site, keyword: k.keyword }), setKw(k.keyword))),
      (e) => setProblem((e as Error).message),
    );
  }, [path]);
  const save = async () => {
    if (!saved || kw.trim() === saved.keyword) return;
    setSaving(true);
    setProblem(undefined);
    try {
      await call("findability.keyword", { site: saved.site, path, keyword: kw });
      const keyword = kw.trim().replace(/\s+/g, " "); // as setKeyword stores it
      setSaved({ ...saved, keyword });
      setKw(keyword);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      {saved && (
        <label className="mt-3 block">
          <span className={label}>Focus-zoekterm</span>
          <input
            value={kw}
            maxLength={100}
            disabled={saving}
            onChange={(e) => setKw(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            placeholder="Waar moet deze post op gevonden worden?"
            className={`${input} disabled:bg-surface`}
          />
        </label>
      )}
      {problem && (
        <div role="alert" className="mt-1.5 text-(length:--text-sm) text-error-fg">
          {problem}
        </div>
      )}
    </>
  );
}

// Nieuwe post: a template and a title; Rigora makes a draft, never a published post.
function NewPost({ onClose, onCreate }: { onClose: () => void; onCreate: (template: string, title: string) => Promise<void> }) {
  const [templates, setTemplates] = useState<BlogTemplate[]>();
  const [chosen, setChosen] = useState<string>();
  const [title, setTitle] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    call<BlogTemplate[]>("blog.templates").then(
      (list) => (setTemplates(list), setChosen(list[0]?.name)),
      (e) => setError((e as Error).message),
    );
  }, []);
  const template = templates?.find((t) => t.name === chosen);
  const shown = title ?? (template && !needsTitle(template) ? template.title : ""); // an example title stays a placeholder
  const submit = async () => {
    if (!template || !shown.trim()) return;
    setBusy(true);
    setError(undefined);
    await onCreate(template.name, shown.trim())
      .catch((e) => setError((e as Error).message))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog title="Nieuwe post" isOpen isBusy={busy} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), submit())} className="mt-4">
        {!templates && !error ? (
          <PanelSkeleton rows={4} />
        ) : (
          <fieldset className="m-0 grid grid-cols-2 gap-2 border-0 p-0">
            <legend className={label}>Sjabloon</legend>
            {templates?.map((t) => (
              <label key={t.name} className={`flex cursor-pointer flex-col rounded-(--radius-sm) border px-3 py-2 ${t.name === chosen ? "border-fg" : "border-line hover:bg-surface"}`}>
                <span className="flex items-center gap-2">
                  <input type="radio" name="blog-template" checked={t.name === chosen} onChange={() => setChosen(t.name)} className="accent-fg" />
                  <span className="font-medium">{t.label}</span>
                  {t.source === "project" && <Badge>project</Badge>}
                </span>
                <span className="mt-0.5 truncate text-(length:--text-sm) text-fg-2">{t.title}</span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="mt-4 block">
          <span className={label}>Titel</span>
          <input value={shown} onChange={(e) => setTitle(e.target.value)} placeholder={template?.title} className={input} />
        </label>
        {error && (
          <div role="alert" className="mt-2.5 text-(length:--text-sm) text-error-fg">
            {error}
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button onPress={onClose} isDisabled={busy}>
            Annuleren
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy || !template || !shown.trim()}>
            Concept maken
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// Sign in with the user's own Payload account; the login goes to the OS keychain, never to a file.
export function Login({ url, message, onLogin }: { url: string; message?: string; onLogin: (s: Secret) => Promise<string | void> }) {
  const [mode, setMode] = useState<"password" | "apiKey">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(message);
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const failed = await onLogin(mode === "apiKey" ? { apiKey: apiKey.trim() } : { email: email.trim(), password });
      if (failed) setError(failed);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid flex-1 place-items-center px-5 py-8">
      <form onSubmit={(e) => (e.preventDefault(), submit())} className="w-72">
        <div className="text-center font-semibold">Inloggen bij Payload</div>
        <div className="mt-1 text-center text-(length:--text-sm) text-fg-2">
          Met je eigen account op <span className={mono}>{url}</span>. Rigora bewaart het in de sleutelhanger van je computer.
        </div>
        <div className="mt-4 flex justify-center">
          <Segmented label="Inloggen met" value={mode} onChange={setMode} options={[{ id: "password", label: "Wachtwoord" }, { id: "apiKey", label: "API-sleutel" }]} />
        </div>
        {mode === "password" ? (
          <>
            <label className="mt-3 block">
              <span className={label}>E-mail</span>
              <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
            </label>
            <label className="mt-2.5 block">
              <span className={label}>Wachtwoord</span>
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
            </label>
          </>
        ) : (
          <label className="mt-3 block">
            <span className={label}>API-sleutel</span>
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} spellCheck={false} className={`${input} ${mono}`} />
          </label>
        )}
        {error && (
          <div role="alert" className="mt-2.5 text-(length:--text-sm) text-error-fg">
            {error}
          </div>
        )}
        <Button type="submit" variant="primary" isDisabled={busy || (mode === "apiKey" ? !apiKey.trim() : !email.trim() || !password)} className="mt-3.5 w-full justify-center">
          Inloggen
        </Button>
      </form>
    </div>
  );
}
