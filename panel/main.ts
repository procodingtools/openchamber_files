// Files panel entry — mounts the Vue app and boots the host wiring.
import "./vue-flags";
import { createApp } from "vue";
import { App } from "./components/App";
import "./components/shared";
import { boot } from "./boot";
import { store } from "./state";

createApp(App).mount("#root");
void boot();

// debug/test handle: lets tools inspect and drive reactive state
(window as unknown as { __fmStore?: unknown }).__fmStore = store;

// TEMPORARY verify harness (revert before landing): the standalone page has
// no host, so ?demo= / ?wide= / ?dark= drive states the host would own.
{
  const q = new URLSearchParams(location.search);
  if (q.get("wide") === "1") store.wide = true;
  if (q.get("dark") === "1") {
    const r = document.documentElement;
    r.style.colorScheme = "dark";
    const v: Record<string, string> = {
      "--oc-bg": "#1b1e23", "--oc-elevated": "#24282f", "--oc-fg": "#e8eaed",
      "--oc-muted": "#9aa0a6", "--oc-primary": "#6ea8fe", "--oc-primary-fg": "#0b1220",
      "--oc-primary-text": "#8ab4ff", "--oc-success": "#5fd68a", "--oc-warning": "#fdd663",
      "--oc-error": "#f28b82", "--oc-info": "#8ab4ff", "--oc-success-text": "#8fe3a8",
      "--oc-warning-text": "#fdd663", "--oc-error-text": "#f5a197", "--oc-info-text": "#a8c7fa",
    };
    for (const [k, val] of Object.entries(v)) r.style.setProperty(k, val);
    document.body.dataset.theme = "dark";
  }
  if (q.get("demo") === "editor") {
    const lines: string[] = [];
    for (let i = 1; i <= 266; i++) lines.push(`// line ${String(i)} — gutter probe with filler to force horizontal scroll ${".".repeat(100)}`);
    const content = lines.join("\n");
    store.tabs.set("/sample/app.ts", {
      path: "/sample/app.ts", kind: "text", content, saved: content, dirty: false,
      lang: "typescript", preview: false, wrap: false, mtime: Date.now(), size: content.length,
      conflict: false, readOnly: false,
    });
    store.activeTab = "/sample/app.ts";
    store.editorOpen = true;
  }
}
