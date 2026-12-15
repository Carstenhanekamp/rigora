import { defineConfig } from "vitest/config";

// Windows runners start git and node processes slowly; tests that spawn many of them pass but take longer than 5 s there.
export default defineConfig({ test: { testTimeout: process.platform === "win32" ? 30_000 : 5_000 } });
