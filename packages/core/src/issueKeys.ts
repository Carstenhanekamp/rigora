// Keys of findability issues. Browser-safe: Vindbaarheid uses the same key as the Issues page, so a task shows on both.
export const findabilityKey = (r: { site: string; named?: boolean; primary?: boolean }, i: { rule: string; severity: string }) =>
  r.named && !r.primary ? `findability:${new URL(r.site).host}:${i.rule}:${i.severity}` : `findability:${i.rule}:${i.severity}`;
