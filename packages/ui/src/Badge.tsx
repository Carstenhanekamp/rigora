import type { ReactNode } from "react";

const tones = {
  neutral: "bg-chip-bg text-chip-fg",
  error: "bg-error-bg text-error-fg",
  warning: "bg-warning-bg text-warning-fg",
  live: "bg-live-bg text-live-fg",
};

export function Badge({ tone = "neutral", children }: { tone?: keyof typeof tones; children: ReactNode }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-[7px] text-(length:--text-sm) font-medium leading-5 tabular-nums ${tones[tone]}`}>
      {children}
    </span>
  );
}
