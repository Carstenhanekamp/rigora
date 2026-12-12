import { Fragment, type ReactNode } from "react";

// The whole bar is a drag region for the window (Tauri); buttons inside stay clickable.
export function TopBar({ crumbs, detail, children }: { crumbs: string[]; detail?: string; children?: ReactNode }) {
  return (
    <header data-tauri-drag-region className="flex h-(--size-topbar) shrink-0 items-center gap-3 px-2">
      <nav aria-label="Kruimelpad" data-tauri-drag-region className="whitespace-nowrap text-(length:--text-md) text-fg-2">
        {crumbs.map((crumb, i) => (
          <Fragment key={i}>
            {i > 0 && <span aria-hidden="true"> › </span>}
            <span className={i === crumbs.length - 1 ? "font-medium text-fg" : undefined}>{crumb}</span>
          </Fragment>
        ))}
      </nav>
      {detail && <div className="min-w-0 truncate text-(length:--text-sm) tabular-nums text-fg-2">{detail}</div>}
      <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
    </header>
  );
}
