import { invoke } from "@tauri-apps/api/core";

// The Rust side checks that the file is inside the project and never runs it (decision 0010).
export const openFile = (projectPath: string, file: string) => invoke("open_in_editor", { root: projectPath, file });
export const openUrl = (url: string) => invoke("open_url", { url });
