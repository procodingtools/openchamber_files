// Host + service API layer (ported from main.ts). All waits are time-boxed.
import {
  connectHost,
  type FileListResult,
  type GuestRequestMethod,
  type GuestServiceRequest,
  type HostClient,
  type JsonValue,
} from "@openchamber/sdk";
import { b64ToBytes, errMsg, withTimeout } from "./util";
import { t } from "./i18n";
import { dirOf, hostPathFor, join, norm } from "./paths";
import { store as S, blameLoading, gitLoading, gitTickLoading, dirSizeLoading, LS_KEY } from "./state";
import type { BlameLine, DirSizeState, Entry, GitDirState, GitStatus, ToastTone } from "./types";

export const host: HostClient = connectHost();

// ---------- service JSON helpers (narrow unknown service answers) ----------
type ServiceJson = Record<string, unknown>;
export function asRecord(v: unknown): ServiceJson | null {
  return typeof v === "object" && v !== null ? (v as ServiceJson) : null;
}
export function asString(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}
export function asNumber(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}
export function asBytes(v: unknown): Uint8Array<ArrayBuffer> | undefined {
  if (!(v instanceof Uint8Array)) return undefined;
  const out = new Uint8Array(v.byteLength);
  out.set(v);
  return out;
}

// ---------- storage ----------
// Fire-and-forget by design: persistence must never stall interaction, and no
// caller branches on the outcome. Failures vanish into the void operator.
export async function storeGet<T>(k: string, fb: T, timeoutMs = 8000): Promise<T> {
  try {
    const v = await withTimeout(host.storage.get(LS_KEY + k), timeoutMs, "settings");
    return v === undefined ? fb : (v as T);
  } catch { /* corrupted or unavailable storage reads as default */ return fb; }
}
export function storeSet(k: string, v: JsonValue): void {
  void withTimeout(host.storage.set(LS_KEY + k, v), 8000, "settings").catch(() => undefined);
}

// Auto-save is an extension-wide preference, never a per-project one. Some
// hosts scope default storage per project, so the value is mirrored to device
// storage when supported and read back from either place.
export async function loadAutoSave(fb: boolean): Promise<boolean> {
  const v = await storeGet<JsonValue | undefined>("autoSave", undefined);
  if (v !== undefined) return !!v;
  try {
    const d = await withTimeout(host.storage.get(`${LS_KEY  }autoSave`, { scope: "device" }), 8000, "settings");
    if (d !== undefined) return !!d;
  } catch { /* device scope unsupported: fall through to the fallback */ }
  return fb;
}
export function saveAutoSave(on: boolean): void {
  storeSet("autoSave", on);
  void withTimeout(host.storage.set(`${LS_KEY  }autoSave`, on, { scope: "device" }), 8000, "settings").catch(() => undefined);
}

// ---------- service client (unknown JSON out, narrowed at use sites) ----------
export async function svc(
  method: GuestRequestMethod,
  path: string,
  query?: Record<string, string>,
  body?: unknown,
  bytes?: Uint8Array<ArrayBuffer>,
  wantBytes?: boolean,
  timeoutMs = 60000,
): Promise<unknown> {
  // Raw service bytes need OpenChamber's serviceBytes bridge (2.9.1+); older
  // hosts only forward a text body, which is why a bytes call there came back
  // as "Host service request result was empty." Instead of failing, use the
  // service's base64 JSON answer for reads, and say plainly what is missing.
  if ((bytes !== undefined || wantBytes) && !S.serviceBytes) {
    if (wantBytes && method === "GET") {
      const q: Record<string, string> = { ...(query ?? {}) };
      const max = Number(q.max ?? "");
      if (!Number.isFinite(max) || max <= 0) q.max = "5000000";
      else if (max > 6_000_000) q.max = "6000000";
      const r = asRecord(await svc("GET", "/read-base64", q, undefined, undefined, false, timeoutMs));
      const content = asString(r?.content);
      if (content) return b64ToBytes(content);
      throw new Error(asString(r?.error) ?? t("op.noBase64"));
    }
    throw new Error(t("op.cannotMoveOldHost"));
  }
  const q = query ? `?${  new URLSearchParams(query).toString()}` : "";
  const req: GuestServiceRequest = { method, path: path + q };
  if (bytes !== undefined) req.bytes = bytes;
  else if (body !== undefined) req.body = typeof body === "string" ? body : JSON.stringify(body);
  if (wantBytes) req.responseType = "bytes";
  const r = await withTimeout(host.serviceRequest(req), timeoutMs, `${method  } ${  path}`);
  if (r.status < 200 || r.status >= 300) {
    // Text answers carry the error in body; byte answers may carry a prefix.
    let detail: string | undefined;
    if ("body" in r) detail = r.body;
    else if (r.bytes instanceof Uint8Array) {
      try { detail = new TextDecoder().decode(r.bytes.slice(0, 300)); } catch { detail = undefined; }
    }
    throw new Error(t("op.requestFailed", { code: r.status, msg: (detail ?? "").slice(0, 300) }));
  }
  if (wantBytes) {
    if ("bytes" in r && r.bytes instanceof Uint8Array) return r.bytes;
    throw new Error(t("op.noBytes"));
  }
  if (!("body" in r)) throw new Error(t("op.noBase64"));
  try { return JSON.parse(r.body) as unknown; } catch { return r.body; }
}

export async function checkService() {
  try {
    const st = await withTimeout(host.serviceStatus(), 15000, "status check");
    if (st.status === "ready" || st.status === "starting") {
      const h = asRecord(await svc("GET", "/health", undefined, undefined, undefined, false, 20000));
      if (h?.ok) { S.serviceOk = true; S.serviceMsg = ""; S.dismissedLimited = false; storeSet("dismissedLimited", false); S.serviceChecked = true; return; }
    }
    // try direct call (spawns)
    const h = asRecord(await svc("GET", "/health", undefined, undefined, undefined, false, 20000));
    S.serviceOk = !!h?.ok; S.serviceMsg = S.serviceOk ? "" : t("op.unavailable", { msg: "unhealthy" });
    if (S.serviceOk) { S.dismissedLimited = false; storeSet("dismissedLimited", false); }
  } catch (e: unknown) {
    S.serviceOk = false;
    // HostRequestError carries a machine-readable code (e.g. NO_SERVICE) that
    // the message alone may not contain, so prefer it when it is a string.
    const code = e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : undefined;
    const msg = e instanceof Error ? e.message : String(e);
    const cs = code ?? msg;
    S.serviceMsg = cs.includes("NO_SERVICE") ? t("op.noServiceSuffix") : t("op.unavailable", { msg: cs.slice(0, 120) });
  } finally {
    S.serviceChecked = true;
  }
}

// ---------- unified file ops (every wait is time-boxed) ----------
// Switch-paint uses short budgets (fast storage/stat/list) so detection feels
// instant; bulk ops keep the long defaults. Optional timeout params preserve
// existing callers: defaults are the long budgets.
export async function uList(dir: string, fast = false, svcTimeoutMs = 60000, hostTimeoutMs = 25000, statTimeoutMs = 8000): Promise<Entry[]> {
  if (S.serviceOk) {
    try {
      const r = asRecord(await svc("GET", "/list", fast ? { dir, stat: "0" } : { dir }, undefined, undefined, false, svcTimeoutMs));
      const entries = r?.entries;
      if (Array.isArray(entries)) {
        return entries.flatMap((e): Entry[] => {
          const rec = asRecord(e);
          const name = asString(rec?.name);
          const kind = asString(rec?.kind);
          if (!name || (kind !== "file" && kind !== "directory" && kind !== "other")) return [];
          const size = asNumber(rec?.size);
          const mtime = asNumber(rec?.mtime);
          const mode = asNumber(rec?.mode);
          const link = rec?.link === true ? true : undefined;
          return [{ name, kind, size, mtime, mode, link }];
        });
      }
    } catch { /* fall through to host listDir */ }
  }
  const hp = hostPathFor(dir);
  const { entries }: FileListResult = await withTimeout(host.listDir(hp), hostTimeoutMs, `List ${  dir}`);
  if (fast) return entries.map(e => ({ name: e.name, kind: e.kind }));
  // enrich with stat size/mtime (best effort, batched, capped so one slow file can't stall the list)
  const out: Entry[] = entries.map(e => ({ name: e.name, kind: e.kind }));
  await Promise.all(out.slice(0, 120).map(async (e) => {
    try {
      const p = hostPathFor(join(dir, e.name));
      const st = await withTimeout(host.stat(p), statTimeoutMs, `Stat ${  e.name}`);
      e.size = st.size; e.mtime = st.mtime;
      if (st.kind !== "missing") e.kind = st.kind;
    } catch { /* keep the un-enriched row */ }
  }));
  return out;
}
export async function uRead(path: string): Promise<string> {
  if (S.serviceOk) {
    try {
      const r = asRecord(await svc("GET", "/read", { path }, undefined, undefined, false, 60000));
      const content = asString(r?.content);
      if (content !== undefined) return content;
    } catch { /* fall through to host readFile */ }
  }
  const { content } = await withTimeout(host.readFile(hostPathFor(path)), 25000, `Read ${  path}`);
  return content;
}
export async function uWrite(path: string, content: string): Promise<void> {
  if (S.serviceOk) {
    try { await svc("POST", "/write", undefined, { path, content }, undefined, false, 60000); return; } catch { /* fall through */ }
  }
  await withTimeout(host.writeFile(hostPathFor(path), content), 25000, `Save ${  path}`);
}
// Normalized stat info from either the service (/stat, with mode) or host.stat.
export interface StatInfo {
  kind: "file" | "directory" | "other" | "missing";
  size?: number;
  mtime?: number;
  mode?: number;
  missing?: boolean;
}
export function asStatInfo(v: unknown): StatInfo | null {
  const r = asRecord(v);
  if (!r) return null;
  const kind = asString(r.kind);
  if (kind !== "file" && kind !== "directory" && kind !== "other" && kind !== "missing") return null;
  return {
    kind,
    size: asNumber(r.size),
    mtime: asNumber(r.mtime),
    mode: asNumber(r.mode),
    missing: r.missing === true ? true : undefined,
  };
}
export async function uStat(path: string, svcTimeoutMs = 30000, hostTimeoutMs = 25000): Promise<StatInfo> {
  if (S.serviceOk) {
    try {
      const r = asStatInfo(await svc("GET", "/stat", { path }, undefined, undefined, false, svcTimeoutMs));
      // the service sees every path the panel can see, so its "missing" is
      // authoritative: falling through to the host would 400 for paths outside
      // the host root on every watcher tick.
      if (r) return r;
    } catch { /* fall through to host stat */ }
  }
  try {
    const st = await withTimeout(host.stat(hostPathFor(path)), hostTimeoutMs, `Stat ${  path}`);
    return { kind: st.kind, size: st.size, mtime: st.mtime };
  } catch { return { kind: "missing", missing: true }; }
}
export async function uMkdir(path: string) {
  if (!S.serviceOk) throw new Error(t("op.newFoldersUnavailable"));
  await svc("POST", "/mkdir", undefined, { path });
}
export async function uDelete(path: string, recursive = true) {
  if (!S.serviceOk) throw new Error(t("op.deleteUnavailable"));
  await svc("POST", "/delete", undefined, { path, recursive });
}
export async function uRename(from: string, to: string) {
  if (!S.serviceOk) throw new Error(t("op.renameUnavailable"));
  await svc("POST", "/rename", undefined, { from, to });
}
export async function uCopy(from: string, to: string) {
  if (!S.serviceOk) throw new Error(t("op.copyUnavailable"));
  await svc("POST", "/copy", undefined, { from, to });
}

// ---------- git (service-only; hidden when the service is not approved) ----------
// Status is fetched per listed folder, cached 30s, and invalidated by refresh().
// Blame is fetched per open file only when the gutter toggle is on.
export function gitStateFor(dir: string): GitDirState | undefined { return S.gitByDir.get(norm(dir)); }
function relToRoot(root: string, p: string): string | null {
  const r = norm(root).replace(/\/$/, ""), n = norm(p);
  if (n === r) return "";
  if (n.startsWith(`${r  }/`)) return n.slice(r.length + 1);
  return null;
}
// A path is ignored when it or any ancestor directory is an ignored entry.
// git prunes everything below an ignored directory, so descendants must be
// resolved by prefix instead of an exact status lookup.
function withinIgnored(rel: string, ignored: Set<string>): boolean {
  let p = rel;
  while (p) {
    if (ignored.has(p)) return true;
    const i = p.lastIndexOf("/");
    if (i < 0) return false;
    p = p.slice(0, i);
  }
  return false;
}
export function gitInfoFor(dir: string, name: string, kind: Entry["kind"]): { status?: GitStatus; dirChanged?: boolean } {
  if (!S.serviceOk) return {};
  const st = gitStateFor(dir);
  if (!st?.root) return {};
  const relDir = relToRoot(st.root, dir);
  if (relDir === null) return {};
  const rel = relDir ? `${relDir  }/${  name}` : name;
  if (kind === "directory") {
    const s = st.files.get(rel);
    if (s !== undefined) return { status: s };
    if (withinIgnored(rel, st.ignored)) return { status: "ignored" };
    if (st.dirs.has(rel)) return { dirChanged: true };
    return {};
  }
  const s = st.files.get(rel);
  if (s) return { status: s };
  if (withinIgnored(rel, st.ignored)) return { status: "ignored" };
  return {};
}
// Repo scope for a selection: one shared root + repo-relative paths, or null.
// Walks up from each path's directory so tree-only folders (no cached status)
// still resolve. Mixed repos or unknown scope hide the Git menu items.
export function gitRepoOf(paths: string[]): { root: string; rels: { path: string; rel: string }[] } | null {
  if (!S.serviceOk || !paths.length) return null;
  let root: string | null = null;
  const rels: { path: string; rel: string }[] = [];
  for (const p of paths) {
    let d = dirOf(p), r: string | null = null, guard = 0;
    while (guard++ < 40) {
      const st = gitStateFor(d);
      if (st?.root) { r = st.root; break; }
      const up = dirOf(d);
      if (up === d) break;
      d = up;
    }
    if (!r) return null;
    if (root === null) root = r;
    else if (root !== r) return null;
    const rel = relToRoot(r, p);
    if (rel === null) return null;
    rels.push({ path: p, rel: rel === "" ? "." : rel });
  }
  // The loop sets root on the first path or returns early; this guard is
  // only for the type checker, which can't see that across iterations.
  if (root === null) return null;
  return { root, rels };
}
export function ensureGitDir(dir: string, force = false, tick?: string) {
  if (!S.serviceOk) return;
  const key = norm(dir);
  const cur = S.gitByDir.get(key);
  if (!force && cur && (cur.loading || Date.now() - cur.checkedAt < 30000)) return;
  if (gitLoading.has(key)) return;
  gitLoading.add(key);
  S.gitByDir.set(key, cur ?? { root: null, files: new Map(), dirs: new Set(), ignored: new Set(), loading: true, checkedAt: 0, available: true });
  void (async () => {
    try {
      const r = asRecord(await svc("GET", "/git-status", { dir }, undefined, undefined, false, 12000));
      if (!r?.repo) {
        S.gitByDir.set(key, { root: null, files: new Map(), dirs: new Set(), ignored: new Set(), loading: false, checkedAt: Date.now(), available: r?.available !== false });
      } else {
        const files = new Map<string, GitStatus>();
        const ignored = new Set<string>();
        const rawFiles = r.files;
        if (Array.isArray(rawFiles)) {
          for (const f of rawFiles) {
            const rec = asRecord(f);
            // trailing slash is defensive: older services returned "dir/" for ignored dirs
            const p = asString(rec?.path)?.replace(/\/+$/, "");
            const status = asString(rec?.status);
            if (p && (status === "added" || status === "modified" || status === "untracked" || status === "deleted" || status === "renamed" || status === "copied" || status === "ignored" || status === "excluded" || status === "excluded-global" || status === "conflict" || status === "typechanged")) {
              files.set(p, status);
              if (status === "ignored" || status === "excluded" || status === "excluded-global") ignored.add(p);
            }
          }
        }
        const dirs = new Set<string>();
        for (const [p, status] of files) {
          // ignored paths must not paint their parent folders as "contains changes"
          if (status === "ignored" || status === "excluded" || status === "excluded-global") continue;
          const parts = p.split("/");
          for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
        }
        S.gitByDir.set(key, { root: asString(r.root) ?? null, files, dirs, ignored, loading: false, checkedAt: Date.now(), available: true, tick: tick ?? S.gitByDir.get(key)?.tick });
      }
    } catch {
      const prev = S.gitByDir.get(key);
      if (prev) {
        prev.loading = false; prev.checkedAt = Date.now();
        if (tick !== undefined) prev.tick = tick;
      }
      else S.gitByDir.delete(key);
      return;
    } finally {
      gitLoading.delete(key);
    }
  })();
}
// Realtime signal: cheap /git-tick poll (a few .git stats). A changed tick
// forces a full /git-status; an unchanged tick stores itself so the next poll
// compares correctly. Never called from render — timer and focus paths only.
export function ensureGitTick(dir: string) {
  if (!S.serviceOk) return;
  const key = norm(dir);
  if (gitLoading.has(key) || gitTickLoading.has(key)) return;
  const cur = S.gitByDir.get(key);
  // No baseline yet: let the normal status fetch establish it.
  if (!cur?.root) { ensureGitDir(dir); return; }
  gitTickLoading.add(key);
  void (async () => {
    try {
      const r = asRecord(await svc("GET", "/git-tick", { dir }, undefined, undefined, false, 8000));
      if (!r?.repo) {
        // .git vanished (or was never there): clear painted badges once.
        S.gitByDir.set(key, { root: null, files: new Map(), dirs: new Set(), ignored: new Set(), loading: false, checkedAt: Date.now(), available: r?.available !== false });
        return;
      }
      const root = asString(r.root) ?? null;
      const tick = asString(r.tick);
      const latest = S.gitByDir.get(key);
      if (!latest?.root) return;
      if (root !== latest.root) { ensureGitDir(dir, true, tick); return; }
      if (tick === undefined) return; // tick unavailable: fall back to TTL polling
      if (tick !== latest.tick) {
        // Fresh baseline without a tick yet (first paint just ran): adopt the
        // tick instead of paying for an immediate duplicate full fetch.
        if (latest.tick === undefined && Date.now() - latest.checkedAt < 30000) { latest.tick = tick; return; }
        ensureGitDir(dir, true, tick);
      }
    } catch { /* transient: next poll retries */ }
    finally { gitTickLoading.delete(key); }
  })();
}
export function ensureBlame(path: string, mtime?: number) {
  if (!S.serviceOk || !S.gitBlameOn) return;
  const cur = S.blameByPath.get(path);
  // A settled outcome (lines or error) for this mtime needs no refetch.
  // Without the error half of this guard, every render re-fires a failing
  // fetch and synchronously flips loading back on, so the gutter sticks on
  // "Blame…" forever while hammering the service with a render→fetch loop.
  if (cur && (cur.loading || (cur.mtime === mtime && (!!cur.lines || !!cur.error)))) return;
  if (blameLoading.has(path)) return;
  blameLoading.add(path);
  S.blameByPath.set(path, cur ?? { lines: null, loading: true, error: "" });
  const st = S.blameByPath.get(path);
  if (!st) { blameLoading.delete(path); return; }
  st.loading = true; st.error = ""; st.noCommits = false;
  void (async () => {
    try {
      const r = asRecord(await svc("GET", "/git-blame", { path }, undefined, undefined, false, 15000));
      if (!r?.repo) {
        st.lines = null; st.noCommits = false; st.error = t("op.notGitRepo");
      } else if (r.noCommits) {
        st.lines = []; st.noCommits = true; st.error = "";
        st.truncated = false;
      } else {
        const rawLines = r.lines;
        const lines: BlameLine[] = [];
        if (Array.isArray(rawLines)) {
          for (const item of rawLines) {
            const rec = asRecord(item);
            const author = asString(rec?.author) ?? t("editor.unknown");
            const date = asNumber(rec?.date) ?? 0;
            const commit = asString(rec?.commit) ?? "";
            lines.push({ author, date, commit });
          }
        }
        st.lines = lines;
        st.noCommits = false;
        st.truncated = !!r.truncated;
      }
    } catch (e: unknown) {
      st.lines = null; st.noCommits = false; st.error = errMsg(e, 160);
    } finally {
      st.mtime = mtime; // pin the outcome (even an error) so renders stop refetching
      st.loading = false; blameLoading.delete(path);
    }
  })();
}
export function invalidateGitFor(path: string): void {
  try {
    S.gitByDir.delete(norm(dirOf(path)));
    S.gitByDir.delete(norm(path));
  } catch { /* path shaping never throws; guard anyway */ }
  S.blameByPath.delete(path);
}

// ---------- folder sizes (recursive size + immediate counts, service-only) ----------
// One batch per listed folder, cached 30s; renderers read S.dirSizes
// synchronously and never fetch from a render path (same loader-guard shape
// as ensureGitDir: the in-flight set lives outside the reactive store).
// Store one batch/singular answer under its cache key. A per-folder error
// (missing/denied) zeroes the entry so renderers fall back to no subtitle;
// a settled answer carries the recursive size plus immediate counts.
function settleDirSize(p: string, rec: unknown) {
  // Bound the cache: evict the oldest entry past 400 so long sessions with
  // many navigations can't grow it without limit (same LRU idea as folderCache).
  if (!S.dirSizes.has(p) && S.dirSizes.size >= 400) {
    const oldest = S.dirSizes.keys().next().value;
    if (oldest !== undefined) S.dirSizes.delete(oldest);
  }
  const r = asRecord(rec);
  const size = asNumber(r?.size), files = asNumber(r?.files), dirs = asNumber(r?.dirs);
  if (size === undefined || files === undefined || dirs === undefined) {
    S.dirSizes.set(p, { size: 0, files: 0, dirs: 0, truncated: false, loading: false, error: asString(r?.error) ?? "unreadable", checkedAt: Date.now() });
  } else {
    S.dirSizes.set(p, { size, files, dirs, truncated: r?.truncated === true, loading: false, error: asString(r?.error) ?? "", checkedAt: Date.now() });
  }
}
export function dirSizeFor(path: string): DirSizeState | undefined { return S.dirSizes.get(norm(path)); }
export function ensureDirSizes(dir: string, force = false, only?: string[]) {
  if (!S.serviceOk) return;
  const names = only ?? S.entries.filter(e => e.kind === "directory").map(e => e.name);
  if (!names.length) return;
  const now = Date.now();
  const batch = names.filter((n) => {
    const p = norm(join(dir, n));
    if (dirSizeLoading.has(p)) return false;
    const cur = S.dirSizes.get(p);
    if (!force && cur && (cur.loading || now - cur.checkedAt < 30000)) return false;
    return true;
  }).slice(0, 100);
  if (!batch.length) return;
  for (const n of batch) dirSizeLoading.add(norm(join(dir, n)));
  // Loading placeholders so renderers show "…" instead of stale numbers.
  for (const n of batch) {
    const p = norm(join(dir, n));
    const cur = S.dirSizes.get(p);
    S.dirSizes.set(p, { size: cur?.size ?? 0, files: cur?.files ?? 0, dirs: cur?.dirs ?? 0, truncated: cur?.truncated ?? false, loading: true, error: "", checkedAt: cur?.checkedAt ?? 0 });
  }
  void (async () => {
    try {
      const r = asRecord(await svc("POST", "/dir-sizes", undefined, { base: dir, names: batch }, undefined, false, 20000));
      const sizes = asRecord(r?.sizes);
      for (const n of batch) settleDirSize(norm(join(dir, n)), asRecord(sizes?.[n]));
      // Sizes arrived while sorting by size: re-sort once so folders land by
      // their real totals. Lazy import: nav already imports this module.
      if (S.sortKey === "size") {
        void import("./nav").then((m) => { m.applyView(); }).catch(() => undefined);
      }
    } catch {
      // Pin the failure like ensureBlame does: renders stop refetching and
      // the 30s TTL heals it on the next background pass.
      for (const n of batch) {
        const p = norm(join(dir, n));
        const prev = S.dirSizes.get(p);
        S.dirSizes.set(p, { size: prev?.size ?? 0, files: prev?.files ?? 0, dirs: prev?.dirs ?? 0, truncated: prev?.truncated ?? false, loading: false, error: "unreadable", checkedAt: Date.now() });
      }
    } finally {
      for (const n of batch) dirSizeLoading.delete(norm(join(dir, n)));
    }
  })();
}
// Singular fetch for one folder (props dialog). Same cache/TTL/guards as
// the batch loader; resolves when the entry settles so callers can repaint.
export function ensureDirSize(path: string, force = false): Promise<void> {
  if (!S.serviceOk) return Promise.resolve();
  const p = norm(path);
  const cur = S.dirSizes.get(p);
  if (!force && cur && (cur.loading || Date.now() - cur.checkedAt < 30000)) return Promise.resolve();
  if (dirSizeLoading.has(p)) return Promise.resolve();
  dirSizeLoading.add(p);
  S.dirSizes.set(p, { size: cur?.size ?? 0, files: cur?.files ?? 0, dirs: cur?.dirs ?? 0, truncated: cur?.truncated ?? false, loading: true, error: "", checkedAt: cur?.checkedAt ?? 0 });
  const done = (async () => {
    try {
      const r = asRecord(await svc("POST", "/dir-sizes", undefined, { paths: [path] }, undefined, false, 20000));
      settleDirSize(p, asRecord(asRecord(r?.sizes)?.[path]));
    } catch {
      // Pin the failure like the batch loader: renders stop refetching and
      // the 30s TTL heals it on the next background pass.
      const prev = S.dirSizes.get(p);
      S.dirSizes.set(p, { size: prev?.size ?? 0, files: prev?.files ?? 0, dirs: prev?.dirs ?? 0, truncated: prev?.truncated ?? false, loading: false, error: "unreadable", checkedAt: Date.now() });
    } finally {
      dirSizeLoading.delete(p);
    }
  })();
  return done;
}
export function invalidateDirSizesFor(path: string): void {
  try {
    const np = norm(path);
    S.dirSizes.delete(np);
    S.dirSizes.delete(norm(dirOf(np)));
    // Recursive sizes implicate the whole subtree, not just the path itself.
    for (const k of [...S.dirSizes.keys()]) {
      if (k === np || k.startsWith(`${np  }/`)) S.dirSizes.delete(k);
    }
  } catch { /* path shaping never throws; guard anyway */ }
}

// ---------- toast & clipboard ----------
// Fire-and-forget: no caller branches on delivery, so the promise settles here.
export function toast(kind: "info" | "success" | "error", message: string): void {
  void host.toast({ kind, message: message.slice(0, 300) }).catch(() => undefined);
}
// In-panel toasts: transient confirmations rendered inside the panel itself,
// so they show even when the host swallows host.toast. Tap dismisses; a timer
// auto-dismisses. Fire-and-forget like toast().
let panelToastSeq = 0;
const panelToastTimers = new Map<number, ReturnType<typeof setTimeout>>();
const PANEL_TOAST_MAX = 3, PANEL_TOAST_MS = 2600;
export function panelToast(tone: ToastTone, text: string): void {
  const id = ++panelToastSeq;
  S.toasts.push({ id, tone, text });
  while (S.toasts.length > PANEL_TOAST_MAX) {
    const dropped = S.toasts.shift();
    if (dropped !== undefined) {
      const tm = panelToastTimers.get(dropped.id);
      if (tm !== undefined) { clearTimeout(tm); panelToastTimers.delete(dropped.id); }
    }
  }
  panelToastTimers.set(id, setTimeout(() => { panelToastTimers.delete(id); dismissPanelToast(id); }, PANEL_TOAST_MS));
}
export function dismissPanelToast(id: number): void {
  const tm = panelToastTimers.get(id);
  if (tm !== undefined) { clearTimeout(tm); panelToastTimers.delete(id); }
  const i = S.toasts.findIndex(x => x.id === id);
  if (i >= 0) S.toasts.splice(i, 1);
}
export function copyText(text: string): void {
  try {
    void host.writeClipboard(text).catch(() => undefined);
    toast("success", t("dlg.copied"));
  } catch { fallbackCopy(text); }
}
function fallbackCopy(text: string): void {
  // navigator.clipboard is typed as always present but only exists in secure
  // contexts, hence the cast-and-check instead of an optional chain.
  const clip = navigator.clipboard as Clipboard | undefined;
  if (!clip) return;
  void clip.writeText(text).then(() => { toast("success", t("dlg.copied")); }).catch(() => undefined);
}
