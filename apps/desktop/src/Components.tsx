import type { ComponentInfo, Project, SimilarComponent } from "@rigora/protocol";
import { Button, Panel, PanelSkeleton, PanelState, Segmented, TopBar } from "@rigora/ui";
import { useState } from "react";
import { openFile } from "./editor.ts";
import { LivePreview, PreviewDetails, usePreviewProgress } from "./Preview.tsx";
import { LivePage } from "./LivePage.tsx";

export type ComponentsLoad = { state: "loading" } | { state: "ready"; components: ComponentInfo[] } | { state: "error"; message: string };
type Kind = "all" | "components" | "screens";

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const keyOf = (c: ComponentInfo) => `${c.file}#${c.name}`;
const short = (file: string) => file.split("/").slice(-2).join("/");
const reasons: Record<SimilarComponent["reason"], string> = { props: "same props", shape: "same structure", name: "different shape" };
const mono = "font-(family-name:--font-mono)";
const promptFor = (project: string, c: ComponentInfo, all: ComponentInfo[]) =>
  [
    `${c.screen ? "Screen" : "Component"} ${c.name} in ${project} (${c.file}).`,
    `Props: ${c.propTypes.join(", ") || "none"}. Used in: ${c.usedIn.join(", ") || "no page"}.`,
    ...(c.duplicate ? ["This looks like a copy of a component that is used more often; see if they can be merged."] : []),
    ...(c.similar.length ? [`Looks like: ${c.similar.map((s) => `${all.find((x) => keyOf(x) === s.key)?.name ?? s.key} (${reasons[s.reason]})`).join(", ")}.`] : []),
    `Use rigora_list_components (name: "${c.name}") for the details and reuse what is already there. What I want to change:`,
  ].join("\n");

// Componenten board: every component and screen as a card, near-duplicates marked, details on the right.
export function ComponentsPage({
  project,
  load,
  onRetry,
  onShowInGraph,
}: {
  project: Project;
  load: ComponentsLoad;
  onRetry: () => void;
  onShowInGraph: (route: string, component: string) => void;
}) {
  const [kind, setKind] = useState<Kind>("all");
  const [selected, setSelected] = useState<string>();
  const [copied, setCopied] = useState(false);

  const all = load.state === "ready" ? load.components : [];
  const screens = all.filter((c) => c.screen).length;
  // Most used first, as on the board; copies sit next to what they copy.
  const shown = all
    .filter((c) => kind === "all" || (kind === "screens") === c.screen)
    .sort((a, b) => b.usedIn.length - a.usedIn.length || a.name.localeCompare(b.name));
  const current = shown.find((c) => keyOf(c) === selected) ?? shown[0];
  const previews = usePreviewProgress(shown);
  const loading = previews.done < previews.total ? ` · previews ${previews.done} of ${previews.total}` : "";

  return (
    <>
      <TopBar crumbs={[project.name, "Components"]} detail={load.state === "ready" ? `${count(all.length - screens, "component", "components")} · ${count(screens, "screen", "screens")}${loading}` : undefined}>
        {all.length > 0 && (
          <Segmented
            label="Type"
            value={kind}
            onChange={setKind}
            options={[
              { id: "all", label: "All" },
              { id: "components", label: "Components" },
              { id: "screens", label: "Screens" },
            ]}
          />
        )}
        {current && (
          <Button
            variant="primary"
            onPress={() => navigator.clipboard.writeText(promptFor(project.name, current, all)).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)), console.error)}
          >
            {copied ? "Copied" : "Copy prompt"}
          </Button>
        )}
      </TopBar>

      {!current && all.length > 0 ? (
        <Panel title="Components">
          <PanelState title={kind === "screens" ? "No screens found" : "Only screens found"} text="Rigora reads the pages of the Next.js app router in app/ or src/app/." />
        </Panel>
      ) : !current ? (
        <Panel title="Components">
          {load.state === "loading" && <PanelSkeleton />}
          {load.state === "error" && (
            <PanelState error title="Could not read the components" text={load.message}>
              <Button onPress={onRetry}>Try again</Button>
            </PanelState>
          )}
          {load.state === "ready" && <PanelState title="No components found" text="Rigora looks for React components: functions with a capital letter that return JSX." />}
        </Panel>
      ) : (
        <div className="flex min-h-0 flex-1 gap-3">
          <section aria-label="Components" className="grid min-w-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 overflow-y-auto pb-2">
            {shown.map((c) => (
              <Card key={keyOf(c)} component={c} selected={c === current} onSelect={() => setSelected(keyOf(c))} />
            ))}
          </section>
          <Details
            component={current}
            all={all}
            onSelect={setSelected}
            onOpen={() => openFile(project.path, current.file).catch(console.error)}
            onShowInGraph={current.usedIn[0] ? () => onShowInGraph(current.usedIn[0], keyOf(current)) : undefined}
          />
        </div>
      )}
    </>
  );
}

function Card({ component: c, selected, onSelect }: { component: ComponentInfo; selected: boolean; onSelect: () => void }) {
  const border = selected ? "border-transparent outline-[1.5px] -outline-offset-[1.5px] outline-fg-2" : c.duplicate ? "border-dashed border-warning-fg" : "border-line";
  // The button lies over the card instead of around it: the preview's iframe may not sit inside a button.
  return (
    <div className={`relative flex flex-col overflow-hidden rounded-(--radius-md) border bg-bg text-left has-[button:focus-visible]:ring-2 has-[button:focus-visible]:ring-accent-4 ${border}`}>
      <div aria-hidden="true" className="flex h-24 items-center justify-center overflow-hidden bg-surface px-3">
        <LivePreview component={c}>
          <Sketch component={c} />
        </LivePreview>
      </div>
      <div className="w-full px-3 py-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate font-semibold">{c.name}</span>
          {c.duplicate && <span className="shrink-0 rounded-(--radius-sm) bg-warning-bg px-1.5 text-(length:--text-xs) text-warning-fg">duplicate</span>}
        </div>
        <div className={`${mono} truncate text-(length:--text-xs) text-fg-2`} title={c.file}>
          {short(c.file)} · {c.screen ? c.usedIn[0] : count(c.usedIn.length, "screen", "screens")}
        </div>
      </div>
      <button onClick={onSelect} aria-current={selected ? "true" : undefined} aria-label={c.name} title={c.file} className="absolute inset-0 outline-none" />
    </div>
  );
}

// Decision 0009: a sketch from the JSX (outermost tag and first text); since decision 0017 the fallback for the live render.
function Sketch({ component: c }: { component: ComponentInfo }) {
  const text = c.text ?? c.name;
  switch (c.root) {
    case "button":
      return <span className="max-w-full truncate rounded-(--radius-sm) bg-fg px-3.5 py-1.5 font-medium text-bg">{text}</span>;
    case "a":
      return <span className="max-w-full truncate underline underline-offset-2">{text}</span>;
    case "input":
    case "textarea":
    case "select":
      return <span className="w-32 truncate rounded-(--radius-sm) border border-line bg-bg px-2.5 py-1.5 text-fg-2">{text}</span>;
    case "img":
    case "svg":
    case "video":
      return <span className="size-12 rounded-(--radius-sm) bg-surface-hover" />;
    case "table":
    case "ul":
    case "ol":
      return (
        <span className="flex w-36 flex-col gap-1.5">
          {[100, 100, 100, 70].map((w, i) => (
            <span key={i} style={{ width: `${w}%` }} className={`h-1.5 rounded-full ${i ? "bg-line" : "bg-fg-3"}`} />
          ))}
        </span>
      );
    default:
      return (
        <span className="flex w-36 flex-col gap-1.5 rounded-(--radius-sm) border border-line bg-bg p-2.5">
          {c.text ? <span className="truncate text-(length:--text-xs)">{c.text}</span> : <span className="h-1.5 w-3/4 rounded-full bg-fg-3" />}
          <span className="h-1.5 w-1/2 rounded-full bg-line" />
        </span>
      );
  }
}

function Details({
  component: c,
  all,
  onSelect,
  onOpen,
  onShowInGraph,
}: {
  component: ComponentInfo;
  all: ComponentInfo[];
  onSelect: (key: string) => void;
  onOpen: () => void;
  onShowInGraph?: () => void;
}) {
  const section = "border-t border-line pt-3";
  return (
    <aside aria-label="Details" className="flex w-72 shrink-0 flex-col gap-3.5 overflow-y-auto rounded-(--radius-md) border border-line bg-bg p-4">
      <div>
        <div className="text-(length:--text-sm) font-medium text-fg-2">{c.screen ? "Screen" : "Component"}</div>
        <h2 className="m-0 mt-0.5 truncate text-(length:--text-md) font-semibold">{c.name}</h2>
        <div className={`${mono} break-all text-(length:--text-sm) text-fg-2`}>{c.file}</div>
      </div>
      {c.variants.length > 0 && (
        <div className={section}>
          <div className="mb-2 font-semibold">Variants</div>
          <div className="flex flex-wrap gap-1.5">
            {c.variants.map((v) => (
              <span key={v} className="rounded-(--radius-sm) border border-line px-2.5 py-1">
                {v}
              </span>
            ))}
          </div>
        </div>
      )}
      <PreviewDetails key={keyOf(c)} component={c} />
      <div className={section}>
        <div className="mb-1.5 font-semibold">Props</div>
        <div className={`${mono} text-(length:--text-sm) leading-[1.7] break-words whitespace-pre-line`}>{c.propTypes.join("\n") || "none"}</div>
      </div>
      <div className={section}>
        <div className="mb-1.5 font-semibold">Used in</div>
        <div className={`${mono} text-(length:--text-sm) leading-[1.7] whitespace-pre-line`}>{c.usedIn.join("\n") || "no page"}</div>
      </div>
      {c.screen && c.usedIn[0] && <LivePage key={c.usedIn[0]} route={c.usedIn[0]} />}
      {c.similar.length > 0 && (
        <div className={section}>
          <div className="mb-1.5 font-semibold">Looks like</div>
          {c.similar.map((s) => {
            const other = all.find((x) => keyOf(x) === s.key);
            return (
              <button key={s.key} onClick={() => onSelect(s.key)} title={s.key.split("#")[0]} className="flex w-full justify-between gap-2 rounded-(--radius-sm) py-0.5 text-left hover:bg-surface">
                <span className="truncate">{other?.name ?? s.key}</span>
                <span className="shrink-0 text-fg-2">{reasons[s.reason]}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        <Button onPress={onOpen}>Open in editor</Button>
        {onShowInGraph && <Button onPress={onShowInGraph}>Show in graph</Button>}
      </div>
    </aside>
  );
}
