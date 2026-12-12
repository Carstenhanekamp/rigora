import type { ReactNode } from "react";

// White work card with a hairline and a 40 px header (Toestanden board).
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-h-64 flex-col overflow-hidden rounded-(--radius-md) border border-line bg-bg">
      <div className="flex h-10 shrink-0 items-center border-b border-line px-3.5">
        <h2 className="m-0 text-(length:--text-ui) font-semibold">{title}</h2>
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
    </section>
  );
}

// Empty and error state: one line on what goes here or what went wrong, and the actions.
export function PanelState({ title, text, error, children }: { title: string; text?: string; error?: boolean; children?: ReactNode }) {
  return (
    <div role={error ? "alert" : undefined} className="grid flex-1 place-items-center px-5 py-6 text-center">
      <div className="max-w-72">
        {error && (
          <div className="mx-auto mb-2.5 grid size-7 place-items-center rounded-lg bg-surface">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="var(--error-fg)" strokeWidth="1.6" strokeLinecap="round">
              <circle cx="8" cy="8" r="6" />
              <path d="M8 5v3.4M8 10.8v.1" />
            </svg>
          </div>
        )}
        <div className="font-semibold">{title}</div>
        {text && <div className="mt-1 text-(length:--text-sm) text-fg-2">{text}</div>}
        {children && <div className="mt-3 flex flex-wrap justify-center gap-2">{children}</div>}
      </div>
    </div>
  );
}

// Loading: the fixed shape of the content, no spinner.
export function PanelSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Laden">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true" className="flex h-9 items-center gap-3 px-3.5 [&+&]:shadow-[inset_0_1px_0_var(--line)]">
          <span className="h-2.5 animate-pulse rounded bg-surface-hover" style={{ width: `${44 + ((i * 17) % 24)}%` }} />
          <span className="ml-auto h-2.5 w-6 animate-pulse rounded bg-surface-hover" />
        </div>
      ))}
    </div>
  );
}
