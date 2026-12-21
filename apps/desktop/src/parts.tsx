import type { ReactNode } from "react";

// Small parts the Issues, Security and Fix screens share (plan 0068).
export const card = "rounded-(--radius-md) border border-line bg-bg";
export const mono = "font-(family-name:--font-mono)";
export const sub = "text-(length:--text-sm) text-fg-2";
export const field = "w-full rounded-(--radius-sm) border border-line bg-bg px-2.5 text-(length:--text-ui) text-fg outline-none focus:ring-2 focus:ring-accent-4";

// ok: checked and fine; open: checked and not fine; off: not checked, or not reached yet.
export function Tick({ state = "ok" }: { state?: "ok" | "open" | "off" }) {
  return (
    <svg role="img" aria-label={{ ok: "Yes", open: "No", off: "Not yet" }[state]} width="16" height="16" viewBox="0 0 16 16" fill="none" className="mt-px shrink-0">
      {state === "off" ? (
        <circle cx="8" cy="8" r="6" stroke="var(--text-3)" strokeWidth="1.5" strokeDasharray="2.5 2.5" />
      ) : (
        <>
          <circle cx="8" cy="8" r="7" fill={state === "ok" ? "var(--live-fg)" : "var(--warning-fg)"} />
          <path d={state === "ok" ? "m5 8.2 2.1 2.1L11 6.2" : "M8 4.6v4.1M8 11.2v.1"} stroke="var(--bg)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

export const Chevron = ({ open }: { open?: boolean }) => (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="var(--text-2)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`}>
    <path d="m4.5 2.5 3.5 3.5-3.5 3.5" />
  </svg>
);

export function Section({ title, note, right, children }: { title: string; note?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className={`${card} shrink-0 overflow-hidden`}>
      <div className="flex min-h-10 flex-wrap items-center gap-2 border-b border-line px-4.5 py-1.5">
        <h2 className="m-0 text-(length:--text-ui) font-semibold">{title}</h2>
        {note && <span className={sub}>{note}</span>}
        {right && <span className="ml-auto">{right}</span>}
      </div>
      {children}
    </section>
  );
}

export const Line = ({ state, note, children }: { state?: "ok" | "open" | "off"; note?: string; children: ReactNode }) => (
  <li className="flex items-start gap-2.5">
    <Tick state={state} />
    <div className="min-w-0">
      <span className={state === "off" ? "text-fg-2" : ""}>{children}</span>
      {note && <div className={`${sub} break-words`}>{note}</div>}
    </div>
  </li>
);

export const Qa = ({ q, children }: { q: string; children: ReactNode }) => (
  <>
    <dt className={`${sub} font-medium`}>{q}</dt>
    <dd className="m-0 min-w-0 break-words select-text">{children}</dd>
  </>
);
export const qaList = "m-0 grid grid-cols-[150px_1fr] gap-x-4 gap-y-2.5";
