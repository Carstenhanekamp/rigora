import { defineConfig } from "vitest/config";

// CI runners can stall for half a minute, and Windows starts git and node processes slowly. Tests that spawn many of them pass,
// but not within a tight limit. The limit is only there to end a test that hangs.
export default defineConfig({ test: { testTimeout: process.platform === "win32" ? 120_000 : 30_000 } });
