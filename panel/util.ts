// Formatting and misc utilities (ported from main.ts).
import { base, dirOf, extOf, join, norm } from "./paths";
import { intlLocale, t } from "./i18n";
import { PREVIEWABLE_EXTS, archiveFamily as _archiveFamily, isArchive as _isArchive } from "./filekinds";

export { _archiveFamily as archiveFamily, _isArchive as isArchive };

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
export function fmtDate(ts?: number): string {
  if (!ts) return "—";
  const d = new Date(ts), diff = Date.now() - ts;
  if (diff < 0) return d.toLocaleDateString(intlLocale());
  const m = diff / 60000;
  if (m < 1) return t("time.justNow");
  if (m < 60) return t("time.minAgo", { n: Math.floor(m) });
  const h = m / 60;
  if (h < 24) return t("time.hourAgo", { n: Math.floor(h) });
  const days = h / 24;
  if (days < 7) return t("time.dayAgo", { n: Math.floor(days) });
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(intlLocale(), sameYear ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" });
}
export function fmtSize(n?: number): string {
  if (n === undefined) return "—";
  if (n < 1024) return `${n  } B`;
  const u = ["KB", "MB", "GB", "TB"]; let v = n / 1024, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)  } ${  u[i]}`;
}
export function fmtTime(ts?: number): string {
  if (!ts) return "—";
  try { return new Date(ts).toLocaleString(intlLocale()); } catch { return "—"; }
}
export function fmtDur(s: number): string {
  if (!isFinite(s) || s < 0) return "0:00";
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return `${h ? `${h  }:${  String(m).padStart(2, "0")}` : m  }:${  String(r).padStart(2, "0")}`;
}
export function langOf(name: string): string {
  const x = extOf(name);
  if (["ts", "tsx", "mts", "cts"].includes(x)) return "typescript";
  if (["js", "jsx", "mjs", "cjs"].includes(x)) return "javascript";
  if (["json", "jsonc"].includes(x)) return "json";
  if (["html", "xml", "svg"].includes(x)) return "html";
  if (["css", "scss", "less"].includes(x)) return "css";
  if (["md", "markdown"].includes(x)) return "markdown";
  if (["py"].includes(x)) return "python";
  if (["yaml", "yml"].includes(x)) return "yaml";
  if (["sh", "bash", "zsh"].includes(x)) return "shell";
  if (["toml", "ini"].includes(x)) return "toml";
  if (["sql"].includes(x)) return "sql";
  if (["go"].includes(x)) return "go";
  if (["rs"].includes(x)) return "rust";
  if (["java", "kt"].includes(x)) return "java";
  return "text";
}
export function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let t_: ReturnType<typeof setTimeout> | undefined;
  const to = new Promise<never>((_, rej) => { t_ = setTimeout(() => { rej(new Error(t("op.timedOut", { label, n: Math.round(ms / 1000) }))); }, ms); });
  const guarded = (p).then(
    (v: T) => { if (t_ !== undefined) clearTimeout(t_); return v; },
    (e: unknown) => { if (t_ !== undefined) clearTimeout(t_); throw e; },
  );
  return Promise.race([guarded, to]);
}
export function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function hexDump(bytes: Uint8Array): string {
  const rows: string[] = [];
  for (let off = 0; off < bytes.length; off += 16) {
    const slice = bytes.subarray(off, off + 16);
    const hex = [...slice].map(b => b.toString(16).padStart(2, "0")).join(" ");
    const asc = [...slice].map(b => (b >= 32 && b < 127 ? String.fromCharCode(b) : "·")).join("");
    rows.push(`${off.toString(16).padStart(8, "0")  }  ${  hex.padEnd(48, " ")  }  ${  asc}`);
  }
  return rows.join("\n");
}
export function matchQuery(path: string, name: string, q: string, regex: boolean): boolean {
  const hayName = name.toLowerCase();
  const hayPath = path.toLowerCase();
  if (regex) {
    try {
      const re = new RegExp(q, "i");
      return re.test(path) || re.test(name);
    } catch { return hayName.includes(q.toLowerCase()) || hayPath.includes(q.toLowerCase()); }
  }
  // glob-ish: support * wildcard, and path queries containing "/"
  if (q.includes("*") || q.includes("/") || q.includes("\\")) {
    const escRe = q.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
    try { return new RegExp(escRe, "i").test(path); }
    catch { return hayPath.includes(q.toLowerCase()); }
  }
  return hayName.includes(q.toLowerCase());
}
export function isPreviewable(p: string): boolean {
  return PREVIEWABLE_EXTS.has(extOf(base(p)));
}
// archives open in the archive viewer, never in the text editor
export function dupName(p: string): string {
  const b = base(p), i = b.lastIndexOf(".");
  const nb = i > 0 ? `${b.slice(0, i)  } copy${  b.slice(i)}` : `${b  } copy`;
  return join(dirOf(p), nb);
}
export function lineNums(s: string): string {
  const n = s.split("\n").length;
  let o = "";
  for (let i = 1; i <= n; i++) o += `<div class="fm-cline">${i}</div>`;
  return o;
}
export function chipId(p: string): string {
  if (p.length <= 120) return p;
  let h = 0; for (let i = 0; i < p.length; i++) h = (h * 31 + p.charCodeAt(i)) >>> 0;
  return `${p.slice(0, 100)  }…${  h.toString(36)}`;
}
export function escRe(q: string): string { return q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
export function errMsg(e: unknown, max = 200): string {
  if (e instanceof Error) return e.message.slice(0, max);
  return String(e).slice(0, max);
}
// Unwrap low-level service failures into something fit for inline display.
// "Request failed 409: {"ok":false,"error":"destination exists"}" becomes
// "Destination already exists" instead of raw JSON in a toast.
export function friendlyErr(e: unknown, max = 220): string {
  const raw = errMsg(e, max + 120);
  const m = /Request failed (?:\d+):\s*([\s\S]*)/.exec(raw);
  if (!m) return raw.slice(0, max);
  let detail = (m[1] ?? "").trim().slice(0, max + 60);
  if (detail.startsWith("{")) {
    try {
      const parsed = JSON.parse(detail) as unknown;
      const rec = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
      const inner = rec ? rec.error ?? rec.message : undefined;
      if (typeof inner === "string" && inner.trim()) detail = inner.trim();
      else detail = "";
    } catch { /* keep the raw detail */ }
  }
  // Strip stray JSON wrappers that survived truncation ("{"ok":false,…).
  if (!detail || detail.startsWith("{") || detail === "undefined") return "Request failed";
  const capped = detail.slice(0, max);
  return capped.charAt(0).toUpperCase() + capped.slice(1);
}
export function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every(x => typeof x === "string");
}
export { norm };
