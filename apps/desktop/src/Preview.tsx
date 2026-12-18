import type { ComponentInfo, PreviewStatus } from "@rigora/protocol";
import { Button } from "@rigora/ui";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { call } from "./sidecar.ts";

// Plan 0018: the component as it really looks, bundled by the sidecar and rendered in a sandboxed iframe
// (no same-origin, no network). Until it is ready, or when it cannot render, the sketch shows.

type Failure = Exclude<PreviewStatus, { ok: true }>;
type Build = { ok: true; url: string } | Failure;
type State = { state: "idle" | "loading" } | { state: "frame" | "ready"; url: string } | { state: "failed"; failure: Failure };

const TIMEOUT = 8000;
const mono = "font-(family-name:--font-mono)";
const reasons: Record<Failure["code"], string> = {
  screen: "Screen",
  async: "Async server component",
  private: "Not exported",
  build: "Build failed",
  render: "Render failed",
  timeout: "Render took too long",
  pending: "Render did not finish",
};

// One build per component per index load: a new component list (after a save) asks again.
// `force` renders a component whose last render never finished (it may have frozen the app); card and panel both follow.
const builds = new WeakMap<ComponentInfo, Promise<Build>>();
const forced = new Set<() => void>();
function build(c: ComponentInfo, force = false): Promise<Build> {
  let b = force ? undefined : builds.get(c);
  if (!b) {
    b = call<Build>("preview.build", { file: c.file, name: c.name, force }).catch((error: Error) => ({ ok: false, code: "build", detail: error.message }));
    builds.set(c, b);
    if (force) forced.forEach((f) => f());
  }
  return b;
}

function usePreview(c: ComponentInfo, active: boolean) {
  const [s, setS] = useState<State>({ state: "idle" });
  const [epoch, setEpoch] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const url = s.state === "frame" || s.state === "ready" ? s.url : undefined;

  useEffect(() => {
    const bump = () => setEpoch((n) => n + 1);
    forced.add(bump);
    return () => void forced.delete(bump);
  }, []);

  useEffect(() => {
    if (!active || c.screen) return setS({ state: "idle" });
    let live = true;
    setS({ state: "loading" });
    build(c).then((b) => live && setS(b.ok ? { state: "frame", url: b.url } : { state: "failed", failure: b }));
    return () => void (live = false);
  }, [c, active, epoch]);

  // The frame tells how the render went; no answer in time counts as a failure and removes the frame.
  useEffect(() => {
    if (!url) return;
    const report = (status: PreviewStatus | { cancel: true }) => call("preview.result", { file: c.file, name: c.name, status }).catch(() => {});
    let settled = false;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.data?.rigora !== true) return;
      if (e.data.type === "ready" && !settled) {
        settled = true;
        setS({ state: "ready", url });
        report({ ok: true });
      } else if (e.data.type === "error") {
        settled = true;
        const failure: Failure = { ok: false, code: "render", detail: String(e.data.message ?? "").slice(0, 200) };
        setS({ state: "failed", failure });
        report(failure);
      }
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      setS({ state: "failed", failure: { ok: false, code: "timeout" } });
      report({ ok: false, code: "timeout" });
    }, TIMEOUT);
    addEventListener("message", onMessage);
    return () => {
      clearTimeout(timer);
      removeEventListener("message", onMessage);
      if (!settled) report({ cancel: true }); // scrolled away before it answered: not a render that froze
    };
  }, [url, c]);

  return { s, url, frame, retry: () => void build(c, true) };
}

// Which cards came into view and whether their preview is done (rendered or failed), for the count in the top bar.
// Keyed by component object, so a new component list starts from zero.
const progress = new WeakMap<ComponentInfo, "loading" | "done">();
const watchers = new Set<() => void>();
let version = 0;
function mark(c: ComponentInfo, state?: "loading" | "done") {
  if (state) progress.set(c, state);
  else progress.delete(c);
  version++;
  watchers.forEach((w) => w());
}
const subscribe = (w: () => void) => (watchers.add(w), () => void watchers.delete(w));

export function usePreviewProgress(list: ComponentInfo[]) {
  useSyncExternalStore(subscribe, () => version);
  const states = list.map((c) => progress.get(c));
  return { done: states.filter((s) => s === "done").length, total: states.filter(Boolean).length };
}

// Cards out of view stay sketches; a card scrolled away drops its frame.
function useVisible<T extends Element>() {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return { ref, visible };
}

function Frame({ url, ready, frame, label }: { url: string; ready: boolean; frame: React.RefObject<HTMLIFrameElement | null>; label: string }) {
  return (
    <iframe
      ref={frame}
      src={url}
      title={label}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      tabIndex={-1}
      className={`pointer-events-none absolute inset-0 size-full border-0 motion-safe:transition-opacity motion-safe:duration-300 ${ready ? "" : "opacity-0"}`}
    />
  );
}

// The preview area of a card: the live render when visible and working, otherwise `children` (the sketch).
export function LivePreview({ component: c, children }: { component: ComponentInfo; children: ReactNode }) {
  const { ref, visible } = useVisible<HTMLSpanElement>();
  const { s, url, frame } = usePreview(c, visible);
  const done = s.state === "ready" || s.state === "failed";
  useEffect(() => {
    if (s.state === "idle") return;
    mark(c, done ? "done" : "loading");
    return () => void (progress.get(c) === "loading" && mark(c)); // scrolled away before it finished: not counted
  }, [c, s.state, done]);
  // The sketch pulses while the render is on its way, then the two cross-fade.
  const busy = s.state === "loading" || s.state === "frame";
  return (
    <span ref={ref} className="relative flex size-full items-center justify-center">
      <span className={`flex size-full items-center justify-center motion-safe:transition-opacity motion-safe:duration-300 ${s.state === "ready" ? "opacity-0" : busy ? "motion-safe:animate-pulse" : ""}`}>{children}</span>
      {url && <Frame url={url} ready={s.state === "ready"} frame={frame} label={c.name} />}
    </span>
  );
}

// Detail panel: the same render at the panel's width, the props it used, or why there is none.
export function PreviewDetails({ component: c }: { component: ComponentInfo }) {
  const { s, url, frame, retry } = usePreview(c, true);
  if (c.screen) return null;
  const props = Object.entries(c.example.props);
  const failed = s.state === "failed" ? s.failure : undefined;
  return (
    <div className="border-t border-line pt-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="font-semibold">Preview</span>
        {!failed && props.length > 0 && <span className="text-(length:--text-sm) text-fg-2">{c.example.from === "usage" ? "props from usage" : "props from type"}</span>}
      </div>
      {failed ? (
        <div className="text-(length:--text-sm)">
          <div className="text-fg-2">{reasons[failed.code]}</div>
          {failed.detail && <div className={`${mono} mt-1 break-words text-fg-2`}>{failed.detail}</div>}
          {failed.code === "pending" && (
            <div className="mt-2">
              <Button onPress={retry}>Render</Button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="relative h-40 overflow-hidden rounded-(--radius-sm) border border-line bg-surface">
            {s.state !== "ready" && <div className="absolute inset-0 animate-pulse bg-surface-hover" />}
            {url && <Frame url={url} ready={s.state === "ready"} frame={frame} label={`Preview of ${c.name}`} />}
          </div>
          {props.length > 0 && (
            <div className={`${mono} mt-2 text-(length:--text-sm) leading-[1.7] break-words whitespace-pre-line`}>
              {props.map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n")}
            </div>
          )}
        </>
      )}
    </div>
  );
}
