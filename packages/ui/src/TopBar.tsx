import { Fragment, type ReactNode } from "react";

// The whole bar is a drag region for the window (Tauri); buttons inside stay clickable.
// Too narrow: the detail shortens first, then the buttons go to a second row, so none falls off the window.
export function TopBar({ crumbs, detail, children }: { crumbs: string[]; detail?: string; children?: ReactNode }) {
  return (
    <header data-tauri-drag-region className="flex min-h-(--size-topbar) shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-2">
      <nav aria-label="Kruimelpad" data-tauri-drag-region className="whitespace-nowrap text-(length:--text-md) text-fg-2">
        {crumbs.map((crumb, i) => (
          <Fragment key={i}>
            {i > 0 && <span aria-hidden="true"> › </span>}
            <span className={i === crumbs.length - 1 ? "font-medium text-fg" : undefined}>{crumb}</span>
          </Fragment>
        ))}
      </nav>
      {detail && <div className="min-w-0 flex-1 truncate text-(length:--text-sm) tabular-nums text-fg-2">{detail}</div>}
      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">{children}</div>
    </header>
  );
}
