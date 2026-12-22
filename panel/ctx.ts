// Context menu items + popup state. The wide-mode popup
// and the narrow sheet both render from store.ctx.
import { copyText, storeSet, toast, uCopy, gitInfoFor, gitRepoOf } from "./api";
import { base, cwdAbs, dirOf } from "./paths";
import { store as S } from "./state";
import { dupName, errMsg, isArchive } from "./util";
import { askModal, openFile } from "./tabs";
import { navTo, isDirPath, refresh } from "./nav";
import { t } from "./i18n";
import { doDownload, copyDownloadLink, doExtract, attachFile, attachFiles, summarizeFile, doPaste, sizesChanged, doGitAdd, doGitIgnore, doGitUntrack, doGitUnignore } from "./ops";
import { canAttachSync, attachDisabledKey } from "./canAttach";
import type { MI } from "./types";

export function openCtx(x: number, y: number, paths: string[], isTree = false) {
  if (!paths.length && isTree) return;
  if (!paths.length && !isTree && S.surface === "dialog") return;
  if (!S.wide) { askModal({ kind: "ctx", paths, isTree }); return; }
  S.drop = null;
  S.ctx = { x, y, paths, isTree };
}
export function closeCtx() { S.ctx = null; }
export function menuFor(r: { path: string }, x: number, y: number) {
  openCtx(x, y, S.selection.has(r.path) ? [...S.selection] : [r.path]);
}
export async function duplicatePath(p: string) {
  try { await uCopy(p, dupName(p)); sizesChanged([p, dupName(p)]); await refresh(true); toast("success", t("ctx.duplicated")); } catch (e: unknown) { toast("error", errMsg(e, 200)); }
}
export function toggleFavorite(single: string) {
  const fav = S.favorites.includes(single);
  S.favorites = fav ? S.favorites.filter(x => x !== single) : [...S.favorites, single];
  storeSet("favorites", S.favorites);
}
export function copyClip(paths: string[], mode: "copy" | "cut") {
  S.clip = { mode, paths };
  toast("info", `${mode === "cut" ? t("bar.cut") : t("bar.copy")  } ${  paths.length}`);
  S.selection.clear();
}
// Git actions for the selection: shown only inside a known repo, and only the
// actions that make sense for the targets' statuses (JetBrains shows Add for
// unversioned/changed files, Add to .gitignore for unversioned ones, and
// Remove from .gitignore for ignored ones — the only action an ignored path
// can take, which is why ignored files and folders get a submenu at all).
function gitMenu(paths: string[]): MI[] {
  if (!gitRepoOf(paths)) return [];
  const sts = paths.map(p => gitInfoFor(dirOf(p), base(p), isDirPath(p) ? "directory" : "file").status);
  const ignored = (s: string | undefined) => s === "ignored" || s === "excluded" || s === "excluded-global";
  const allIgnored = sts.length > 0 && sts.every(ignored);
  const anyUntracked = sts.some(s => s === "untracked");
  const anyIgnoreable = sts.some(s => s === "ignored" || s === "excluded");
  const anyChange = sts.some(s => s === "modified" || s === "added" || s === "deleted" || s === "renamed" || s === "copied" || s === "typechanged" || s === "conflict");
  const anyTrackable = sts.some(s => s === undefined || (s !== "untracked" && !ignored(s)));
  const out: MI[] = [];
  if (!allIgnored) out.push({ icon: "plus", label: t("ctx.gitAdd"), fn: () => { void doGitAdd(paths); } });
  if (anyUntracked) out.push({ icon: "hidden", label: t("ctx.gitIgnore"), fn: () => { void doGitIgnore(paths); } });
  if (anyIgnoreable) out.push({ icon: "hidden", label: t("ctx.gitUnignore"), fn: () => { void doGitUnignore(paths); } });
  if (anyTrackable) out.push({ icon: "x", label: t("ctx.gitUntrack"), fn: () => { void doGitUntrack(paths); } });
  if (anyChange) out.push({ icon: "back", label: t("ctx.gitRollback"), danger: true, fn: () => { askModal({ kind: "gitrollback", paths }); } });
  return out;
}
export function ctxItems(paths: string[], isTree: boolean): MI[] {
  const out: MI[] = [];
  const single = paths.length === 1 ? paths[0] : null;
  if (single) {
    const isDir = isTree || isDirPath(single);
    out.push({ icon: isDir ? "folderopen" : "open", label: isDir ? t("ctx.openFolder") : t("ctx.open"), fn: () => { if (isDir) void navTo(single); else void openFile(single); } });
    out.push({ icon: "download", label: isDir ? t("ctx.downloadZip") : t("ctx.download"), fn: () => { void doDownload([single]); } });
    out.push({ icon: "link", label: t("ctx.copyDownloadLink"), fn: () => { void copyDownloadLink([single]); } });
    out.push({ icon: "archive", label: t("ctx.zip"), fn: () => { askModal({ kind: "zip", paths: [single] }); } });
    if (isArchive(single)) out.push({ icon: "unarchive", label: t("ctx.extractHere"), fn: () => { if (single) void doExtract(single); } });
    out.push({ sep: true, label: "" });
    const gm = gitMenu(paths);
    if (gm.length) out.push({ icon: "branch", label: t("ctx.git"), children: gm }, { sep: true, label: "" });
    {
      const check = canAttachSync(single, { isDir });
      out.push({ icon: "link", label: t("ctx.attach"), sub: check.ok ? undefined : t(attachDisabledKey(check.reason)), disabled: !check.ok, fn: () => { void attachFile(single); } });
      if (!isDir) {
        out.push({ icon: "sparkles", label: t("ctx.summarize"), fn: () => { void summarizeFile(single); } });
        out.push({ icon: "chat", label: t("ctx.askAgent"), fn: () => { askModal({ kind: "ask", path: single }); } });
      }
      out.push({ sep: true, label: "" });
    }
    out.push({ icon: "pencil", label: t("ctx.rename"), fn: () => { askModal({ kind: "rename", path: single }); } });
    out.push({ icon: "duplicate", label: t("ctx.duplicate"), fn: () => { void duplicatePath(single); } });
    out.push({ icon: "copy", label: t("ctx.copy"), fn: () => { copyClip(paths, "copy"); } });
    out.push({ icon: "scissors", label: t("ctx.cut"), fn: () => { copyClip(paths, "cut"); } });
    out.push({ icon: "move", label: t("ctx.moveTo"), fn: () => { askModal({ kind: "move", paths, mode: "move" }); } });
    out.push({ sep: true, label: "" });
    out.push({ icon: "link", label: t("ctx.copyPath"), fn: () => { copyText(single); } });
    out.push({ icon: "copy", label: t("ctx.copyName"), fn: () => { copyText(base(single)); } });
    out.push({ icon: "props", label: t("ctx.properties"), fn: () => { askModal({ kind: "props", path: single, isDir }); } });
    if (isDir) out.push({ icon: "star", label: S.favorites.includes(single) ? t("ctx.removeFavorite") : t("ctx.addFavorite"), fn: () => { toggleFavorite(single); } });
    out.push({ icon: "trash", label: t("ctx.delete"), danger: true, fn: () => { askModal({ kind: "delete", paths }); } });
  } else if (paths.length > 1) {
    const checks = paths.map((p) => canAttachSync(p, { isDir: isTree || isDirPath(p) }));
    const bad = checks.find((c) => !c.ok);
    out.push({ icon: "download", label: t("ctx.downloadCount", { n: paths.length }), fn: () => { void doDownload(paths); } });
    out.push({ icon: "link", label: t("ctx.copyDownloadLink"), fn: () => { void copyDownloadLink(paths); } });
    out.push({ icon: "archive", label: t("ctx.zipCount", { n: paths.length }), fn: () => { askModal({ kind: "zip", paths }); } });
    const gmMulti = gitMenu(paths);
    if (gmMulti.length) out.push({ icon: "branch", label: t("ctx.git"), children: gmMulti });
    out.push({ icon: "copy", label: t("ctx.copy"), fn: () => { copyClip(paths, "copy"); } });
    out.push({ icon: "scissors", label: t("ctx.cut"), fn: () => { copyClip(paths, "cut"); } });
    out.push({ icon: "move", label: t("ctx.moveTo"), fn: () => { askModal({ kind: "move", paths, mode: "move" }); } });
    out.push({ icon: "link", label: t("ctx.attachCount", { n: paths.length }), sub: bad ? t(attachDisabledKey(bad.reason)) : undefined, disabled: !!bad, fn: () => { void attachFiles(paths); } });
    out.push({ icon: "trash", label: t("ctx.delete"), danger: true, fn: () => { askModal({ kind: "delete", paths }); } });
  }
  if (!isTree) {
    if (paths.length) out.push({ sep: true, label: "" });
    out.push({ icon: "paste", label: S.clip ? t("ctx.pasteHereCount", { n: S.clip.paths.length }) : t("ctx.pasteHere"), disabled: !S.clip, fn: () => { if (S.clip) void doPaste(cwdAbs()); } });
    out.push({ icon: "plus", label: t("ctx.newFile"), fn: () => { askModal({ kind: "create", createKind: "file" }); } });
    out.push({ icon: "folder", label: t("ctx.newFolder"), fn: () => { askModal({ kind: "create", createKind: "folder" }); } });
    out.push({ icon: "props", label: t("ctx.folderProps"), fn: () => { askModal({ kind: "props", path: cwdAbs(), isDir: true }); } });
  }
  return out;
}
