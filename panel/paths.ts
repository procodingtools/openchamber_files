// Path helpers (ported from main.ts). Pure ones take no state; the rest read
// the reactive store for projectDir / rootSel.
import { store } from "./state";
import { t } from "./i18n";

export function norm(p: string): string {
  if (!p) return p;
  const isHome = p.startsWith("~/") || p === "~";
  let s = p.replace(/\\/g, "/");
  if (isHome) s = s.slice(1); // keep /...
  const parts: string[] = [];
  for (const seg of s.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") { parts.pop(); continue; }
    parts.push(seg);
  }
  let out = (s.startsWith("/") ? "/" : "") + parts.join("/");
  if (isHome) out = `~${  out === "" ? "" : out}`;
  if (out === "") out = p.startsWith("~") ? "~" : "/";
  return out || ".";
}
export function join(a: string, b: string): string {
  if (!a) return b; if (!b) return a;
  if (b.startsWith("/") || b.startsWith("~/")) return norm(b);
  return norm(`${a.replace(/\/$/, "")  }/${  b}`);
}
export function base(p: string): string {
  const n = norm(p);
  if (n === "/" || n === "~" || n === ".") return n;
  const i = n.replace(/\/$/, "").lastIndexOf("/");
  return n.slice(i + 1);
}
export function dirOf(p: string): string {
  const n = norm(p);
  if (n === "/" || n === "~" || n === "." || !n.includes("/")) return n.startsWith("~") ? "~" : (store.projectDir ?? ".");
  const i = n.replace(/\/$/, "").lastIndexOf("/");
  const d = n.slice(0, i) || "/";
  if (n.startsWith("~") && !d.startsWith("~")) return `~${  d}`;
  return d;
}
export function cwdAbs(): string { return store.cwd || store.projectDir || "~"; }
export function displayPath(p: string): string {
  if (store.projectDir && (p === store.projectDir || p.startsWith(`${store.projectDir  }/`))) {
    return t("root.project") + p.slice(store.projectDir.length);
  }
  return p;
}
export function hostPathFor(p: string): string {
  // host.readFile/listDir path: relative for project files, ~/.. for home
  if (store.rootSel === "project" && store.projectDir && (p === store.projectDir || p.startsWith(`${store.projectDir  }/`))) {
    const rel = p.slice(store.projectDir.length).replace(/^\//, "");
    return rel === "" ? "." : rel;
  }
  return p;
}
export function absFromHost(rel: string): string {
  if (rel === "." || rel === "") return store.projectDir ?? "~";
  if (rel.startsWith("/") || rel.startsWith("~/")) return norm(rel);
  return join(store.projectDir ?? "~", rel);
}
export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
}
