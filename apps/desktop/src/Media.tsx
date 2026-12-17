import { UPLOAD_MAX } from "@rigora/mcp/content-fields";
import type { BlogMedia, Content, ContentTarget, IndexStatus, MediaFile, MediaPage as Library, MediaUsage, MediaUse, Project } from "@rigora/protocol";
import { Badge, Button, Dialog, ErrorLine, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { Login, type Secret } from "./Blog.tsx";
import { keyName, placeOf, remember, storedLogin, type Target, targetLabel, trusted } from "./payloadPlace.ts";
import { PlaceSwitch, TrustPlace } from "./PlaceSwitch.tsx";
import { call } from "./sidecar.ts";
import { StartDevServer } from "./StartDevServer.tsx";

type Load<T> = { state: "loading" } | { state: "ready"; value: T } | { state: "error"; message: string };

const card = "rounded-(--radius-md) border border-line bg-bg";
const input = "h-(--size-input) w-full rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) outline-none focus:ring-2 focus:ring-accent-4";
const label = "mb-1 block text-(length:--text-sm) font-medium text-fg-2";
const PAGE = 24; // MEDIA_PAGE in the sidecar
const size = (bytes?: number) => (bytes === undefined ? "" : bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toLocaleString("nl-NL", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1024))} kB`);

// Board Media (plan 0062): the photos of the project's upload collections, where each is used, its alt text, uploads,
// and deleting a photo nothing uses. Same places and login as Content.
export function MediaPage({ project, index }: { project: Project; index?: IndexStatus }) {
  const [targets, setTargets] = useState<Target[]>();
  const [target, setTarget] = useState<ContentTarget>(placeOf(project));
  const [load, setLoad] = useState<Load<Content>>({ state: "loading" });
  const [login, setLogin] = useState<{ url: string; value: Secret }>(); // a login only goes to the address it was given for
  const [keychain, setKeychain] = useState<string>();
  const [slug, setSlug] = useState<string>();
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [list, setList] = useState<Load<Library>>({ state: "loading" });
  const [selected, setSelected] = useState<string>();
  const [file, setFile] = useState<File>(); // a new photo, waiting for its alt text
  const [removing, setRemoving] = useState<MediaFile>();
  const chooser = useRef<HTMLInputElement>(null);
  const [usage, setUsage] = useState<MediaUsage>(); // comes after the grid: it reads every record
  const [usageError, setUsageError] = useState<string>();
  const tickets = useRef({ content: 0, list: 0 });
  const [, rerender] = useState(0);
  const ready = index?.state === "ready";
  const current = targets?.find((t) => t.id === target);
  const where = () => ({ target, url: current?.url, secret: current && login?.url === current.url ? login.value : undefined });

  const fetchContent = async (t: Target) => {
    const mine = ++tickets.current.content;
    setLoad({ state: "loading" });
    try {
      const { secret: s, keychain } = await storedLogin(project, t);
      setKeychain(keychain);
      const content = await call<Content | null>("content.get", { target: t.id, url: t.url, secret: s });
      if (mine !== tickets.current.content || !content) return;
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
        setTarget(remember(project, t.id));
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
  const signedIn = content?.state === "ready" && content.signedIn;

  useEffect(() => {
    const t = setTimeout(() => (setSearch(query.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [query]);

  // fresh (Vernieuwen): check the usage again instead of the check of the last minute.
  const fetchList = (fresh = false) => {
    if (!signedIn || !login) return;
    const mine = ++tickets.current.list;
    setList({ state: "loading" });
    setUsage(undefined);
    setUsageError(undefined);
    call<Library>("media.list", { ...where(), collection: slug, page, search }).then(
      (p) => {
        if (mine !== tickets.current.list) return;
        setList({ state: "ready", value: p });
        if (!p.collection || !p.docs.length) return;
        call<MediaUsage>("media.usage", { ...where(), collection: p.collection, ids: p.docs.map((d) => d.id), fresh }).then(
          (u) => mine === tickets.current.list && setUsage(u),
          (e) => mine === tickets.current.list && setUsageError((e as Error).message),
        );
      },
      (e) => mine === tickets.current.list && setList({ state: "error", message: (e as Error).message }),
    );
  };
  useEffect(fetchList, [signedIn, slug, page, search, login, target]);

  const lib = list.state === "ready" ? list.value : undefined;
  const docs = lib?.docs ?? [];
  const shown = docs.find((d) => String(d.id) === selected) ?? docs[0];
  const on = target === "local" ? "" : ` op ${targetLabel[target].toLowerCase()}`;

  // One saved or new photo changes in the page without reading it again.
  const patch = (d: BlogMedia) => setList((l) => (l.state === "ready" ? { state: "ready", value: { ...l.value, docs: l.value.docs.map((x) => (x.id === d.id ? { ...x, ...d, thumb: x.thumb } : x)) } } : l));

  const choose = (next: Target) => {
    setTarget(remember(project, next.id));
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
  const pick = (f?: File) => f && setFile(f);

  return (
    <>
      <TopBar crumbs={[project.name, "Media"]} detail={`Payload · ${targetLabel[target].toLowerCase()}`}>
        {content?.state !== "none" && <PlaceSwitch targets={targets} value={target} onChoose={choose} onTargets={setTargets} />}
        {signedIn && (
          <Button variant="ghost" onPress={signOut}>
            Afmelden
          </Button>
        )}
        {signedIn && lib?.collection && (
          <Button variant="primary" onPress={() => chooser.current?.click()}>
            Uploaden{on}
          </Button>
        )}
      </TopBar>
      <input ref={chooser} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" className="hidden" onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ""))} />

      {load.state === "loading" ? (
        <Panel title="Media">
          <PanelSkeleton />
        </Panel>
      ) : load.state === "error" ? (
        <Panel title="Media">
          <PanelState error title="Media kon niet worden gelezen" text={load.message}>
            <Button onPress={start}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : content!.state === "none" ? (
        <Panel title="Media">
          <PanelState title="Geen Payload gevonden" text="Rigora toont hier de foto's van Payload zodra de index er een vindt.">
            <Button onPress={start}>Opnieuw</Button>
          </PanelState>
        </Panel>
      ) : content!.state === "offline" ? (
        <Panel title="Media">
          <PanelState title={target === "local" ? "De dev-server draait niet" : `${targetLabel[target]} antwoordt niet`} text={target === "local" ? `Rigora leest de foto's via ${content!.url}.` : `Rigora bereikt ${content!.url} niet.`}>
            {target === "local" ? <StartDevServer expected={content!.url} onReady={() => fetchContent(current!)} /> : <Button onPress={() => fetchContent(current!)}>Opnieuw</Button>}
          </PanelState>
        </Panel>
      ) : target !== "local" && !trusted(content!.url) ? (
        <Panel title="Media">
          <TrustPlace target={target} url={content!.url} onTrust={() => rerender((n) => n + 1)} />
        </Panel>
      ) : content!.state === "login" || !signedIn ? (
        <Panel title="Media">
          <Login
            url={content!.url}
            message={keychain ?? (content!.state === "login" ? content!.message : undefined)}
            onLogin={async (s) => {
              const mine = tickets.current.content;
              const t = current!;
              const answer = await call<Content | null>("content.get", { target: t.id, url: t.url, secret: s });
              if (mine !== tickets.current.content) return;
              if (answer?.state !== "ready") return answer?.state === "login" ? (answer.message ?? "Payload vraagt nog steeds om in te loggen") : "Payload antwoordt niet meer";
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
      ) : list.state === "ready" && !lib?.collection ? (
        <Panel title="Media">
          <PanelState title="Geen foto's in dit project" text="Rigora toont hier de foto's zodra een veld van Payload naar een upload-collectie wijst." />
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 items-start gap-3">
          <section aria-label="Foto's" className={`${card} flex min-w-0 flex-1 flex-col overflow-hidden`}>
            <div className="flex flex-wrap items-center gap-2 px-3.5 pt-3 pb-1.5">
              <h2 className="m-0 mr-auto text-(length:--text-ui) font-semibold">Foto's</h2>
              {usage && !usage.complete && (
                <span title={`Rigora las ${usage.checked.toLocaleString("nl-NL")} records; daarbuiten is "Niet gebruikt" niet zeker.`}>
                  <Badge tone="warning">Niet alles nagekeken</Badge>
                </span>
              )}
              <Button variant="ghost" isDisabled={list.state === "loading" || (!!docs.length && !usage && !usageError)} onPress={() => fetchList(true)}>
                Vernieuwen
              </Button>
              {lib && lib.collections.length > 1 && (
                <Segmented label="Collectie" value={lib.collection} onChange={(s) => (setSlug(s), setSelected(undefined), setPage(1), setQuery(""), setSearch(""))} options={lib.collections.map((c) => ({ id: c, label: c }))} />
              )}
              <label className="flex h-(--size-input) items-center gap-1.5 rounded-(--radius-sm) border border-line px-2 text-fg-2 focus-within:ring-2 focus-within:ring-accent-4">
                <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
                  <circle cx="7" cy="7" r="4.5" />
                  <path d="m10.5 10.5 3 3" />
                </svg>
                <span className="sr-only">Zoek op bestandsnaam</span>
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Zoek op bestandsnaam" className="w-40 border-0 bg-transparent text-fg outline-none" />
              </label>
            </div>
            {list.state === "loading" ? (
              <PanelSkeleton />
            ) : list.state === "error" ? (
              <PanelState error title="De foto's konden niet worden gelezen" text={list.message}>
                <Button onPress={() => fetchList()}>Opnieuw</Button>
              </PanelState>
            ) : !docs.length ? (
              search ? (
                <PanelState title="Niets gevonden" text={`Geen foto's met "${search}" in de bestandsnaam.`}>
                  <Button onPress={() => setQuery("")}>Zoekterm wissen</Button>
                </PanelState>
              ) : (
                <PanelState title="Nog geen foto's" text="Een nieuwe foto verschijnt hier na Uploaden.">
                  <Button variant="primary" onPress={() => chooser.current?.click()}>
                    Uploaden{on}
                  </Button>
                </PanelState>
              )
            ) : (
              <>
                <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 px-3.5 pt-1.5 pb-3.5">
                  {docs.map((d) => {
                    const active = d === shown;
                    return (
                      <li key={String(d.id)} className="min-w-0">
                        <button type="button" aria-current={active ? "true" : undefined} onClick={() => setSelected(String(d.id))} className={`block w-full rounded-(--radius-sm) p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${active ? "bg-surface-hover" : "hover:bg-surface"}`}>
                          <Thumb doc={d} />
                          <span className={`mt-1.5 block truncate text-(length:--text-sm) ${active ? "font-semibold" : "font-medium"}`}>{d.filename ?? `#${d.id}`}</span>
                          <span className="flex items-center gap-1.5 text-(length:--text-sm) text-fg-2 tabular-nums">
                            <span className="mr-auto truncate">{d.width && d.height ? `${d.width} × ${d.height}` : size(d.filesize)}</span>
                            {usage?.uses[String(d.id)]?.length === 0 && <Badge>Niet gebruikt</Badge>}
                            {d.large && <Badge tone="warning">Groot</Badge>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {lib && lib.pages > 1 && (
                  <div className="flex items-center justify-end gap-2 border-t border-line px-3.5 py-2 text-(length:--text-sm) text-fg-2 tabular-nums">
                    <span className="mr-auto">
                      {((lib.page - 1) * PAGE + 1).toLocaleString("nl-NL")}–{((lib.page - 1) * PAGE + docs.length).toLocaleString("nl-NL")} van {lib.total.toLocaleString("nl-NL")}
                    </span>
                    <Button isDisabled={page <= 1} onPress={() => (setPage(page - 1), setSelected(undefined))}>
                      Vorige
                    </Button>
                    <Button isDisabled={page >= lib.pages} onPress={() => (setPage(page + 1), setSelected(undefined))}>
                      Volgende
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
          {lib && shown && (
            <Detail
              key={`${lib.collection}\0${String(shown.id)}`}
              doc={shown}
              lib={lib}
              uses={usage?.uses[String(shown.id)]}
              complete={!!usage?.complete}
              usageError={usageError}
              access={where()}
              on={on}
              onSaved={patch}
              onRemove={() => setRemoving(shown)}
              onOpen={() => current && invoke("open_url", { url: `${current.url}/admin/collections/${encodeURIComponent(lib.collection)}/${encodeURIComponent(String(shown.id))}` })}
            />
          )}
        </div>
      )}

      {file && lib && (
        <Upload
          file={file}
          alt={lib.alt}
          on={on}
          send={(data, alt) => call<BlogMedia>("content.upload", { ...where(), collection: lib.collection, name: file.name, type: file.type, data, alt })}
          onClose={() => setFile(undefined)}
          onDone={(made) => {
            setFile(undefined);
            setSelected(String(made.id));
            if (page === 1 && !search) fetchList();
            else (setPage(1), setQuery(""));
          }}
        />
      )}
      {removing && lib && (
        <Remove
          doc={removing}
          on={on}
          send={() => call<null>("media.delete", { ...where(), collection: lib.collection, id: String(removing.id) })}
          onClose={() => setRemoving(undefined)}
          onDone={() => {
            setRemoving(undefined);
            setSelected(undefined);
            fetchList(true);
          }}
        />
      )}
    </>
  );
}

function Thumb({ doc, big }: { doc: BlogMedia; big?: boolean }) {
  const box = `block w-full rounded-(--radius-sm) border border-line ${big ? "aspect-[4/3] object-contain bg-surface" : "aspect-square object-cover"}`;
  return doc.thumb ? <img src={doc.thumb} alt={doc.alt ?? ""} className={box} /> : <span className={`${box} flex items-center justify-center bg-surface text-(length:--text-sm) text-fg-2`}>Geen voorbeeld</span>;
}

// One photo: a larger preview, its alt text, where it is used, and Verwijderen when nothing uses it.
// uses: undefined while the usage is being checked.
function Detail({ doc, lib, uses, complete, usageError, access, on, onSaved, onRemove, onOpen }: { doc: MediaFile; lib: Library; uses?: MediaUse[]; complete: boolean; usageError?: string; access: object; on: string; onSaved: (d: BlogMedia) => void; onRemove: () => void; onOpen: () => void }) {
  const [big, setBig] = useState<BlogMedia>();
  const [alt, setAlt] = useState(doc.alt ?? "");
  const [base, setBase] = useState(doc.updatedAt); // the alt text's edit starts from this version
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let live = true;
    call<BlogMedia>("media.file", { ...access, collection: lib.collection, id: String(doc.id) }).then(
      (d) => live && setBig(d),
      () => {}, // the thumbnail stays
    );
    return () => void (live = false);
  }, []);
  const save = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const d = await call<BlogMedia>("media.alt", { ...access, collection: lib.collection, id: String(doc.id), alt, base });
      setBase(d.updatedAt);
      setSaved(true);
      onSaved(d);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const unused = uses?.length === 0;
  return (
    <aside aria-label="Foto" className={`${card} flex w-[300px] shrink-0 flex-col gap-3 p-4`}>
      <Thumb doc={big ?? doc} big />
      <div>
        <h2 className="m-0 truncate text-(length:--text-md) font-semibold tracking-tight">{doc.filename ?? `#${doc.id}`}</h2>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-(length:--text-sm) text-fg-2 tabular-nums">
          <span className="mr-auto">{[doc.width && doc.height ? `${doc.width} × ${doc.height} px` : "", size(doc.filesize)].filter(Boolean).join(" · ")}</span>
          {unused && <Badge>Niet gebruikt</Badge>}
          {doc.large && <Badge tone="warning">Groot</Badge>}
        </div>
      </div>
      {lib.alt && (
        <form onSubmit={(e) => (e.preventDefault(), void save())}>
          <label className="block">
            <span className={label}>Alt-tekst</span>
            <input value={alt} maxLength={1000} disabled={busy} onChange={(e) => (setAlt(e.target.value), setSaved(false))} className={input} />
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <Button type="submit" isDisabled={busy || alt === (doc.alt ?? "")}>
              Alt-tekst opslaan{on}
            </Button>
            {saved && alt === (doc.alt ?? "") && <span className="text-(length:--text-sm) text-fg-2">Opgeslagen</span>}
          </div>
        </form>
      )}
      <div>
        <span className={label}>Gebruikt in</span>
        {usageError ? (
          <ErrorLine>{usageError}</ErrorLine>
        ) : !uses ? (
          <PanelSkeleton rows={2} slow="Rigora leest alle records…" />
        ) : unused ? (
          <div className="text-(length:--text-sm) text-fg-2">{complete ? "Geen record" : "Geen record gevonden; niet alles nagekeken"}</div>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {uses.map((u) => (
              <li key={`${u.collection}\0${String(u.id ?? "")}`} className="flex items-baseline justify-between gap-2 text-(length:--text-ui)">
                <span className="min-w-0 truncate">{u.title}</span>
                <span className="shrink-0 text-(length:--text-sm) text-fg-2">{u.collection}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {problem && <ErrorLine>{problem}</ErrorLine>}
      <div className="flex flex-wrap gap-2">
        <Button onPress={onOpen}>Open in Payload</Button>
        {unused && complete && (
          <Button variant="ghost" onPress={onRemove}>
            Verwijderen
          </Button>
        )}
      </div>
    </aside>
  );
}

// A new photo from the computer, with its alt text when the collection has one; stored in Payload on the click.
function Upload({ file, alt: needsAlt, on, send, onClose, onDone }: { file: File; alt: boolean; on: string; send: (data: string, alt: string) => Promise<BlogMedia>; onClose: () => void; onDone: (made: BlogMedia) => void }) {
  const [alt, setAlt] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(file.size > UPLOAD_MAX ? "Deze foto is groter dan 10 MB" : undefined);
  const submit = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("Dit bestand kon niet worden gelezen"));
        reader.readAsDataURL(file);
      });
      onDone(await send(data, alt));
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Foto uploaden" isOpen isBusy={busy} onClose={onClose}>
      <form onSubmit={(e) => (e.preventDefault(), void submit())} className="mt-4">
        <div className="truncate text-(length:--text-ui)">{file.name}</div>
        {needsAlt && (
          <label className="mt-3 block">
            <span className={label}>Alt-tekst</span>
            <input autoFocus value={alt} maxLength={1000} disabled={busy} onChange={(e) => setAlt(e.target.value)} className={input} />
          </label>
        )}
        {problem && <ErrorLine className="mt-2.5">{problem}</ErrorLine>}
        <div className="mt-5 flex justify-end gap-2">
          <Button onPress={onClose} isDisabled={busy}>
            Annuleren
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy || file.size > UPLOAD_MAX || (needsAlt && !alt.trim())}>
            Uploaden{on}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// Verwijderen asks first: the file name, and that it cannot be undone (decision 0090).
function Remove({ doc, on, send, onClose, onDone }: { doc: MediaFile; on: string; send: () => Promise<unknown>; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const confirm = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await send();
      onDone();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Foto verwijderen" isOpen isBusy={busy} onClose={onClose}>
      <p className="mt-3 mb-0 text-(length:--text-ui)">
        <span className="font-medium">{doc.filename ?? `#${doc.id}`}</span> wordt uit Payload{on} verwijderd. Geen record gebruikt deze foto. Dit kan niet ongedaan worden gemaakt.
      </p>
      {problem && <ErrorLine className="mt-2.5">{problem}</ErrorLine>}
      <div className="mt-5 flex justify-end gap-2">
        <Button autoFocus onPress={onClose} isDisabled={busy}>
          Annuleren
        </Button>
        <Button variant="primary" onPress={confirm} isDisabled={busy}>
          Verwijderen{on}
        </Button>
      </div>
    </Dialog>
  );
}
