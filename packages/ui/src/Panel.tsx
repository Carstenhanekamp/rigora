import { useEffect, useState, type ReactNode } from "react";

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

// Fout (Toestanden board): colour only on the icon, the text stays neutral.
const ErrorIcon = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="var(--error-fg)" strokeWidth="1.6" strokeLinecap="round" className="shrink-0">
    <circle cx="8" cy="8" r="6" />
    <path d="M8 5v3.4M8 10.8v.1" />
  </svg>
);

// A failed action next to data that stays: one line, the icon in colour.
export function ErrorLine({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div role="alert" className={`flex items-start gap-1.5 text-(length:--text-sm) ${className}`}>
      <span className="mt-0.5 shrink-0">
        <ErrorIcon />
      </span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

// Empty and error state: one line on what goes here or what went wrong, and the actions.
export function PanelState({ title, text, error, children }: { title: string; text?: string; error?: boolean; children?: ReactNode }) {
  return (
    <div role={error ? "alert" : undefined} className="grid flex-1 place-items-center px-5 py-6 text-center">
      <div className="max-w-72">
        {error && (
          <div className="mx-auto mb-2.5 grid size-7 place-items-center rounded-lg bg-surface">
            <ErrorIcon />
          </div>
        )}
        <div className="font-semibold">{title}</div>
        {text && <div className="mt-1 text-(length:--text-sm) text-fg-2">{text}</div>}
        {children && <div className="mt-3 flex flex-wrap justify-center gap-2">{children}</div>}
      </div>
    </div>
  );
}

export const SLOW_MS = 10_000;
// Calls `late` once after SLOW_MS; returns the cleanup. Exported for the test only, not from the package.
export function onSlow(late: () => void, ms = SLOW_MS): () => void {
  const t = setTimeout(late, ms);
  return () => clearTimeout(t);
}

// Loading: the fixed shape of the content, no spinner. After 10 s one neutral line says what is happening.
// The pulse stops under Minder beweging (styles.css); the line appears without animation.
export function PanelSkeleton({ rows = 5, slow = "This is taking longer than usual…" }: { rows?: number; slow?: string }) {
  const [late, setLate] = useState(false);
  useEffect(() => onSlow(() => setLate(true)), []);
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true" className="flex h-9 items-center gap-3 px-3.5 [&+&]:shadow-[inset_0_1px_0_var(--line)]">
          <span className="h-2.5 animate-pulse rounded bg-surface-hover" style={{ width: `${44 + ((i * 17) % 24)}%` }} />
          <span className="ml-auto h-2.5 w-6 animate-pulse rounded bg-surface-hover" />
        </div>
      ))}
      {late && (
        <div role="status" className="px-3.5 py-2 text-(length:--text-sm) text-fg-2">
          {slow}
        </div>
      )}
    </div>
  );
}
