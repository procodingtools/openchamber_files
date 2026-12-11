// Selection + activation behavior for file rows/cards/table.
import { toast, dirSizeFor, gitInfoFor } from "./api";
import { t } from "./i18n";
import { base, dirOf, displayPath, cwdAbs } from "./paths";
import { store as S, PAGE } from "./state";
import { fmtDate, fmtSize } from "./util";
import { gitColor } from "./icons";
import { currentRows, navTo } from "./nav";
import { openFile } from "./tabs";
import { attachFile } from "./ops";
import { canAttachSync, attachDisabledKey } from "./canAttach";
import type { DirSizeState, Row, GitStatus } from "./types";

export function metaOf(r: Row): string {
  if (r.deep) return displayPath(dirOf(r.path));
  // Folders show the recursive size plus immediate child counts, like files
  // show size and modified time. Files keep size and modified time.
  if (r.kind === "directory") return dirSizeLabel(r);
  return [fmtSize(r.size), fmtDate(r.mtime)].filter(x => x !== "—").join(" · ") || (r.name.includes(".") ? `${r.name.slice(r.name.lastIndexOf(".") + 1).toUpperCase()  } ${  t("list.fileFallback").toLowerCase()}` : t("list.fileFallback"));
}
// Synchronous read of the background-filled folder sizes (ensureDirSizes):
// "…" while the first fetch runs, stale numbers while revalidating, and the
// composed size + counts line once settled. No entry (or a failed first
// fetch) renders like folders always did: no subtitle.
export function dirSizeLabel(r: Row): string {
  const st = dirSizeFor(r.path);
  if (!st) return "";
  const settled = st.checkedAt > 0 && !st.error;
  if (st.loading) return settled ? dirSizeText(st) : "…";
  return settled ? dirSizeText(st) : "";
}
function dirSizeText(st: DirSizeState): string {
  return `${fmtSize(st.size)} · ${dirCountsText(st)}`;
}
export function dirCountsText(st: DirSizeState): string {
  return `${t("row.dirFiles", { n: st.files })}, ${t("row.dirDirs", { n: st.dirs })}`;
}
// Table cell (narrow column): size text plus the counts line as a tooltip.
// Falls back to the long-standing "—" when sizes are unavailable.
export function dirSizeCell(r: Row): { text: string; title: string } {
  const st = dirSizeFor(r.path);
  if (!st) return { text: "—", title: "" };
  const settled = st.checkedAt > 0 && !st.error;
  if (st.loading) return settled ? { text: fmtSize(st.size), title: dirCountsText(st) } : { text: "…", title: "" };
  return settled ? { text: fmtSize(st.size), title: dirCountsText(st) } : { text: "—", title: "" };
}
function gitLabel(status: GitStatus): string {
  if (status === "ignored") return t("row.gitIgnored");
  if (status === "excluded") return t("row.gitExcluded");
  if (status === "excluded-global") return t("row.gitExcludedGlobal");
  return t("row.gitStatus", { status });
}
export function gitMeta(r: Row): { col: string; tag: string; title: string } {
  if (!S.gitColorsOn) return { col: "", tag: "", title: r.path };
  const g = gitInfoFor(r.deep ? dirOf(r.path) : cwdAbs(), base(r.path), r.kind);
  // JetBrains-style: names take the VCS status color. Deleted/conflict keep
  // their data-git text treatments on top of the color; folders with changes
  // use the modified color plus the modified-dir semibold treatment.
  const tag = g.status ?? (g.dirChanged ? "modified-dir" : "");
  const col = g.status ? gitColor(g.status) : (g.dirChanged ? gitColor("modified") : "");
  const title = g.status
    ? `${r.path  } · ${  gitLabel(g.status)}`
    : (g.dirChanged ? t("row.containsChanges", { path: r.path }) : r.path);
  return { col, tag, title };
}
export function toggleSel(p: string) {
  if (S.selection.has(p)) S.selection.delete(p);
  else S.selection.add(p);
}
export function selectAll() { S.selection = new Set(currentRows().map(r => r.path)); }
export function toggleSelectAll() {
  const rows = currentRows();
  if (rows.length && rows.every(r => S.selection.has(r.path))) S.selection.clear();
  else S.selection = new Set(rows.map(r => r.path));
}
export function activate(r: Row, picker: boolean, ev?: MouseEvent) {
  if (picker) {
    if (r.kind === "directory") { void navTo(r.path); return; }
    const check = canAttachSync(r.path, { isDir: false, size: r.size ?? undefined });
    if (!check.ok) { toast("info", t(attachDisabledKey(check.reason))); return; }
    S.selection = new Set([r.path]); confirmPicker(); return;
  }
  if (ev && (ev.ctrlKey || ev.metaKey)) { toggleSel(r.path); return; }
  if (ev?.shiftKey) { S.selection.add(r.path); return; }
  // on touch, once something is selected a tap toggles; with a mouse a click always opens
  if (S.selection.size && window.matchMedia("(pointer: coarse)").matches) { toggleSel(r.path); return; }
  if (r.kind === "directory") void navTo(r.path); else void openFile(r.path);
}
export function confirmPicker() {
  const p = [...S.selection][0];
  if (!p) return;
  const rows = currentRows();
  const r = rows.find((x) => x.path === p);
  const check = canAttachSync(p, { isDir: r ? r.kind === "directory" : false, size: r?.size ?? undefined });
  if (!check.ok) { toast("info", t(attachDisabledKey(check.reason))); return; }
  void attachFile(p);
}
export function showMore() { S.shown += PAGE; }
export { toast };
