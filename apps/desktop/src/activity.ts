// Activiteit on Overzicht: commits in the last period against the one before, as "↑ 18%"; nothing when there was nothing before.
export function changeText(now: number, before: number): string | undefined {
  if (!before) return undefined;
  const p = Math.round(((now - before) / before) * 100);
  return p > 0 ? `↑ ${p}%` : p < 0 ? `↓ ${-p}%` : "0%";
}
