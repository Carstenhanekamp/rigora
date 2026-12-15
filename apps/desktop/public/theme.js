// The saved theme before the first paint, so a dark theme does not flash light; appSettings.ts keeps it up to date.
// A file, not inline: the app's CSP allows only scripts from 'self'.
try {
  var t = JSON.parse(localStorage.getItem("rigora.settings") || "{}").theme;
  if (t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches)) document.documentElement.dataset.theme = "dark";
} catch (e) {}
