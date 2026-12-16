import { useId, type ReactNode } from "react";
import { Button, Header, Menu, MenuItem, MenuSection, MenuTrigger, Popover, Separator } from "react-aria-components";
import { Badge } from "./Badge.tsx";

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  count?: number;
  countTone?: "error" | "warning" | "neutral"; // default error
}

export interface NavSection {
  label?: string;
  items: NavItem[];
}

export interface SidebarProps {
  project?: { name: string; detail: string };
  recent: { path: string; name: string; current?: boolean }[]; // the open project first, with current: true
  onOpenProject: () => void;
  onSwitchProject: (path: string) => void;
  nav: NavSection[];
  active: string;
  onNavigate: (id: string) => void;
  user?: string;
  onSettings?: () => void; // the gear on the account card (board Instellingen)
  search?: { onPress: () => void; shortcut: string }; // the Zoeken field, opens the search palette
  running?: { id: string; label: string; detail: string; onPress: () => void }[]; // what runs now, one line each above the status
  status?: { tone: "busy" | "ok" | "error"; text: string; detail?: string; title?: string; onPress?: () => void; action?: string }; // action: what a press does
}

const dots = { busy: "bg-fg-3 animate-pulse", ok: "bg-live-dot", error: "bg-error-fg" };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

const menuItem = "flex min-h-8 items-center gap-2.5 rounded-lg px-2 py-1 font-medium outline-none focus:bg-surface-hover";

// Floating sidebar card from the Main board. The top strip leaves room for the
// macOS traffic lights and drags the window.
export function Sidebar(props: SidebarProps) {
  const { project, user } = props;
  const current = props.recent.find((p) => p.current)?.path;
  return (
    <aside
      aria-label="Hoofdnavigatie"
      className="flex w-(--size-sidebar) shrink-0 flex-col gap-3 rounded-(--radius-sidebar) bg-surface p-3 text-(length:--text-ui-shell) shadow-(--shadow-sidebar)"
    >
      <div data-tauri-drag-region className="h-3.5" />

      <MenuTrigger>
        <Button aria-label="Project wisselen" className="flex items-center gap-2.5 rounded-(--radius-card) p-1.5 text-left outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent-4 data-pressed:bg-surface-hover">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-linear-to-b from-accent-6 to-black font-semibold text-white">
            {(project?.name ?? "?")[0].toLowerCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{project?.name ?? "Geen project"}</span>
            <span className="block truncate text-(length:--text-sm) text-fg-2">{project?.detail ?? "Open een map"}</span>
          </span>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="var(--text-3)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 8 4-4 4 4M6 12l4 4 4-4" />
          </svg>
        </Button>
        <Popover placement="bottom start" offset={6} className="w-(--trigger-width) rounded-[14px] bg-bg p-1.5 shadow-[0_12px_32px_rgba(0,0,0,.12),0_0_0_1px_var(--line)]">
          <Menu
            className="flex flex-col gap-0.5 text-(length:--text-ui) outline-none"
            onAction={(key) => (key === "open" ? props.onOpenProject() : key !== current && props.onSwitchProject(String(key)))}
          >
            {props.recent.length > 0 && (
              // Single selection only for the check mark and aria-checked on the open project; picking one switches.
              <MenuSection selectionMode="single" selectedKeys={current ? [current] : []}>
                <Header className="px-2 pt-2 pb-0.5 text-(length:--text-sm) font-medium text-fg-3">Projecten</Header>
                {props.recent.map((p) => (
                  <MenuItem key={p.path} id={p.path} textValue={p.name} className={menuItem}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{p.name}</span>
                      <small className="block truncate font-mono text-(length:--text-xs) font-normal text-fg-2">{p.path}</small>
                    </span>
                    {p.current && (
                      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-fg">
                        <path d="m5 10.5 3.2 3L15 6.5" />
                      </svg>
                    )}
                  </MenuItem>
                ))}
              </MenuSection>
            )}
            {props.recent.length > 0 && <Separator className="mx-1.5 my-1 h-px bg-line" />}
            <MenuItem id="open" className={menuItem}>
              <span className="grid size-6 place-items-center rounded-[7px] bg-surface-hover text-fg-2">
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M10 4.5v11M4.5 10h11" />
                </svg>
              </span>
              Project toevoegen…
            </MenuItem>
          </Menu>
        </Popover>
      </MenuTrigger>

      {props.search && (
        <button
          type="button"
          onClick={props.search.onPress}
          className="flex items-center gap-2 rounded-full bg-surface-hover px-2.5 py-2 text-left text-fg-2 outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent-4"
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="9" cy="9" r="5.5" />
            <path d="m13.2 13.2 4 4" />
          </svg>
          <span className="text-(length:--text-md)">Zoeken</span>
          <kbd className="ml-auto rounded-(--radius-sm) bg-tile px-1.5 py-px font-sans text-(length:--text-xs) text-fg-2 shadow-[0_1px_1px_rgb(0_0_0/.05)]">{props.search.shortcut}</kbd>
        </button>
      )}

      {/* Scrolls on short windows, without a bar: WebKit draws it over the active item. */}
      <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {props.nav.map((section, n) => (
          <NavGroup key={section.label ?? n} label={section.label}>
            {section.items.map((item) => {
              const on = item.id === props.active;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={on ? "page" : undefined}
                  onClick={() => props.onNavigate(item.id)}
                  className={`flex items-center justify-between rounded-(--radius-md) px-2 py-[7px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent-4 ${
                    on ? "bg-linear-to-b from-accent-5 to-accent-6 text-white shadow-[0_0_0_1px_var(--accent-6)]" : "text-fg-2 hover:bg-surface-hover hover:text-fg"
                  }`}
                >
                  <span className={`flex items-center gap-2 ${on ? "" : "[&_svg]:text-fg-3"}`}>
                    {item.icon}
                    {item.label}
                  </span>
                  {item.count ? <Badge tone={item.countTone ?? "error"}>{item.count}</Badge> : null}
                </button>
              );
            })}
          </NavGroup>
        ))}
      </nav>

      {/* One card: a line per action that runs, then the index. */}
      {(props.status || !!props.running?.length) && (
        <div className="flex shrink-0 flex-col rounded-(--radius-md) bg-inner">
          {!!props.running?.length && (
            <section aria-label="Bezig" className="flex max-h-32 flex-col overflow-y-auto p-1 pb-0">
              {props.running.map((r) => (
                <button key={r.id} type="button" title={`${r.label}: ${r.detail}`} onClick={r.onPress} className="flex shrink-0 items-center gap-2.5 rounded-(--radius-sm) px-2 py-1 text-left outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent-4">
                  <span aria-hidden="true" className="orbit-dot size-2 shrink-0 rounded-full bg-tile" />
                  <span className="min-w-0 flex-1 truncate text-(length:--text-ui) font-medium">{r.label}</span>
                  <span className="shrink-0 text-(length:--text-sm) text-fg-2 tabular-nums">{r.detail}</span>
                </button>
              ))}
            </section>
          )}
          {props.status && (
            <div role="status" title={props.status.title} className="group relative flex items-center gap-2.5 px-3 py-2">
              <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${dots[props.status.tone]}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-(length:--text-ui) font-medium">{props.status.text}</span>
                {props.status.detail && <span className="block truncate text-(length:--text-sm) text-fg-2">{props.status.detail}</span>}
              </span>
              {props.status.onPress && (
                <>
                  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-fg-3 group-hover:text-fg">
                    <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9L13.5 5.7M13.5 2.5v3.2h-3.2" />
                  </svg>
                  <button type="button" aria-label={props.status.action} title={props.status.title} onClick={props.status.onPress} className="absolute inset-0 cursor-pointer rounded-(--radius-md) outline-none focus-visible:ring-2 focus-visible:ring-accent-4" />
                </>
              )}
            </div>
          )}
        </div>
      )}

      {(user || props.onSettings) && (
        <div className="flex items-center gap-2.5 rounded-(--radius-md) bg-inner px-2.5 py-2">
          {user && (
            <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-linear-to-b from-accent-5 to-accent-6 text-(length:--text-xs) font-semibold text-white">
              {initials(user)}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-(length:--text-ui) font-medium">{user ?? "Lokaal"}</span>
            {user && <span className="block truncate text-(length:--text-sm) text-fg-2">Lokaal</span>}
          </span>
          {props.onSettings && (
            <button
              type="button"
              aria-label="Instellingen"
              title="Instellingen"
              aria-current={props.active === "settings" ? "page" : undefined}
              onClick={props.onSettings}
              className={`grid size-7 shrink-0 place-items-center rounded-full outline-none hover:bg-surface-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-accent-4 ${props.active === "settings" ? "bg-surface-hover text-fg" : "text-fg-2"}`}
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="10" cy="10" r="2.2" />
                <circle cx="10" cy="10" r="5.2" />
                <path strokeWidth="2.4" d="M10 2.9v1.6M10 15.5v1.6M2.9 10h1.6M15.5 10h1.6M4.98 4.98l1.13 1.13M13.89 13.89l1.13 1.13M4.98 15.02l1.13-1.13M13.89 6.11l1.13-1.13" />
              </svg>
            </button>
          )}
        </div>
      )}
    </aside>
  );
}

// One group per section; the heading names the group and is not focusable.
function NavGroup({ label, children }: { label?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={label ? id : undefined} className="flex flex-col gap-0.5">
      {label && (
        <div id={id} className="px-2 pt-2.5 pb-0.5 text-(length:--text-sm) font-medium text-fg-3">
          {label}
        </div>
      )}
      {children}
    </div>
  );
}
