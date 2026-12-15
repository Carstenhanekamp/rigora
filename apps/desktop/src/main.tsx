import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./index.css";
import { watchAppearance } from "./appSettings.ts";

watchAppearance(); // before the first render, so a dark theme does not flash light

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
