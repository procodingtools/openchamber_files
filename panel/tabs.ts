// Tab lifecycle: open/save/close, archive & binary viewers' state, auto-save,
// and the external change watcher (ported from main.ts).
import { host, svc, toast, panelToast, uRead, uStat, uWrite, storeGet, storeSet, saveAutoSave, loadAutoSave, invalidateGitFor, asRecord, asString, type StatInfo } from "./api";
import { base } from "./paths";
import { store as S, autoSaveT, cwdReady } from "./state";
import { dropVid } from "./media";
import { errMsg, langOf, isArchive, isPreviewable, isStringArray } from "./util";
import { t } from "./i18n";
import type { ModalState, Tab } from "./types";
import { currentRows, touchRecent, underProject, navTo, refresh } from "./nav";

export function updateBadge() {
  let n = 0; for (const tab of S.tabs.values()) if (tab.dirty) n++;
  try { void host.setBadge(n > 0 ? n : null).catch(() => undefined); } catch { /* badge unsupported */ }
}

// ---------- editor state ----------
export async function openFile(path: string) {
  if (S.surface === "dialog") return;
  // instant feedback first: route from the already-loaded list, stat only if unknown
  const row = currentRows().find(r => r.path === path);
  if (row?.kind === "directory") { void navTo(path); return; }
  if (isArchive(path)) { openArchive(path); return; }
  const knownSize = row && typeof row.size === "number" ? row.size : null;
  if (knownSize !== null && knownSize > 2_000_000 && !S.serviceOk) { toast("error", t("op.fileTooBig")); return; }
  S.opening = path;
  const seq = ++S.openSeq; // every tap is a generation; losers of the race paint nothing
  const alive = () => seq === S.openSeq;
  try {
    // An "other" row (e.g. a symlink surfaced by deep search or the host
    // fallback, where kind could not be resolved) must not synthesize a
    // stat from the row — follow-stat instead so a linked folder navigates.
    const st: StatInfo = row && row.kind !== "other"
      ? { kind: row.kind, size: knownSize ?? 0 }
      : await uStat(path);
    if (!alive()) return;
    if (st.kind === "directory") { S.opening = null; void navTo(path); return; }
    const size = st.size ?? 0;
    if (size > 2_000_000 && !S.serviceOk) { S.opening = null; toast("error", t("op.fileTooBig")); return; }
    touchRecent(path);
    const existing = S.tabs.get(path);
    if (existing) { S.opening = null; S.activeTab = path; S.editorOpen = true; void checkExternalChanges(true); return; }
    // Large text files go through the service (8 MB read cap). Only when even
    // that fails do we show the placeholder, and that tab is read-only so a
    // save can never replace the real file with the placeholder text.
    let content = "";
    let readOnly = false;
    if (S.serviceOk) {
      try { content = await uRead(path); }
      catch { content = t("op.binaryPlaceholder"); readOnly = true; }
    } else {
      content = await uRead(path);
    }
    if (!alive()) return;
    if (content.includes("\0")) { S.opening = null; openBinary(path); return; }
    // A multi-megabyte text file is real content, but a 100k-line gutter would
    // freeze the editor. Show it read-only in the preview instead.
    const hugeText = content.length > 2_000_000;
    let mtime: number | undefined, mtimeSize: number | undefined;
    try {
      const fresh: StatInfo = st.mtime !== undefined ? st : await uStat(path);
      mtime = fresh.mtime; mtimeSize = fresh.size ?? size;
    } catch { /* keep the opened content without fresh stat */ }
    S.tabs.set(path, { path, kind: "text", content, saved: content, dirty: false, lang: langOf(base(path)), preview: hugeText || isPreviewable(path), wrap: false, mtime, size: mtimeSize, conflict: false, readOnly: readOnly || hugeText });
    S.activeTab = path; S.editorOpen = true; S.drawer = false; S.findOpen = false;
    updateBadge();
  } catch (e: unknown) { if (alive()) toast("error", t("op.openFailed", { msg: errMsg(e, 180) })); }
  finally { if (alive()) S.opening = null; }
}

// ---------- archive tab: list what's inside instead of binary garbage ----------
export function openArchive(path: string) {
  touchRecent(path);
  if (!S.tabs.has(path)) S.tabs.set(path, { path, kind: "archive", content: "", saved: "", dirty: false, lang: "zip", preview: true, wrap: false });
  S.activeTab = path; S.editorOpen = true; S.drawer = false; S.findOpen = false;
}
export async function previewInner(arcPath: string, entry: string) {
  const v = S.arcStates.get(arcPath); if (!v) return;
  v.inner = null; v.innerLoading = true;
  try {
    const r = asRecord(await svc("GET", "/archive-read", { path: arcPath, entry, max: "200000" }));
    const text = asString(r?.content) ?? "";
    if (text.includes("\0")) throw new Error(t("op.binaryPlaceholder"));
    v.inner = { name: entry, content: text, truncated: r?.truncated === true };
  } catch (e: unknown) {
    toast("error", t("op.noPreview", { msg: errMsg(e, 160) }));
  } finally { v.innerLoading = false; }
}

// ---------- binary tab: info + hex instead of mojibake ----------
export function openBinary(path: string) {
  touchRecent(path);
  if (!S.tabs.has(path)) S.tabs.set(path, { path, kind: "binary", content: "", saved: "", dirty: false, lang: "binary", preview: true, wrap: false });
  S.activeTab = path; S.editorOpen = true; S.drawer = false; S.findOpen = false;
}

// ---------- auto-save ----------
// One debounce per open tab. Writes go straight to disk without re-rendering,
// so the caret never jumps and a save never interrupts typing.
let autoSaveWriteAt = 0; // last local toggle: don't let a stale read undo it
export function clearAutoSave(path: string) {
  const timer = autoSaveT.get(path);
  if (timer) { clearTimeout(timer); autoSaveT.delete(path); }
}
export function scheduleAutoSave(t: Tab) {
  clearAutoSave(t.path);
  if (!S.autoSave || !t.dirty) return;
  autoSaveT.set(t.path, setTimeout(() => { autoSaveT.delete(t.path); void flushAutoSave(t.path); }, 1200));
}
export async function flushAutoSave(path: string): Promise<boolean> {
  clearAutoSave(path);
  const tab = S.tabs.get(path);
  if (!tab) return true;
  if (tab.kind !== "text" || tab.readOnly || !tab.dirty) return true;
  const content = tab.content; // snapshot: typing may continue while the write is in flight
  try {
    await uWrite(path, content);
    tab.saved = content;
    tab.dirty = tab.content !== content;
    try {
      const st = await uStat(path);
      if (st.kind !== "missing") { tab.mtime = st.mtime; tab.size = st.size; }
    } catch { /* keep the saved content without fresh stat */ }
    if (tab.dirty) scheduleAutoSave(tab); // keystrokes arrived mid-write: save again
    else { tab.conflict = false; updateBadge(); clearConflictBanner(path); panelToast("success", t("op.saved", { name: base(path) })); }
    return true;
  } catch (e: unknown) {
    toast("error", t("op.autoSaveFailed", { msg: errMsg(e, 200) }));
    return false;
  }
}
export function setAutoSave(on: boolean) {
  S.autoSave = on; autoSaveWriteAt = Date.now(); saveAutoSave(on);
  if (on) { for (const tab of S.tabs.values()) scheduleAutoSave(tab); toast("info", t("op.autoSaveOn")); }
  else { for (const p of [...autoSaveT.keys()]) clearAutoSave(p); toast("info", t("op.autoSaveOff")); }
}
// Another project's panel may have changed the preference: converge on it
// whenever this panel is shown again, without a full reload.
export async function syncAutoSave() {
  if (!cwdReady || Date.now() - autoSaveWriteAt < 1500) return;
  const on = await loadAutoSave(S.autoSave);
  if (on !== S.autoSave) S.autoSave = on;
}
export async function saveTab(path: string) {
  clearAutoSave(path);
  const tab = S.tabs.get(path);
  if (!tab) return;
  if (tab.kind !== "text" || tab.readOnly) return;
  try {
    await uWrite(path, tab.content);
    tab.saved = tab.content; tab.dirty = false; tab.conflict = false;
    try {
      const st = await uStat(path);
      if (st.kind !== "missing") { tab.mtime = st.mtime; tab.size = st.size; }
    } catch { /* keep the saved content without fresh stat */ }
    invalidateGitFor(path);
    toast("success", t("op.saved", { name: base(path) }));
    panelToast("success", t("op.saved", { name: base(path) }));
    clearConflictBanner(path);
    updateBadge();
    await refresh(true);
  } catch (e: unknown) { toast("error", t("op.saveFailed", { msg: errMsg(e, 200) })); }
}
export function closeTab(p: string, force = false) {
  const tab = S.tabs.get(p);
  if (tab?.dirty && !force) {
    // auto-save on: flush the pending edit, then close without a prompt
    if (S.autoSave) { void flushAutoSave(p).then(ok => { if (ok) closeTab(p, true); }); return; }
    askModal({ kind: "discard", paths: [p] }); return;
  }
  clearAutoSave(p);
  S.tabs.delete(p);
  S.arcStates.delete(p); S.binStates.delete(p); dropVid(p);
  S.imgStates.delete(p);
  S.blameByPath.delete(p);
  if (S.activeTab === p) S.activeTab = [...S.tabs.keys()][0] ?? null;
  if (!S.tabs.size) { S.editorOpen = false; S.findOpen = false; }
  updateBadge();
}
// Rename/move changed a path on disk: keep open tabs pointing at the new one.
// Without this a dirty tab kept saving to the old path and recreated it, and a
// deleted tab kept polling a path that no longer exists.
export function rekeyTabs(from: string, to: string) {
  const move = (p: string) => (p === from ? to : p.startsWith(`${from  }/`) ? to + p.slice(from.length) : null);
  for (const [p, tab] of [...S.tabs]) {
    const np = move(p);
    if (!np) continue;
    clearAutoSave(p);
    S.tabs.delete(p);
    S.tabs.set(np, { ...tab, path: np });
    if (S.activeTab === p) S.activeTab = np;
    if (S.opening === p) S.opening = np;
    S.arcStates.delete(p); S.binStates.delete(p); dropVid(p); S.imgStates.delete(p);
    S.blameByPath.delete(p);
  }
  updateBadge();
}
export function closeAllTabs(force = false) {
  const dirty = [...S.tabs.values()].filter(tab => tab.dirty);
  if (!force && dirty.length) {
    if (S.autoSave) { void Promise.all(dirty.map(tab => flushAutoSave(tab.path))).then(ok => { if (ok.every(Boolean)) closeAllTabs(true); }); return; }
    askModal({ kind: "discard", all: true }); return;
  }
  for (const p of [...autoSaveT.keys()]) clearAutoSave(p);
  for (const p of [...S.vidStates.keys()]) dropVid(p);
  S.tabs.clear(); S.activeTab = null; S.editorOpen = false; S.findOpen = false;
  updateBadge();
}
export function dirtyCount(): number { let n = 0; for (const tab of S.tabs.values()) if (tab.dirty) n++; return n; }
// ---------- per-project tab memory ----------
// Project files are memorized per project, home files globally: switching
// A -> B -> A restores exactly what was open in each project. Storage keys:
// `tabs.home` (global home paths) and `tabs.project:<dir>` (paths under that
// project). The legacy global `tabs` key migrates split on first read.
export let tabsSwitching = false;
export function tabsHomeKey(): string { return "tabs.home"; }
export function tabsProjectKey(dir: string | null): string { return `tabs.project:${dir ?? ""}`; }
function parseTabList(v: unknown): { paths: string[]; active: string | null } {
  const rec = asRecord(v);
  const paths = rec && isStringArray(rec.paths) ? rec.paths.slice(0, 16) : [];
  const active = rec ? asString(rec.active) ?? null : null;
  return { paths, active };
}
export function persistTabsFor(dir: string | null): void {
  const home: string[] = [];
  const proj: string[] = [];
  for (const p of S.tabs.keys()) {
    if (p.startsWith("~")) home.push(p);
    else if (dir && underProject(p, dir)) proj.push(p);
    // foreign paths are pruned, never memorized
  }
  const active = S.activeTab;
  const activeIsHome = active?.startsWith("~") ?? false;
  storeSet(tabsHomeKey(), {
    paths: home.slice(0, 16),
    active: activeIsHome ? active : (home[0] ?? null),
  });
  if (dir) {
    const activeIsProj = !!active && !activeIsHome && underProject(active, dir);
    storeSet(tabsProjectKey(dir), {
      paths: proj.slice(0, 16),
      active: activeIsProj ? active : (proj[0] ?? null),
    });
  }
}
async function readWithLegacy(dir: string | null): Promise<{ home: { paths: string[]; active: string | null }; proj: { paths: string[]; active: string | null } }> {
  const [homeRaw, projRaw, legacyRaw] = await Promise.all([
    storeGet<unknown>(tabsHomeKey(), null),
    storeGet<unknown>(dir ? tabsProjectKey(dir) : "tabs", null),
    storeGet<unknown>("tabs", null),
  ]);
  let home = parseTabList(homeRaw);
  let proj = parseTabList(projRaw);
  const legacy = parseTabList(legacyRaw);
  // migrate from the legacy global key when the split keys have nothing yet
  if (!home.paths.length && legacy.paths.length) {
    const hp = legacy.paths.filter((p) => p.startsWith("~"));
    if (hp.length) {
      const legacyIsHome = legacy.active?.startsWith("~") ?? false;
      home = { paths: hp.slice(0, 16), active: legacyIsHome ? legacy.active : (hp[0] ?? null) };
      storeSet(tabsHomeKey(), { paths: home.paths, active: home.active });
    }
  }
  if (dir && !proj.paths.length && legacy.paths.length) {
    const pp = legacy.paths.filter((p) => !p.startsWith("~") && underProject(p, dir));
    if (pp.length) {
      const legacyIsProj = !!legacy.active && !legacy.active.startsWith("~") && underProject(legacy.active, dir);
      proj = { paths: pp.slice(0, 16), active: legacyIsProj ? legacy.active : (pp[0] ?? null) };
      storeSet(tabsProjectKey(dir), { paths: proj.paths, active: proj.active });
    }
  }
  return { home, proj };
}
export async function restoreProjectTabs(dir: string | null): Promise<void> {
  const target = dir;
  let homePaths: string[] = [];
  let projPaths: string[] = [];
  let homeActive: string | null = null;
  let projActive: string | null = null;
  try {
    const { home, proj } = await readWithLegacy(target);
    homePaths = home.paths.filter((p) => p.startsWith("~"));
    projPaths = target ? proj.paths.filter((p) => !p.startsWith("~") && underProject(p, target)) : [];
    homeActive = home.active;
    projActive = proj.active;
  } catch { /* corrupted storage reads as empty: open nothing */ }
  for (const p of [...homePaths, ...projPaths].slice(0, 16)) {
    if (S.projectDir !== target) return; // switched again mid-restore
    if (!p || S.tabs.has(p)) continue;
    try {
      const st = await uStat(p);
      if (st.kind === "file") await openFile(p);
    } catch { /* skip a tab that vanished or cannot be read */ }
  }
  if (S.projectDir !== target) return;
  if (projActive && S.tabs.has(projActive)) S.activeTab = projActive;
  else if (homeActive && S.tabs.has(homeActive) && !S.activeTab) S.activeTab = homeActive;
}
// Switch A -> B: memorize A's project tabs, drop foreign files (dirty saved
// first), then reopen B's memorized tabs. Home tabs stay open throughout.
export async function switchProjectTabs(oldDir: string | null, newDir: string | null): Promise<void> {
  if (oldDir && oldDir !== newDir) persistTabsFor(oldDir);
  tabsSwitching = true;
  try {
    await pruneProjectTabs(newDir);
    if (S.projectDir !== newDir) return;
    await restoreProjectTabs(newDir);
  } finally {
    tabsSwitching = false;
  }
  // persist the reconciled set so a fast switch-back reads fresh memory
  persistTabsFor(newDir);
}
// ---------- project switch: close files that belong to another project ----------
// Home tabs stay (they are global), tabs under the new project stay. Everything
// else belongs to the project we left: save dirty edits first (never discard),
// then close the tab. A failed write keeps its tab open with an error toast.
function removeTabQuiet(p: string) {
  clearAutoSave(p);
  S.tabs.delete(p);
  S.arcStates.delete(p); S.binStates.delete(p); dropVid(p);
  S.imgStates.delete(p);
  S.blameByPath.delete(p);
  if (S.activeTab === p) S.activeTab = null;
}
function afterTabDrop() {
  if (S.activeTab === null) S.activeTab = [...S.tabs.keys()][0] ?? null;
  if (!S.tabs.size) { S.editorOpen = false; S.findOpen = false; }
  updateBadge();
}
export function pruneProjectTabs(dir: string | null): Promise<void> {
  // Cancel any in-flight open from the project we left: without this a slow
  // read that loses its race after the switch reopens the old file here.
  S.openSeq++;
  if (S.opening && !S.opening.startsWith("~") && !(dir && underProject(S.opening, dir))) {
    S.opening = null;
  }
  const drop = [...S.tabs.keys()].filter(p => !p.startsWith("~") && !(dir && underProject(p, dir)));
  if (!drop.length) return Promise.resolve();
  const dirty = drop.filter(p => S.tabs.get(p)?.dirty);
  for (const p of drop) if (!dirty.includes(p)) removeTabQuiet(p);
  if (!dirty.length) { afterTabDrop(); return Promise.resolve(); }
  return Promise.all(dirty.map(async (p) => {
    const ok = await flushAutoSave(p);
    if (!ok) return;
    const tab = S.tabs.get(p);
    if (!tab || tab.dirty) return; // typed again mid-write: keep it open
    removeTabQuiet(p);
  })).then(() => {
    const savedClosed = dirty.filter(p => !S.tabs.has(p)).length;
    const kept = dirty.filter(p => S.tabs.has(p)).length;
    if (savedClosed) toast("info", t("op.savedClosedPrev", { n: savedClosed }));
    if (kept) toast("error", t("op.unsavedKept", { n: kept }));
    afterTabDrop();
  });
}

// ---------- external change watcher ----------
// Open text files listen for changes made outside the panel (an agent, another
// panel, the terminal). A quiet poll stats each open file; a clean tab reloads
// in place (the editor applies it without touching scroll or caret), a dirty
// tab keeps the user's edits and flags a conflict instead.
let watchBusy = false;
let watchTimer: ReturnType<typeof setInterval> | null = null;
export async function checkExternalChanges(activeOnly = false): Promise<void> {
  if (watchBusy || !S.tabs.size) return;
  const paths = [...S.tabs.keys()].filter(p => S.tabs.get(p)?.kind === "text");
  if (!paths.length) return;
  paths.sort((a, b) => (a === S.activeTab ? -1 : 0) - (b === S.activeTab ? -1 : 0));
  watchBusy = true;
  try {
    for (const p of paths) {
      if (activeOnly && p !== S.activeTab) continue;
      const tab = S.tabs.get(p);
      if (!tab) continue;
      if (tab.kind !== "text" || tab.readOnly) continue;
      try {
        const st = await uStat(p);
        if (st.kind === "missing") continue; // deleted: keep the tab, don't nuke edits
        const mtime = st.mtime ?? 0, size = st.size ?? 0;
        if (tab.mtime === undefined) { tab.mtime = mtime; tab.size = size; continue; }
        if (mtime === tab.mtime && size === tab.size) continue;
        if (tab.dirty) {
          // never clobber unsaved typing: remember the new baseline so we don't
          // nag again, and surface a reload bar on the active tab
          tab.mtime = mtime; tab.size = size;
          if (!tab.conflict) {
            tab.conflict = true;
            if (!(S.activeTab === p && S.editorOpen)) toast("info", t("op.changedOnDisk", { name: base(p) }));
          }
          continue;
        }
        if (size > 2_000_000 && !S.serviceOk) { tab.mtime = mtime; tab.size = size; continue; }
        const c = await uRead(p);
        if (c === tab.content) { tab.mtime = mtime; tab.size = size; continue; }
        if (c.includes("\0")) { tab.mtime = mtime; tab.size = size; continue; }
        applyExternalContent(p, c, mtime, size);
      } catch { /* one slow file must never stall the others */ }
    }
  } finally { watchBusy = false; }
}
// Clean tab changed on disk: swap the text in place. The editor component
// watches `extRev` and applies the swap without touching scroll or caret.
function applyExternalContent(path: string, content: string, mtime: number, size: number) {
  const tab = S.tabs.get(path);
  if (!tab) return;
  if (tab.kind !== "text") return;
  tab.content = content; tab.saved = content; tab.dirty = false; tab.mtime = mtime; tab.size = size; tab.conflict = false;
  updateBadge();
  clearConflictBanner(path);
}
export function startExternalWatcher() {
  if (watchTimer) return;
  watchTimer = setInterval(() => { void checkExternalChanges(false); }, 2500);
}

// ---------- modal + dropdown state ----------
// Anchor for a wide-mode dropdown: the spot it should open under. Callers
// pass the opener's rect (read off currentTarget at press time); the
// activeElement fallback stays for keyboard/programmatic opens.
export function pressAnchor(e: Event): { x: number; y: number } | undefined {
  const t = e.currentTarget;
  if (!(t instanceof Element)) return undefined;
  const r = t.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return undefined;
  return { x: r.left, y: r.bottom + 4 };
}
function dropAnchor(w: number) {
  const ae = document.activeElement as HTMLElement | null;
  const r = ae?.getBoundingClientRect();
  return {
    x: r ? Math.max(8, Math.min(r.left, innerWidth - w - 8)) : Math.max(8, innerWidth - w - 8),
    y: r ? r.bottom + 4 : 48,
  };
}
export function askModal(m: ModalState, anchor?: { x: number; y: number }) {
  S.modalError = null;
  if (S.wide && (m.kind === "newmenu" || m.kind === "options")) {
    // wide mode uses anchored dropdowns, never bottom sheets
    if (S.drop?.kind === m.kind) { S.drop = null; return; }
    const w = m.kind === "newmenu" ? 280 : 330;
    const fallback = dropAnchor(w);
    S.ctx = null;
    S.drop = {
      kind: m.kind,
      x: Math.max(8, Math.min(anchor?.x ?? fallback.x, innerWidth - w - 8)),
      y: anchor?.y ?? fallback.y,
    };
    S.modal = null;
    return;
  }
  S.drop = null;
  S.ctx = null;
  S.modal = m;
}
export function closeModal() { S.modal = null; S.drop = null; S.modalError = null; }
export function closeDrop() { S.drop = null; }
export function askTools(anchor?: { x: number; y: number }) {
  if (S.drop?.kind === "tools") { S.drop = null; return; }
  const fallback = dropAnchor(240);
  S.ctx = null;
  S.drop = {
    kind: "tools",
    x: Math.max(8, Math.min(anchor?.x ?? fallback.x, innerWidth - 240 - 8)),
    y: anchor?.y ?? fallback.y,
  };
  S.modal = null;
}
export function clearConflictBanner(path: string) {
  if (S.activeTab !== path) return;
  const tab = S.tabs.get(path);
  if (tab) tab.conflict = false;
}
export { storeSet };
