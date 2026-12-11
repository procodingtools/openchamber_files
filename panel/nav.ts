// Navigation, listing and search (ported from main.ts). render() calls are
// gone: mutations to the reactive store drive Vue updates.
import { dirSizeFor, ensureDirSizes, ensureGitDir, svc, storeGet, storeSet, toast, uList, uStat, asRecord, asString, asNumber } from "./api";
import { base, cwdAbs, dirOf, displayPath, extOf, join, norm } from "./paths";
import { store as S, PAGE, folderCache, folderCacheSet, projectCwdCache } from "./state";
import { syncAutoSave, switchProjectTabs } from "./tabs";
import { errMsg, matchQuery } from "./util";
import { cmp, t } from "./i18n";
import type { Entry, Row } from "./types";

export function rootBase(): string { return S.rootSel === "home" ? "~" : (S.projectDir ?? "~"); }
export function under(p: string, b: string): boolean {
  const n = norm(p), nb = norm(b).replace(/\/$/, "");
  return n === norm(b) || n.startsWith(`${nb  }/`);
}

// ---------- project scope ----------
// Host storage is global to the extension, so a project's last folder is keyed
// by that project's directory: switching projects must never restore another
// project's path. cwdReady flips once boot resolved the initial folder; until
// then the host's ready/directory context is authoritative and is only recorded.
function projectCwdKey(dir: string | null): string { return `cwd.project:${  dir ?? ""}`; }
export function underProject(p: string | null | undefined, dir: string | null): boolean {
  if (!p || !dir) return false;
  const n = norm(p), d = norm(dir).replace(/\/$/, "");
  return n === d || n.startsWith(`${d  }/`);
}
function cwdStoreKey(): string {
  return S.rootSel === "home" ? "cwd.home" : projectCwdKey(S.projectDir);
}
export async function savedProjectCwd(dir: string | null, fast = false): Promise<string> {
  if (!dir) return "~";
  if (fast) return savedProjectCwdFast(dir);
  // Storage is untrusted (older builds, other writers), so read it as unknown
  // and only trust it after the checks below.
  const scoped = await storeGet<unknown>(projectCwdKey(dir), "");
  if (typeof scoped === "string" && underProject(scoped, dir)) {
    const p = norm(scoped);
    if (await folderExists(p)) { projectCwdCache.set(dir, p); return p; }
    storeSet(projectCwdKey(dir), ""); // path is gone — forget it
  }
  // one-time migration from the old global key — only when it really belongs
  // to this project, otherwise it is another project's leftover path
  const legacy = await storeGet<unknown>("cwd.project", "");
  if (typeof legacy === "string" && underProject(legacy, dir)) {
    const p = norm(legacy);
    if (await folderExists(p)) {
      storeSet(projectCwdKey(dir), p);
      projectCwdCache.set(dir, p);
      return p;
    }
  }
  projectCwdCache.set(dir, dir);
  return dir;
}
export async function folderExists(p: string, svcTimeoutMs = 30000, hostTimeoutMs = 25000): Promise<boolean> {
  const st = await uStat(p, svcTimeoutMs, hostTimeoutMs);
  return st.kind === "directory";
}
// Fast restore for project switches: storage-only (1500ms cap), no stat blocks
// paint. Timeout or missing storage falls back to the project root without
// clearing the saved key (unknown, not missing). A background slow stat heals
// the key only when the path is confirmed gone; listing confirms the rest.
async function savedProjectCwdFast(dir: string): Promise<string> {
  const SCOPE_MS = 1500;
  const [scoped, legacy] = await Promise.all([
    storeGet<unknown>(projectCwdKey(dir), "", SCOPE_MS),
    storeGet<unknown>("cwd.project", "", SCOPE_MS),
  ]);
  const pick = typeof scoped === "string" && underProject(scoped, dir) ? norm(scoped)
    : typeof legacy === "string" && underProject(legacy, dir) ? norm(legacy) : null;
  if (pick) {
    projectCwdCache.set(dir, pick);
    if (typeof scoped !== "string" || !underProject(scoped, dir)) storeSet(projectCwdKey(dir), pick);
    // background heal: forget only on confirmed non-directory via slow stat;
    // timeout stays unknown and keeps the key (uStat returns missing on error,
    // so only heal when service positively confirms — listing surfaces the rest).
    void uStat(pick).then((st) => {
      if (st.kind !== "directory" && S.projectDir === dir) {
        // do not yank the painted list here; just forget the saved key so the
        // next switch falls back to the root instead of the gone folder
        if (projectCwdCache.get(dir) === pick) projectCwdCache.delete(dir);
      }
    }).catch(() => undefined);
    return pick;
  }
  projectCwdCache.set(dir, dir);
  return dir;
}
export function paintProjectDir(dir: string) {
  S.cwd = norm(dir);
  S.history = []; S.hIndex = -1; pushHist(S.cwd);
  S.treeCache.clear(); S.treeOpen.clear(); resetView();
  openAncestors(S.cwd);
  if (paintCached(cwdAbs())) { void refresh(true); return; }
  S.raw = []; S.entries = []; S.loading = true; S.banner = null;
  void refresh();
}
export async function adoptProjectChange(dir: string | null, oldDir?: string | null) {
  void syncAutoSave(); // global preference: a previous project's panel may have toggled it
  // open files follow their project: memorize the project we left, drop its
  // files (dirty tabs are written first, never discarded), then reopen the
  // new project's memorized tabs. Home tabs stay open throughout.
  void switchProjectTabs(oldDir ?? null, dir);
  if (S.rootSel !== "project") return;
  if (!dir) { paintProjectDir("~"); return; }
  // known from this session: paint the remembered folder on the first frame
  const cached = projectCwdCache.get(dir);
  if (cached && underProject(cached, dir)) { paintProjectDir(cached); return; }
  // first visit in this session: resolve the saved folder before painting, so
  // the project root never flashes ahead of it; a later switch or manual
  // navigation wins over this restore. Show the skeleton immediately so the
  // switch itself is detected instantly (old list never lingers).
  const before = S.cwd;
  resetView();
  S.raw = []; S.entries = []; S.loading = true; S.banner = null; S.disk = null;
  const saved = await savedProjectCwd(dir, true);
  if (S.projectDir !== dir || S.cwd !== before) return;
  paintProjectDir(saved);
}
export function treeRoot(): string { const b = rootBase(); return under(cwdAbs(), b) ? norm(b) : cwdAbs(); }
export function openAncestors(dir: string) {
  const root = treeRoot();
  let cur = norm(dir), guard = 0;
  while (guard++ < 60) {
    const up = dirOf(cur);
    if (up === cur || norm(up) === root || !under(up, root)) break;
    S.treeOpen.add(norm(up));
    cur = up;
  }
}
export function pushHist(p: string) {
  S.history = S.history.slice(0, S.hIndex + 1);
  S.history.push(p); S.hIndex = S.history.length - 1;
  if (S.history.length > 80) { S.history.shift(); S.hIndex--; }
}
export function resetView() { searchSeq++; clearSearchTimers(); S.searching = false; S.selection.clear(); S.globalResults = null; S.search = ""; S.shown = PAGE; S.disk = null; }
// Folder cache: revisit paints instantly, first visit shows the skeleton.
// paintCached returns true when dir was seen before: S.raw/entries are restored
// synchronously (no loader flash) and the caller must revalidate quietly.
export function paintCached(dir: string): boolean {
  const hit = folderCache.get(norm(dir));
  if (!hit) return false;
  S.raw = hit.slice();
  S.banner = null;
  S.loading = false;
  applyView();
  // Start folder sizes from the instant paint so they race (not trail) the
  // quiet revalidation the caller schedules next.
  ensureDirSizes(dir);
  return true;
}
export async function navTo(p: string, push = true) {
  S.cwd = norm(p); resetView(); S.drawer = false;
  if (push) pushHist(S.cwd);
  openAncestors(S.cwd);
  if (S.rootSel === "project" && S.projectDir) projectCwdCache.set(S.projectDir, S.cwd);
  storeSet(cwdStoreKey(), S.cwd); // fire-and-forget: never block the switch on persistence
  if (paintCached(cwdAbs())) { void refresh(true); return; }
  S.raw = []; S.entries = []; S.loading = true; S.banner = null;
  await refresh();
}
export function goHist(d: number) {
  const n = S.hIndex + d;
  if (n < 0 || n >= S.history.length) return;
  const next = S.history[n];
  if (next === undefined) return;
  S.hIndex = n; S.cwd = next; resetView(); openAncestors(S.cwd);
  if (S.rootSel === "project" && S.projectDir) projectCwdCache.set(S.projectDir, S.cwd);
  storeSet(cwdStoreKey(), S.cwd);
  if (paintCached(cwdAbs())) { void refresh(true); return; }
  S.raw = []; S.entries = []; S.loading = true; S.banner = null;
  void refresh();
}
export async function switchRoot(id: "project" | "home") {
  S.rootSel = id;
  if (id === "home") {
    const home = await storeGet<unknown>("cwd.home", "");
    S.cwd = typeof home === "string" && home !== "" && norm(home).startsWith("~") ? norm(home) : "~";
  } else {
    S.cwd = await savedProjectCwd(S.projectDir);
  }
  if (!S.cwd) S.cwd = id === "home" ? "~" : (S.projectDir ?? "~");
  S.treeCache.clear(); resetView(); S.drawer = false;
  storeSet("root", id); // fire-and-forget: never block the switch on persistence
  pushHist(cwdAbs()); openAncestors(cwdAbs());
  if (paintCached(cwdAbs())) { void refresh(true); return; }
  S.raw = []; S.entries = []; S.loading = true; S.banner = null;
  await refresh();
}

// quiet = re-list without the loading skeleton (after save / ops).
// Cached (or already painted) folders never flash the skeleton: they keep the
// instant paint and revalidate quietly in the background. Only a folder with
// nothing to show (first visit) sets loading=true.
// Paint a listing for dir (shared by refresh and the browser watcher, so a
// poll hit never pays for a second list). Ends the skeleton and schedules
// the folder-size + git badges in the background.
export function applyListing(dir: string, all: Entry[]) {
  S.raw = all;
  folderCacheSet(norm(dir), all.slice());
  S.treeCache.set(dir, all.filter(e => e.kind === "directory"));
  S.banner = null;
  S.loading = false;
  applyView();
  if (S.serviceOk) {
    void svc("GET", "/disk", { path: dir }).then((d) => {
      if (cwdAbs() !== dir) return;
      const rec = asRecord(d);
      const used = asNumber(rec?.used);
      if (used === undefined) return;
      S.disk = { used, files: asNumber(rec?.files) ?? 0, dirs: asNumber(rec?.dirs) ?? 0 };
    }).catch(() => undefined);
    ensureGitDir(dir);
    ensureDirSizes(dir);
  }
}

export async function refresh(quiet = false) {
  const dir = cwdAbs();
  const key = norm(dir);
  if (!quiet && (folderCache.has(key) || S.raw.length > 0)) quiet = true;
  // Folder sizes race the file listing on a separate call: start from the
  // cached entries now so the first response paints immediately instead of
  // waiting for the full per-file stat pass below. (Cold folders with no
  // cache are covered by the fast phase's applyListing instead.)
  const cached = folderCache.get(key);
  if (cached) {
    const names = cached.filter(e => e.kind === "directory").map(e => e.name);
    if (names.length) ensureDirSizes(dir, false, names);
  }
  // Background revalidation keeps the instant paint (no skeleton) but shows
  // the top Loadbar through the busy set until the fresh listing lands.
  if (quiet) S.busy.add("refresh");
  try {
    if (!quiet) { S.loading = true; }
  // Cold (skeleton showing): paint names instantly, then fill sizes/mtimes in
  // the background so the first paint never waits on per-file stat. Fast phase
  // uses short budgets (switches feel instant); full phase keeps long budgets.
  if (!quiet) {
    try {
      const names = await uList(dir, true, 8000, 8000);
      if (dir !== cwdAbs()) return; // navigated away meanwhile
      applyListing(dir, names);
    } catch { /* fast paint failed: the full list below still runs */ }
    if (dir !== cwdAbs()) return;
  }
  try {
    const all = await uList(dir);
    if (dir !== cwdAbs()) return; // navigated away meanwhile
    applyListing(dir, all);
  } catch (e: unknown) {
    if (dir !== cwdAbs()) return; // navigated away meanwhile
    // Background revalidation must never wipe the instant paint: keep the
    // cached/painted list and only surface the error. Only a first visit with
    // nothing to show falls back to empty + banner (or stale cache if any).
    if (!S.raw.length) {
      const stale = folderCache.get(key);
      if (stale) { S.raw = stale.slice(); }
      else S.raw = [];
    }
    S.banner = { tone: "error", text: t("op.cannotList", { path: displayPath(dir), msg: errMsg(e, 280) }) };
  }
    S.loading = false; applyView();
  } finally {
    if (quiet) S.busy.delete("refresh");
  }
}

// Sort value for the size column: files use their stat size, folders the
// cached recursive size; missing sizes sort as -1 (bottom in ascending).
function sizeForSort(dir: string, e: Entry): number {
  if (e.kind !== "directory") return e.size ?? -1;
  const st = dirSizeFor(join(dir, e.name));
  return st && st.checkedAt > 0 && !st.error ? st.size : -1;
}
// filter + sort the loaded folder (no IO)
export function applyView() {
  const dir = cwdAbs();
  let entries = S.raw.slice();
  if (!S.showHidden) entries = entries.filter(e => !e.name.startsWith("."));
  const q = S.search.trim();
  if (q && !S.globalResults) entries = entries.filter(e => matchQuery(join(dir, e.name), e.name, q, S.searchRegex));
  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    const c = S.sortKey === "name" ? cmp(a.name, b.name)
      : S.sortKey === "size" ? sizeForSort(dir, a) - sizeForSort(dir, b)
      : S.sortKey === "mtime" ? (a.mtime ?? 0) - (b.mtime ?? 0)
      : cmp(extOf(a.name), extOf(b.name)) || cmp(a.name, b.name);
    return c * S.sortDir;
  });
  S.entries = entries;
}
export function currentRows(): Row[] {
  if (S.globalResults) return S.globalResults.map(r => ({ name: r.name || base(r.path), kind: r.kind, path: r.path, deep: true }));
  const dir = cwdAbs();
  return S.entries.map(e => ({ ...e, path: join(dir, e.name) }));
}
export function isDirPath(p: string): boolean {
  const r = currentRows().find(x => x.path === p);
  if (r) return r.kind === "directory";
  for (const [d, kids] of S.treeCache) if (kids.some(k => join(d, k.name) === p)) return true;
  return false;
}

// ---------- search ----------
let filterT: ReturnType<typeof setTimeout> | null = null;
let deepT: ReturnType<typeof setTimeout> | null = null;
let searchSeq = 0; // deep-search generation: a slow walk that loses a race never paints
function clearSearchTimers() {
  if (filterT !== null) { clearTimeout(filterT); filterT = null; }
  if (deepT !== null) { clearTimeout(deepT); deepT = null; }
}
export function onSearchInput(v: string) {
  searchSeq++;
  S.search = v; S.globalResults = null; S.shown = PAGE;
  clearSearchTimers();
  filterT = setTimeout(() => { applyView(); }, 110);
  // Path queries (contain "/" or "\") imply a subtree search: shallow only
  // holds direct children, so `public/*.png` can never match there. Auto-run
  // the existing deep search after typing pauses. Fires from this
  // event-handler timer only — never from render/computed — and the seq +
  // dir + query checks in globalSearch() drop stale landings.
  const q0 = v.trim();
  if (q0.includes("/") || q0.includes("\\")) {
    const dir0 = cwdAbs();
    deepT = setTimeout(() => {
      deepT = null;
      if (S.search.trim() !== q0 || cwdAbs() !== dir0) return;
      if (!q0) return;
      if (S.loading) return;
      if (!S.serviceOk) return;
      void globalSearch();
    }, 550);
  }
}
export function clearSearch() { searchSeq++; clearSearchTimers(); S.searching = false; S.search = ""; S.globalResults = null; S.shown = PAGE; applyView(); }
// Enter = deep search through the service. Without it, the live filter is all there is.
export async function globalSearch() {
  const q = S.search.trim();
  if (!q) { clearSearch(); return; }
  if (!S.serviceOk) { S.globalResults = null; applyView(); return; }
  const seq = ++searchSeq;
  const dir = cwdAbs();
  S.searching = true;
  try {
    const r = asRecord(await svc("GET", "/search", {
      dir, q,
      content: S.searchContent ? "1" : "0",
      regex: S.searchRegex ? "1" : "0", max: "200",
      hidden: S.showHidden ? "1" : "0",
    }, undefined, undefined, false, 120000));
    if (seq !== searchSeq || cwdAbs() !== dir || S.search.trim() !== q) return;
    const raw = r?.results;
    const results: { path: string; name: string; kind: Entry["kind"] }[] = [];
    if (Array.isArray(raw)) {
      for (const item of raw) {
        const rec = asRecord(item);
        const path = asString(rec?.path);
        if (!path) continue;
        const name = asString(rec?.name) ?? base(path);
        const kind = asString(rec?.kind);
        results.push({ path, name, kind: kind === "directory" ? "directory" : kind === "other" ? "other" : "file" });
      }
    }
    S.globalResults = results;
    S.shown = PAGE;
    if (!S.globalResults.length) toast("info", t("op.noDeepResults", { q: q.slice(0, 60) }));
  } catch (e: unknown) {
    if (seq !== searchSeq || cwdAbs() !== dir) return;
    toast("error", t("op.searchFailed", { msg: errMsg(e, 160) }));
    S.globalResults = null;
  } finally {
    if (seq === searchSeq) S.searching = false;
  }
}
export function touchRecent(p: string) {
  S.recent = [p, ...S.recent.filter(x => x !== p)].slice(0, 20);
  storeSet("recent", S.recent);
}
