// File operations behind the sheets/dialogs (ported from main.ts). Inputs come
// from the calling component (the sheet owns its fields) instead of #m-name.
import {
  host, svc, toast, uCopy, uDelete, uMkdir, uRead, uRename, uWrite, uStat, copyText,
  asBytes, asNumber, asRecord, asString, ensureGitDir, gitRepoOf,
} from "./api";
import { withBusy } from "./busy";
import { base, cwdAbs, dirOf, displayPath, extOf, join, norm } from "./paths";
import { store as S } from "./state";
import { chipId, errMsg, friendlyErr, langOf, withTimeout } from "./util";
import { askModal, closeModal, rekeyTabs } from "./tabs";
import { isDirPath, refresh } from "./nav";
import { canAttachSync, attachDisabledKey, ATTACH_MAX_CHARS } from "./canAttach";
import { t } from "./i18n";
import type { AttachIssueRequest } from "@openchamber/sdk";
import type { ModalState } from "./types";

// Operation failures that belong to an open sheet stay in that sheet:
// set S.modalError and keep the dialog open instead of toasting. Callers
// without a sheet (bars, context menu) still toast.
function failInSheet(e: unknown, max = 220): void {
  S.modalBusy = null;
  const msg = friendlyErr(e, max);
  if (S.modal) S.modalError = msg;
  else toast("error", msg);
}

// Folder sizes are recursive: a mutation can change every ancestor's total.
// Clear the ancestor chain of each touched path (plus the paths themselves)
// so the next applyListing refetches; unaffected folders keep cached numbers.
export function sizesChanged(paths: string[]) {
  const cwd = norm(cwdAbs());
  for (const p of paths) {
    let d = norm(p);
    S.dirSizes.delete(d);
    for (let i = 0; i < 20; i++) {
      d = norm(dirOf(d));
      S.dirSizes.delete(d);
      if (d === cwd || d === norm(dirOf(d))) break;
    }
  }
}

export async function doCreate(kind: "file" | "folder", name: string) {
  name = (name || "").trim();
  if (!name || S.modalBusy) return;
  const target = join(cwdAbs(), name);
  S.modalError = null;
  S.modalBusy = t("dlg.create");
  try {
    if (kind === "folder") await withBusy("create", () => uMkdir(target));
    else await withBusy("create", () => uWrite(target, ""));
    S.modalBusy = null; closeModal(); toast("success", t("op.created", { name }));
    sizesChanged([target]); await refresh(); ensureGitDir(cwdAbs(), true);
    if (kind === "file") await openCreated(target);
  } catch (e: unknown) { failInSheet(e, 220); }
}
async function openCreated(target: string): Promise<void> {
  const { openFile } = await import("./tabs");
  await openFile(target);
}
export async function doRename(oldPath: string, name: string) {
  name = (name || "").trim();
  if (!name || S.modalBusy) return;
  const target = join(dirOf(oldPath), name);
  S.modalError = null;
  S.modalBusy = t("dlg.rename");
  try {
    await withBusy("rename", () => uRename(oldPath, target));
    rekeyTabs(oldPath, target);
    S.modalBusy = null; closeModal(); sizesChanged([oldPath, target]); await refresh(); ensureGitDir(cwdAbs(), true); toast("success", t("op.renamed"));
  }
  catch (e: unknown) { failInSheet(e, 220); }
}
export async function doDelete(paths: string[]) {
  if (S.modalBusy) return;
  S.modalError = null;
  S.modalBusy = t("dlg.delete");
  try {
    await withBusy("delete", (async () => { for (const p of paths) await uDelete(p, true); })());
    S.selection.clear(); S.modalBusy = null; closeModal(); toast("success", t("op.deletedItems", { n: paths.length }));
    sizesChanged(paths);
    const { closeTab } = await import("./tabs");
    for (const p of paths) for (const q of [...S.tabs.keys()]) if (q === p || q.startsWith(`${p  }/`)) closeTab(q, true);
    await refresh(); ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) { failInSheet(e, 220); }
}
export async function doPaste(destDir: string) {
  if (!S.clip || S.modalBusy) return;
  S.modalError = null;
  S.modalBusy = t("bar.paste");
  try {
    const clip = S.clip;
    await withBusy("paste", (async () => {
      for (const src of clip.paths) {
        const dest = join(destDir, base(src));
        if (src === dest) continue;
        if (clip.mode === "copy") await uCopy(src, dest);
        else { await uRename(src, dest); rekeyTabs(src, dest); }
      }
    })());
    if (S.clip === clip) S.clip = null;
    S.modalBusy = null; closeModal(); toast("success", t("op.pasted")); sizesChanged([...clip.paths, ...clip.paths.map((src) => join(destDir, base(src)))]); await refresh(); ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) { failInSheet(e, 220); }
}
export async function doMkdirMove(sources: string[], destDir: string, mode: "copy" | "move") {
  if (S.modalBusy) return;
  S.modalError = null;
  S.modalBusy = mode === "copy" ? t("dlg.copy") : t("dlg.move");
  try {
    await withBusy("move", (async () => {
      for (const src of sources) {
        const dest = join(destDir, base(src));
        if (src === dest) continue;
        if (mode === "copy") await uCopy(src, dest);
        else { await uRename(src, dest); rekeyTabs(src, dest); }
      }
    })());
    S.selection.clear(); S.modalBusy = null; closeModal(); toast("success", mode === "copy" ? t("op.copied") : t("op.moved")); sizesChanged([...sources, ...sources.map((src) => join(destDir, base(src)))]); await refresh(); ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) { failInSheet(e, 220); }
}
// The guest iframe runs sandboxed without allow-downloads, so a programmatic
// anchor download can be silently blocked by the browser. We still attempt it
// (works where the host allows it); failures surface an error toast
// (`op.downloadBlocked`).
function fireDownload(bytes: Uint8Array<ArrayBuffer>, filename: string, mime: string): boolean {
  try {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.download = filename;
    a.href = url; a.rel = "noopener";
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 8000);
    return true;
  } catch { return false; }
}

// Host `/api/fs/raw` streams any server file as an attachment from the host's
// own origin, so the save is not subject to the guest frame's sandbox. The
// panel frame URL carries that origin, plus any deploy prefix before
// /api/guest-files/ (or /api/guests/).
function hostApiBase(): string | null {
  try {
    const loc = new URL(location.href);
    if (loc.protocol !== "http:" && loc.protocol !== "https:") return null;
    let base = "";
    for (const marker of ["/api/guest-files/", "/api/guests/"]) {
      const i = loc.pathname.indexOf(marker);
      if (i >= 0) { base = loc.pathname.slice(0, i); break; }
    }
    return `${loc.origin}${base}`;
  } catch { return null; }
}
function hostRawUrl(absPath: string, token?: string | null): string | null {
  const base = hostApiBase();
  if (!base) return null;
  try {
    const u = new URL(`${base}/api/fs/raw`);
    u.searchParams.set("path", absPath);
    u.searchParams.set("download", "true");
    // Host workspace checks would reject ~ and Go-to paths this manager already
    // shows; the extension's own grants/service cover that same access.
    u.searchParams.set("allowOutsideWorkspace", "true");
    // A tab opened outside the PWA's cookie partition (Android Chrome) has no
    // UI session cookie; a fresh 60s host URL token authenticates it instead.
    // Minting fails soft: without a token the cookie path still applies.
    if (token) u.searchParams.set("oc_url_token", token);
    return u.toString();
  } catch { return null; }
}
let dlToken: { token: string; expiresAt: number; origin: string } | null = null;
async function mintDownloadToken(): Promise<string | null> {
  if (!S.serviceOk) return null;
  const origin = hostApiBase();
  if (!origin) return null;
  const now = Date.now();
  const cached = dlToken;
  if (cached?.origin === origin && cached.expiresAt - now > 20000) return cached.token;
  try {
    const r = asRecord(await svc("POST", "/download-token", undefined, { origin }, undefined, false, 30000));
    const token = asString(r?.token);
    const expiresAt = asNumber(r?.expiresAt);
    if (token?.startsWith("oc_url_") && expiresAt !== undefined && expiresAt > now) {
      dlToken = { token, expiresAt, origin };
      return token;
    }
  } catch { /* older service or unreachable UI server: cookie URL fallback */ }
  return null;
}
let homeAbs: string | null = null;
async function downloadAbsPath(path: string): Promise<string | null> {
  if (path === "~" || path.startsWith("~/")) {
    if (!homeAbs && S.serviceOk) {
      try {
        const r = asRecord(await svc("GET", "/home", undefined, undefined, undefined, false, 30000));
        const h = asString(r?.path);
        if (h?.startsWith("/")) homeAbs = h.replace(/\/+$/, "");
      } catch { /* older service: fall back to the host/read bridge */ }
    }
    if (!homeAbs) return null;
    return norm(path === "~" ? homeAbs : `${homeAbs}${path.slice(1)}`);
  }
  return path.startsWith("/") ? norm(path) : null;
}
async function openHostDownload(abs: string): Promise<boolean> {
  if (!S.serviceOk) {
    // Without the approved service grant, stay within the project the host
    // already lets this frame read; home/Go-to expansion needs the service.
    const project = S.projectDir ? norm(S.projectDir) : "";
    if (!project || (abs !== project && !abs.startsWith(`${project}/`))) return false;
  }
  const token = await mintDownloadToken();
  const url = hostRawUrl(abs, token);
  if (!url) return false;
  try { await withTimeout(host.openUrl(url), 15000, "open download"); return true; }
  catch { return false; }
}
// Folder/multi downloads need a server file the host raw route can stream; the
// service builds the zip into its own short-lived temp folder.
async function hostZipUrl(paths: string[], name: string): Promise<string | null> {
  if (!S.serviceOk || !hostApiBase()) return null;
  try {
    const r = asRecord(await svc("POST", "/zip-file", undefined, { paths, name }, undefined, false, 300000));
    const tmp = asString(r?.path);
    if (!tmp?.startsWith("/")) return null;
    return hostRawUrl(norm(tmp), await mintDownloadToken());
  } catch { return null; }
}
async function hostDownloadZip(paths: string[], name: string): Promise<boolean> {
  const url = await hostZipUrl(paths, name);
  if (!url) return false;
  try { await withTimeout(host.openUrl(url), 15000, "open download"); return true; }
  catch { return false; }
}
export async function doDownload(paths: string[]) {
  if (!paths.length) return;
  const [single] = paths;
  if (single === undefined) return;
  try {
    if (paths.length === 1 && isDirPath(single)) {
      if (!S.serviceOk) { toast("error", t("op.zipFolderUnavailable")); return; }
      const name = `${base(single)  }.zip`;
      if (await withBusy("download", () => hostDownloadZip(paths, name))) { toast("success", t("op.downloadStarted")); return; }
      await withBusy("download", async () => {
        const bytes = asBytes(await svc("POST", "/zip-download", undefined, { paths }, undefined, true, 300000));
        if (!bytes) throw new Error(t("op.noBytes"));
        fireDownload(bytes, name, "application/zip");
        toast("success", t("op.downloadStarted"));
      });
      return;
    }
    if (paths.length === 1) {
      const viaHost = await withBusy("download", async () => {
        const abs = await downloadAbsPath(single);
        if (!abs) return false;
        return openHostDownload(abs);
      });
      if (viaHost) { toast("success", t("op.downloadStarted")); return; }
      if (S.serviceOk) {
        await withBusy("download", async () => {
          const bytes = asBytes(await svc("GET", "/download", { path: single }, undefined, undefined, true, 120000));
          if (!bytes) throw new Error(t("op.noBytes"));
          const mime = extOf(single) === "pdf" ? "application/pdf" : "application/octet-stream";
          fireDownload(bytes, base(single), mime);
          toast("success", t("op.downloadStarted"));
        });
        return;
      }
      await withBusy("download", async () => {
        const c = await uRead(single);
        fireDownload(new TextEncoder().encode(c), base(single), "text/plain");
        toast("success", t("op.downloadStarted"));
      });
      return;
    }
    if (S.serviceOk) {
      const dirName = base(cwdAbs());
      const name = `${dirName === "~" ? "home" : dirName === "/" || dirName === "." || !dirName ? "files" : dirName  }.zip`;
      if (await withBusy("download", () => hostDownloadZip(paths, name))) { toast("success", t("op.downloadStarted")); return; }
      await withBusy("download", async () => {
        const bytes = asBytes(await svc("POST", "/zip-download", undefined, { paths }, undefined, true, 300000));
        if (!bytes) throw new Error(t("op.noBytes"));
        fireDownload(bytes, name, "application/zip");
        toast("success", t("op.downloadStarted"));
      });
      return;
    }
    toast("error", t("op.multiDownloadUnavailable"));
  } catch (e: unknown) {
    // native attempt failed outright (e.g. blocked) — toast only, no sheet
    toast("error", t("op.downloadBlocked", { msg: errMsg(e, 140) }));
  }
}
// Copying the raw download URL puts a 60s host token in the clipboard: the
// link works in any browser context (no cookie needed, e.g. pasted into the
// phone browser) but expires about a minute after copying — copy again for a
// fresh one. Folder/multi selections build their temp zip first, like a
// normal download; without the service they cannot be linked at all.
export async function copyDownloadLink(paths: string[]) {
  if (!paths.length) return;
  const [single] = paths;
  if (single === undefined) return;
  try {
    let url: string | null = null;
    if (paths.length === 1 && isDirPath(single)) {
      if (!S.serviceOk) { toast("error", t("op.zipFolderUnavailable")); return; }
      url = await withBusy("download", () => hostZipUrl(paths, `${base(single)  }.zip`));
    } else if (paths.length === 1) {
      url = await withBusy("download", async () => {
        const abs = await downloadAbsPath(single);
        if (!abs) return null;
        if (!S.serviceOk) {
          const project = S.projectDir ? norm(S.projectDir) : "";
          if (!project || (abs !== project && !abs.startsWith(`${project}/`))) return null;
        }
        return hostRawUrl(abs, await mintDownloadToken());
      });
    } else {
      if (!S.serviceOk) { toast("error", t("op.multiDownloadUnavailable")); return; }
      const dirName = base(cwdAbs());
      const name = `${dirName === "~" ? "home" : dirName === "/" || dirName === "." || !dirName ? "files" : dirName  }.zip`;
      url = await withBusy("download", () => hostZipUrl(paths, name));
    }
    if (url) copyText(url);
    else toast("error", t("op.downloadBlocked", { msg: t("op.noBytes") }));
  } catch (e: unknown) {
    toast("error", t("op.downloadBlocked", { msg: errMsg(e, 140) }));
  }
}
export async function doUpload(files: FileList | File[]) {
  const arr = Array.from(files);
  if (!arr.length) return;
  toast("info", t("op.uploading", { n: arr.length }));
  try {
    let n = 0;
    await withBusy("upload", (async () => {
      for (const f of arr) {
        const dest = join(cwdAbs(), f.name);
        const buf = new Uint8Array(await f.arrayBuffer());
        const isText = f.type.startsWith("text/") || /\.(txt|md|json|ts|js|html|css|yml|yaml|toml|ini|sh|py|sql)$/i.test(f.name);
        if (S.serviceOk && S.serviceBytes) await svc("PUT", "/upload", { path: dest }, undefined, buf, false, 300000);
        else if (isText && buf.length < 1_800_000) await uWrite(dest, new TextDecoder().decode(buf));
        else throw new Error(S.serviceOk ? t("op.binaryNeedsService") : t("op.binaryUnavailable"));
        n++;
      }
    })());
    toast("success", t("op.uploaded", { n })); sizesChanged(arr.map((f) => join(cwdAbs(), f.name))); await refresh(true); ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) { toast("error", t("op.uploadFailed", { msg: errMsg(e, 200) })); }
}
export async function doZip(paths: string[], outName: string) {
  if (S.modalBusy) return;
  outName = (outName || "").trim() || (`${base(cwdAbs())  }.zip`);
  S.modalError = null;
  S.modalBusy = t("dlg.zip");
  try {
    await withBusy("zip", () => svc("POST", "/zip", undefined, { paths, out: join(cwdAbs(), outName) }, undefined, false, 300000));
    S.modalBusy = null; closeModal(); toast("success", t("op.zippedTo", { name: outName })); await refresh(); ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) {
    S.modalBusy = null;
    const msg = t("op.zipFailed", { msg: friendlyErr(e, 180) });
    if (S.modal) S.modalError = msg;
    else toast("error", msg);
  }
}
export async function doExtract(arcPath: string, destInput?: string) {
  if (!S.serviceOk) { toast("error", t("op.extractUnavailable")); return; }
  let dest = (destInput || "").trim()
    || join(dirOf(arcPath), base(arcPath).replace(/\.(zip|tar(\.(gz|bz2|xz|zst))?|tgz|tbz2|txz|7z|rar|gz|bz2|xz)$/i, ""));
  // "Extract here" derives the folder from the archive name, which can collide
  // with an existing file (beta.txt.zip next to beta.txt). Pick a free name
  // instead of failing with a raw EEXIST from the server.
  if (!(destInput || "").trim()) {
    try {
      const st = await uStat(dest);
      if (st.kind !== "directory" && st.kind !== "missing") {
        const stem = base(dest);
        for (let n = 2; n < 100; n++) {
          const cand = join(dirOf(arcPath), `${stem  } (${  n  })`);
          const s2 = await uStat(cand);
          if (s2.kind === "directory" || s2.kind === "missing") { dest = cand; break; }
        }
      }
    } catch { /* stat is best-effort */ }
  }
  S.modalBusy = t("viewer.listingArchive");
  try {
    const r = asRecord(await withBusy("extract", () => svc("POST", "/extract", undefined, { archive: arcPath, dest }, undefined, false, 300000)));
    closeModal(); S.modalBusy = null; toast("success", t("op.extractedTo", { name: base(asString(r?.dest) ?? dest) }));
    sizesChanged([arcPath, dest]); await refresh(true); ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) { S.modalBusy = null; toast("error", t("op.extractFailed", { msg: friendlyErr(e, 200) })); }
}
export async function doGitAdd(paths: string[]) {
  if (!paths.length || !S.serviceOk) return;
  try {
    const r = asRecord(await withBusy("gitAdd", () => svc("POST", "/git-add", undefined, { paths }, undefined, false, 60000)));
    toast("success", t("op.gitAdded", { n: asNumber(r?.count) ?? paths.length }));
    ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) { toast("error", friendlyErr(e, 200)); }
}
export async function doGitUntrack(paths: string[]) {
  if (!paths.length || !S.serviceOk) return;
  try {
    const r = asRecord(await withBusy("gitUntrack", () => svc("POST", "/git-untrack", undefined, { paths }, undefined, false, 60000)));
    toast("success", t("op.gitUntracked", { n: asNumber(r?.count) ?? paths.length }));
    ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) { toast("error", friendlyErr(e, 200)); }
}
export async function doGitUnignore(paths: string[]) {
  if (!paths.length || !S.serviceOk) return;
  try {
    const r = asRecord(await withBusy("gitUnignore", () => svc("POST", "/git-unignore", undefined, { paths }, undefined, false, 60000)));
    const n = asNumber(r?.count) ?? 0;
    const rawErrs: unknown[] = Array.isArray(r?.errors) ? r.errors : [];
    const errs = rawErrs.map((e) => asString(e)).filter((s): s is string => !!s);
    if (n > 0) toast("success", t("op.gitUnignored", { n }));
    else if (!errs.length) toast("info", t("op.gitNothingToUnignore"));
    const first = errs[0];
    if (first) toast("error", first);
    await refresh(true); ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) { toast("error", friendlyErr(e, 200)); }
}
export async function doGitRollback(paths: string[]) {
  if (!paths.length || !S.serviceOk) return;
  try {
    const r = asRecord(await withBusy("gitRollback", () => svc("POST", "/git-rollback", undefined, { paths }, undefined, false, 60000)));
    const n = (asNumber(r?.restored) ?? 0) + (asNumber(r?.unstaged) ?? 0);
    toast("success", t("op.gitRolledBack", { n }));
    await refresh(true); ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) { toast("error", friendlyErr(e, 200)); }
}
export async function doGitIgnore(paths: string[]) {
  if (!paths.length || !S.serviceOk) return;
  const repo = gitRepoOf(paths);
  if (!repo) { toast("error", t("op.notGitRepo")); return; }
  try {
    await withBusy("gitIgnore", async () => {
      const gi = join(repo.root, ".gitignore");
      const cur = await uRead(gi).catch(() => "");
      const have = new Set(cur.split("\n").map(l => l.trim()));
      const adds: string[] = [];
      for (const { path: p, rel } of repo.rels) {
        if (rel === "." || rel === "") continue;
        const pat = isDirPath(p) ? (rel.endsWith("/") ? rel : `${rel}/`) : rel;
        if (!have.has(pat)) { have.add(pat); adds.push(pat); }
      }
      if (!adds.length) { toast("info", t("op.gitAlreadyIgnored")); return; }
      const prefix = cur === "" ? "" : cur.endsWith("\n") ? cur : `${cur}\n`;
      await uWrite(gi, `${prefix}${adds.join("\n")}\n`);
      toast("success", t("op.gitIgnored", { n: adds.length }));
    });
    await refresh(true); ensureGitDir(cwdAbs(), true);
  } catch (e: unknown) { toast("error", friendlyErr(e, 200)); }
}
export async function copyFileText(path: string) {
  closeModal();
  toast("info", t("op.reading", { name: base(path) }));
  try {
    const c = await withBusy("copy", uRead(path));
    if (!c || c.includes("\0")) { toast("error", t("op.notText")); return; }
    if (c.length > 32000) { toast("error", t("op.tooLongClipboard", { n: c.length })); await openFileFrom(path); return; }
    copyText(c);
  } catch (e: unknown) { toast("error", t("op.copyFailed", { msg: errMsg(e, 160) })); }
}
async function openFileFrom(path: string): Promise<void> {
  const { openFile } = await import("./tabs");
  await openFile(path);
}

// ---------- OpenChamber integrations ----------
// Real attach: a composer chip per file. host.attach only carries issue/PR-shaped
// guest items, so the file rides as: stable id (re-attach replaces the chip),
// title, text = file content as model context (≤16k), data = {path} which comes
// back as ready.item.data when the chip is clicked (we reopen the file).
// url must be http(s): the host parses it with URL and drops schema-invalid
// messages without a reply, which surfaces as HOST_TIMEOUT ("Host did not
// answer in time."). Never send "" — sandboxed frames have opaque origin
// ("null"), so location.origin is only usable when it starts with http.
function fileChipUrl(path: string): string {
  const frag = `/#file=${  encodeURIComponent(path)}`;
  try {
    const o = location.origin;
    if (o.startsWith("http")) return o + frag;
  } catch { /* opaque origin: fall through to the placeholder */ }
  return `https://file-manager-pro.local${  frag}`;
}
export function fileChip(path: string, content: string): AttachIssueRequest {
  const body = (`File \`${  path  }\`:\n\n\`\`\`${  langOf(base(path))  }\n${  content.slice(0, 15000)  }\n\`\`\``).slice(0, 16000);
  return {
    providerId: "file-manager-pro", id: chipId(path),
    title: (`${base(path)  } — ${  displayPath(path)}`).slice(0, 200),
    url: fileChipUrl(path),
    text: body, data: { path, kind: "file" },
  };
}
async function attachChip(chip: AttachIssueRequest, say: (m: string) => void): Promise<void> {
  const data = asRecord(chip.data);
  const name = base(asString(data?.path) ?? chip.id);
  say(`sending chip for ${  name  }…`);
  try {
    await withTimeout(host.attach(chip), 20000, `${t("bar.attach")  } ${  name}`);
    say(`host answered for ${  name}`);
  } catch (e: unknown) {
    const msg = errMsg(e);
    say(`host call failed for ${  name  }: ${  msg.slice(0, 200)}`);
    if (/http/i.test(msg)) {
      say(`retrying ${  name  } with app-origin URL…`);
      await withTimeout(
        host.attach({ ...chip, url: fileChipUrl(asString(data?.path) ?? chip.id) }),
        20000, `${t("bar.attach")  } ${  name}`);
      say(`host answered for ${  name  } (origin-URL fallback)`);
    } else throw e;
  }
}
export async function attachFile(path: string) { return attachFiles([path]); }
export async function attachFiles(paths: string[]) {
  const checks = paths.map((p) => ({ p, check: canAttachSync(p, { isDir: isDirPath(p) }) }));
  const blocked = checks.filter((c) => !c.check.ok);
  const files = checks.filter((c) => c.check.ok).map((c) => c.p);
  if (blocked.length) {
    const first = blocked[0]?.check.reason ?? "dir";
    toast("info", t(attachDisabledKey(first)));
  }
  if (!files.length) {
    if (paths.length && blocked.length) {
      const log: string[] = [`${new Date().toLocaleTimeString()}  start: ${paths.length} file(s), mode ${S.serviceOk ? "full" : "limited"}`];
      for (const b of blocked) log.push(`skip ${b.p}: ${b.check.reason}`);
      log.push(`done: 0/${paths.length} chips accepted by host`);
      askModal({ kind: "attachlog", log, paths: checks.map((c) => c.p).slice(0, 10) });
    }
    return;
  }
  const list = files.slice(0, 10);
  const log: string[] = [];
  const say = (m: string) => { log.push(`${new Date().toLocaleTimeString()  }  ${  m}`); };
  say(`start: ${  list.length  } file(s), mode ${  S.serviceOk ? "full" : "limited"}`);
  let ok = 0;
  for (const p of list) {
    try {
      say(`reading ${  p  }…`);
      const c = await withBusy("attach", uRead(p));
      say(`read ${  p  }: ${  c ? `${c.length  } chars` : "empty"}`);
      if (!c) { say(`skip ${  p  }: empty`); toast("error", t("op.attachDisabledEmpty")); continue; }
      if (c.includes("\0")) { say(`skip ${  p  }: binary-kind`); toast("error", t("op.attachDisabledBinary")); continue; }
      if (c.length > ATTACH_MAX_CHARS) { say(`skip ${  p  }: too-large (${c.length} chars)`); toast("error", t("op.attachDisabledLarge")); continue; }
      await attachChip(fileChip(p, c), say);
      ok++;
    } catch (e: unknown) { say(`FAILED ${  p  }: ${  errMsg(e, 200)}`); }
  }
  say(`done: ${  ok  }/${  list.length  } chips accepted by host`);
  if (ok === list.length && list.length > 0) {
    toast("success", t("op.attachedToChat", { n: ok }));
  } else {
    askModal({ kind: "attachlog", log, paths: list });
  }
}
export async function askAgent(path: string, q?: string) {
  const question = (q || "").trim() || (t("op.reviewPrompt", { path }));
  try {
    closeModal();
    await host.prompt({ text: `${question  }\n\nFile: ${  path}`, send: true });
  } catch (e: unknown) { toast("error", t("op.promptFailed", { msg: errMsg(e, 160) })); }
}
// Each summarize opens its own dialog first and fills it in; closing the
// dialog (or starting another summarize) drops the late result, which is the
// cooperative cancel — host.generate has no abort signal.
let summarySeq = 0;
export async function summarizeFile(path: string) {
  const my = ++summarySeq;
  const m: ModalState = {
    kind: "summary", path,
    title: t("dlg.summaryTitle", { name: base(path) }),
    body: null, error: null,
  };
  askModal(m);
  try {
    const c = (await uRead(path)).slice(0, 60000);
    if (my !== summarySeq || S.modal !== m) return;
    const { text } = await host.generate({ prompt: `Summarize this file (${path}) in 5 bullets. Key exports, side effects, risks:\n\n${c}`, system: "You summarize source files briefly.", maxOutputTokens: 600 });
    if (my !== summarySeq || S.modal !== m) return;
    if (m.kind === "summary") m.body = text;
  } catch (e: unknown) {
    if (my !== summarySeq || S.modal !== m) return;
    if (m.kind === "summary") m.error = t("op.summarizeFailed", { msg: errMsg(e, 180) });
  }
}

let uploadInput: HTMLInputElement | null = null;
export function pickFiles() {
  if (!uploadInput) {
    const input = document.createElement("input"); input.type = "file"; input.multiple = true; input.style.display = "none";
    input.onchange = () => { if (input.files?.length) void doUpload(input.files); input.value = ""; };
    document.body.appendChild(input);
    uploadInput = input;
  }
  uploadInput.click();
}
