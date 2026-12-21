import { invoke } from "@tauri-apps/api/core";

// The Rust side checks that the file is inside the project and never runs it (decision 0010). `line` opens it at
// that line in VS Code (plan 0067).
export const openFile = (projectPath: string, file: string, line?: number) => invoke("open_in_editor", { root: projectPath, file, line: line ?? null });
export const openUrl = (url: string) => invoke("open_url", { url });
export const openClaude = (url: string) => invoke("open_claude", { url });
