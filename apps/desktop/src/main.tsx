import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { App } from "./App.tsx";
import "./index.css";
import { watchAppearance } from "./appSettings.ts";
import { TrayPanel } from "./TrayPanel.tsx";

watchAppearance(); // before the first render, so a dark theme does not flash light

// The menu bar panel (plan 0066) is a second window on the same page.
createRoot(document.getElementById("root")!).render(<StrictMode>{getCurrentWindow().label === "tray" ? <TrayPanel /> : <App />}</StrictMode>);
