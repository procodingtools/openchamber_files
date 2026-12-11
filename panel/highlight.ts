// Syntax highlighting + markdown rendering (ported from main.ts).
import { esc } from "./util";

// ---------- markdown ----------
// Bounds-safe char read: every call site below only reads inside its loop, but
// noUncheckedIndexedAccess makes the OOB case explicit instead of `undefined`.
const ch = (s: string, i: number): string => s[i] ?? "";
export function md(src: string): string {  const out: string[] = []; let inCode = false, buf: string[] = [], list: "ul" | "ol" | null = null, para: string[] = [];
  const inline = (s: string) => esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const flushP = () => { if (para.length) { out.push(`<p>${  para.map(inline).join("<br>")  }</p>`); para = []; } };
  const flushL = () => { if (list) { out.push(`</${  list  }>`); list = null; } };
  for (const ln of src.replace(/\r\n/g, "\n").split("\n")) {
    if (ln.startsWith("```")) {
      if (inCode) { out.push(`<pre><code>${  esc(buf.join("\n"))  }</code></pre>`); buf = []; inCode = false; }
      else { flushP(); flushL(); inCode = true; }
      continue;
    }
    if (inCode) { buf.push(ln); continue; }
    let m: RegExpMatchArray | null;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(ln))) { const level = m[1]?.length ?? 0; if (level) { flushP(); flushL(); out.push(`<h${level}>${inline(m[2] ?? "")}</h${level}>`); } continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(ln)) { flushP(); flushL(); out.push("<hr>"); continue; }
    if ((m = /^\s*[-*+]\s+(.*)$/.exec(ln))) { flushP(); if (list !== "ul") { flushL(); out.push("<ul>"); list = "ul"; } out.push(`<li>${  inline(m[1] ?? "")  }</li>`); continue; }
    if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(ln))) { flushP(); if (list !== "ol") { flushL(); out.push("<ol>"); list = "ol"; } out.push(`<li>${  inline(m[1] ?? "")  }</li>`); continue; }
    if ((m = /^>\s?(.*)$/.exec(ln))) { flushP(); flushL(); out.push(`<blockquote>${  inline(m[1] ?? "")  }</blockquote>`); continue; }
    if (!ln.trim()) { flushP(); flushL(); continue; }
    flushL(); para.push(ln);
  }
  if (inCode) out.push(`<pre><code>${  esc(buf.join("\n"))  }</code></pre>`);
  flushP(); flushL();
  return out.join("");
}

// ---------- syntax highlighting (preview + live editor layer) ----------
// One pass, escaped as it goes: strings and comments are consumed first so
// their contents are never rescanned as keywords or numbers. Colors come from
// the host's --oc-syntax-* tokens, with fallbacks for older hosts.
export const HL_MAX = 200_000; // chars; above this the editor stays plain so typing stays instant
const HL_FALLBACK: Record<string, string> = {
  keyword: "#0000ff", string: "#a31515", number: "#098658", function: "#795e26",
  type: "#267f99", comment: "#888", variable: "#001080", operator: "#555",
};
// Escaped text with every find match wrapped for the highlight layer.
export function markedText(src: string, marks: [number, number][]): string {
  if (!marks.length) return esc(src);
  const out: string[] = []; let at = 0;
  for (const [s, e] of marks) {
    if (s > at) out.push(esc(src.slice(at, s)));
    out.push(`<mark class="fm-hit">${esc(src.slice(s, e))}</mark>`);
    at = Math.min(e, src.length);
  }
  if (at < src.length) out.push(esc(src.slice(at)));
  return out.join("");
}
interface HlRules { kw: Set<string>; types: Set<string>; line: string[]; block: [string, string] | null; quotes: string; props: boolean }
const hlCache = new Map<string, HlRules>();
function hlRules(lang: string): HlRules {
  const hit = hlCache.get(lang); if (hit) return hit;
  const js = "async await break case catch class const continue default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield";
  const ts = `${js  } abstract as assert declare enum implements infer interface is keyof namespace module override private protected public readonly satisfies type`;
  const py = "and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield";
  const go = "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var";
  const rust = "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self struct super trait type unsafe use where while yield";
  const java = "abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new package private protected public return static super switch synchronized this throw throws transient try void volatile while record sealed permits";
  const sql = "select from where and or not insert into values update set delete create table drop alter add index on join left right inner outer group by order having limit offset as distinct union all null is like in between exists case when then else end primary key foreign references default";
  const sh = "if then elif else fi for while do done in case esac function select until time return export local readonly declare echo cd source alias";
  const mk = (kw: string, types: string, line: string[], block: [string, string] | null, quotes: string, props = false): HlRules =>
    ({ kw: new Set(kw.split(/\s+/).filter(Boolean)), types: new Set(types.split(/\s+/).filter(Boolean)), line, block, quotes, props });
  let r: HlRules;
  switch (lang) {
    case "typescript": r = mk(ts, "any bigint boolean number object string symbol undefined unknown never void", ["//"], ["/*", "*/"], "\"'`"); break;
    case "javascript": r = mk(js, "undefined NaN Infinity", ["//"], ["/*", "*/"], "\"'`"); break;
    case "json": r = mk("true false null", "", [], null, '"', true); break;
    case "python": r = mk(py, "str int float bool list dict set tuple object None True False", ["#"], null, "\"'"); break;
    case "yaml": r = mk("true false null yes no on off", "", ["#"], null, "\"'"); break;
    case "toml": r = mk("true false", "", ["#"], null, "\"'"); break;
    case "shell": r = mk(sh, "", ["#"], null, "\"'"); break;
    case "sql": r = mk(sql, "int integer text varchar char boolean date timestamp numeric decimal", ["--"], ["/*", "*/"], "'\""); break;
    case "go": r = mk(go, "bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr", ["//"], ["/*", "*/"], "\"'`"); break;
    case "rust": r = mk(rust, "bool char f32 f64 i8 i16 i32 i64 i128 isize str u8 u16 u32 u64 u128 usize String Vec Option Result", ["//"], ["/*", "*/"], "\"'"); break;
    case "java": r = mk(java, "boolean byte char double float int long short void String Object Integer", ["//"], ["/*", "*/"], "\"'"); break;
    case "css": r = mk("", "", [], ["/*", "*/"], "\"'"); break;
    case "html": r = mk("", "", [], ["<!--", "-->"], "\"'"); break;
    default: r = mk("true false null", "", ["//"], ["/*", "*/"], "\"'"); break;
  }
  hlCache.set(lang, r); return r;
}
export function highlight(src: string, lang: string, marks: [number, number][] = []): string {
  const r = hlRules(lang);
  const out: string[] = [];
  const n = src.length;
  let i = 0, plain = 0; // plain: start of the pending verbatim run
  let mi = 0;           // first match range that can still overlap the next emit
  // Emit a source slice, wrapping both its syntax color (optional) and the
  // find matches that fall inside it. Splitting a match across tokens is fine:
  // the pieces stay adjacent and read as one highlight.
  const emit = (text: string, abs: number, kind?: string): string => {
    while (mi < marks.length && (marks[mi]?.[1] ?? Infinity) <= abs) mi++;
    const endAbs = abs + text.length;
    let html = "", at = 0, m = mi;
    while (m < marks.length) {
      const range = marks[m];
      if (!range || range[0] >= endAbs) break;
      const s = Math.max(range[0], abs) - abs;
      const e = Math.min(range[1], endAbs) - abs;
      if (e > s) {
        if (s > at) html += esc(text.slice(at, s));
        html += `<mark class="fm-hit">${esc(text.slice(s, e))}</mark>`;
        at = e;
      }
      if (range[1] <= endAbs) m++; else break;
    }
    if (at < text.length) html += esc(text.slice(at));
    return kind ? `<span style="color:var(--oc-syntax-${kind},${HL_FALLBACK[kind] ?? ""})">${html}</span>` : html;
  };
  const flush = (end: number) => { if (end > plain) out.push(emit(src.slice(plain, end), plain)); };
  while (i < n) {
    const c = ch(src, i);
    if (r.block && src.startsWith(r.block[0], i)) {
      flush(i);
      const end = src.indexOf(r.block[1], i + r.block[0].length);
      const stop = end < 0 ? n : end + r.block[1].length;
      out.push(emit(src.slice(i, stop), i, "comment")); i = plain = stop; continue;
    }
    if (r.line.length) {
      let hit = "";
      for (const m of r.line) if (src.startsWith(m, i)) { hit = m; break; }
      // "//" right after ":" is a URL scheme, not a comment
      if (hit && !(hit === "//" && ch(src, i - 1) === ":")) {
        flush(i);
        let end = src.indexOf("\n", i); if (end < 0) end = n;
        out.push(emit(src.slice(i, end), i, "comment")); i = plain = end; continue;
      }
    }
    if (r.quotes.includes(c)) {
      flush(i);
      let j = i + 1;
      while (j < n) {
        const d = ch(src, j);
        if (d === "\\") { j += 2; continue; }
        if (d === c) { j++; break; }
        if (d === "\n" && c !== "`") break; // unterminated single-line string
        j++;
      }
      const isKey = r.props && /^\s*:/.test(src.slice(j, j + 64));
      out.push(emit(src.slice(i, j), i, isKey ? "variable" : "string"));
      i = plain = j; continue;
    }
    if (c >= "0" && c <= "9" && !/[\w$]/.test(ch(src, i - 1))) {
      flush(i);
      let j = i + 1;
      while (j < n && /[\w.]/.test(ch(src, j))) j++;
      out.push(emit(src.slice(i, j), i, "number")); i = plain = j; continue;
    }
    if (lang === "html" && c === "<") {
      let j = i + 1; if (ch(src, j) === "/") j++;
      const ns = j;
      while (j < n && /[A-Za-z0-9:_-]/.test(ch(src, j))) j++;
      if (j > ns) {
        flush(i);
        out.push(emit(src.slice(i, ns), i), emit(src.slice(ns, j), ns, "keyword"));
        i = plain = j; continue;
      }
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < n && /[\w$]/.test(ch(src, j))) j++;
      const word = src.slice(i, j);
      let k = j; while (k < n && (ch(src, k) === " " || ch(src, k) === "\t")) k++;
      let kind = "";
      if (r.kw.has(word)) kind = "keyword";
      else if (r.types.has(word)) kind = "type";
      else if (ch(src, k) === "(") kind = "function";
      if (kind) { flush(i); out.push(emit(word, i, kind)); i = plain = j; continue; }
      i = j; continue; // plain identifier: stays in the verbatim run
    }
    if ("+-*/%=<>!&|?:^~".includes(c)) {
      flush(i); out.push(emit(c, i, "operator")); i = plain = i + 1; continue;
    }
    i++;
  }
  flush(n);
  return out.join("");
}
