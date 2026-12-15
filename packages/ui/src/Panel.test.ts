import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onSlow, SLOW_MS } from "./Panel.tsx";

describe("onSlow", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("fires once after 10 s, not before", () => {
    const late = vi.fn();
    onSlow(late);
    vi.advanceTimersByTime(SLOW_MS - 1);
    expect(late).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(late).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SLOW_MS * 3);
    expect(late).toHaveBeenCalledTimes(1);
  });

  it("never fires after the cleanup (unmount)", () => {
    const late = vi.fn();
    const stop = onSlow(late);
    vi.advanceTimersByTime(SLOW_MS / 2);
    stop();
    vi.advanceTimersByTime(SLOW_MS);
    expect(late).not.toHaveBeenCalled();
  });
});
