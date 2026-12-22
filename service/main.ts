import * as http from "node:http";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";

const PORT = Number(process.env.OPENCHAMBER_SERVICE_PORT || 0);
const TOKEN = process.env.OPENCHAMBER_SERVICE_TOKEN || "";
const DATA_DIR = process.env.OPENCHAMBER_SERVICE_DATA_DIR || os.tmpdir();
const DL_TTL_MS = 10 * 60 * 1000;

function safeZipName(raw: string): string {
  let cleaned = "";
  for (const ch of raw.trim()) {
    const code = ch.codePointAt(0) ?? 0;
    cleaned += code < 0x20 || code === 0x7f || /[<>:"/\\|?*]/.test(ch) ? "_" : ch;
  }
  cleaned = cleaned.slice(0, 160);
  if (!cleaned || cleaned === "." || cleaned === "..") cleaned = "download";
  return cleaned.toLowerCase().endsWith(".zip") ? cleaned : `${cleaned}.zip`;
}
async function sweepOldDownloads(): Promise<void> {
  try {
    const names = await fsp.readdir(DATA_DIR);
    const cutoff = Date.now() - DL_TTL_MS;
    await Promise.all(names.filter(n => n.startsWith("dl-")).map(async (n) => {
      const p = path.join(DATA_DIR, n);
      try {
        const st = await fsp.stat(p);
        if (st.mtimeMs < cutoff) await fsp.rm(p, { recursive: true, force: true });
      } catch { /* already gone or another request cleaned it */ }
    }));
  } catch { /* no data dir yet */ }
}

// ---------- host download tokens ----------
// A download opened via host.openUrl lands in a fresh tab/context that may not
// carry the UI session cookie (e.g. Android Chrome opens it outside the PWA
// storage partition), and the host answers 401 — clearing the cookie too, so
// the PWA then asks for a fresh login. The host's own UI solves this with
// short-lived URL tokens (POST /auth/url-token, 60s TTL, accepted on
// GET /api/fs/raw). The panel cannot call that endpoint (guest frames have no
// fetch), so the service mints one: it signs a UI-session JWT with the host's
// local signing secret (OPENCODE_JWT_SECRET env, else the jwt-secret file in
// the host data dir — the same secret the host itself uses) and exchanges it
// for a token on the UI server. Any failure just falls back to the plain
// cookie-authenticated URL.
async function hostSigningSecret(): Promise<Buffer | null> {
  const envSecret = process.env.OPENCODE_JWT_SECRET;
  if (envSecret) return Buffer.from(envSecret, "utf-8");
  const dirs = [process.env.OPENCHAMBER_DATA_DIR, path.join(os.homedir(), ".config", "openchamber")]
    .filter((d): d is string => !!d);
  for (const dir of dirs) {
    try {
      const raw = (await fsp.readFile(path.join(dir, "jwt-secret"), "utf-8")).trim();
      if (raw) return Buffer.from(raw, "utf-8");
    } catch { /* try the next candidate */ }
  }
  return null;
}
function uiSessionJwt(secret: Buffer): string {
  const now = Math.floor(Date.now() / 1000);
  const head = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" }), "utf-8").toString("base64url");
  const body = Buffer.from(JSON.stringify({ type: "ui-session", iat: now, exp: now + 300 }), "utf-8").toString("base64url");
  const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
interface MintCandidate { base: string; cookieNames: string[] }
// Where to reach the UI server's /auth/url-token from this loopback service:
// the panel's own origin first (works behind a public reverse proxy), then
// loopback on the panel's explicit port, then the conventional local port.
// Cookie names mirror the host's per-port session cookie naming.
function mintCandidates(originRaw: string): MintCandidate[] {
  const out: MintCandidate[] = [];
  let origin: string | null = null;
  let explicitPort: string | null = null;
  try {
    const u = new URL(originRaw);
    if (u.protocol === "http:" || u.protocol === "https:") { origin = u.origin; explicitPort = u.port || null; }
  } catch { /* not a URL: loopback candidates below still apply */ }
  const loopback = (port: number): MintCandidate => ({ base: `http://127.0.0.1:${port}`, cookieNames: [`oc_ui_session_${port}`] });
  if (explicitPort) out.push(loopback(Number(explicitPort)));
  if (origin) {
    out.push({ base: origin, cookieNames: explicitPort ? [`oc_ui_session_${explicitPort}`, "oc_ui_session"] : ["oc_ui_session"] });
  }
  out.push(loopback(4009));
  return out.filter((c, i) => out.findIndex((x) => x.base === c.base) === i);
}
async function tryMint(base: string, cookieName: string, jwt: string): Promise<{ token: string; expiresAt: number } | null> {
  try {
    const res = await fetch(`${base.replace(/\/+$/, "")}/auth/url-token`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${cookieName}=${jwt}` },
      body: "{}",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const data: unknown = await res.json().catch(() => null);
    const rec = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;
    const token = rec?.token;
    const expiresAt = rec?.expiresAt;
    if (typeof token === "string" && token.startsWith("oc_url_") && typeof expiresAt === "number" && Number.isFinite(expiresAt)) {
      return { token, expiresAt };
    }
    return null;
  } catch { return null; }
}

function expand(p: string): string {
  if (!p) return p;
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}
// Request bodies arrive as untyped JSON; every endpoint reads them through
// bodyStr/bodyPaths (unknown in, validated string out) instead of casts.
function bodyStr(v: unknown): string { return typeof v === "string" ? v : ""; }
function bodyPaths(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((item): item is string => typeof item === "string" && item !== "").map(expand);
}
function errText(e: unknown, max = 300): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, max);
}
function send(res: http.ServerResponse, code: number, obj: unknown) {
  const body = typeof obj === "string" ? obj : JSON.stringify(obj);
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(body) });
  res.end(body);
}
function sendBytes(res: http.ServerResponse, buf: Buffer, type = "application/octet-stream", extra: Record<string, string> = {}) {
  res.writeHead(200, { "content-type": type, "content-length": buf.length, ...extra });
  res.end(buf);
}
function auth(req: http.IncomingMessage): boolean {
  if (!TOKEN) return true;
  const h = req.headers.authorization || "";
  return h === `Bearer ${TOKEN}`;
}
async function bodyJSON(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const buf = Buffer.concat(chunks);
  if (!buf.length) return {};
  try {
    const v: unknown = JSON.parse(buf.toString("utf-8"));
    return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  } catch { return {}; }
}
async function bodyRaw(req: http.IncomingMessage, max = 64 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of req) {
    chunks.push(c as Buffer); n += (c as Buffer).length;
    if (n > max) throw new Error("too large");
  }
  return Buffer.concat(chunks);
}
async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (url.pathname === "/health") {
    if (!auth(req)) { send(res, 401, { ok: false }); return; }
    send(res, 200, { ok: true, version: "1.2.0" }); return;
  }
  if (!auth(req)) { send(res, 401, { ok: false, error: "unauthorized" }); return; }
  const q = (k: string) => url.searchParams.get(k) || "";

  try {
    // ---------- home ----------
    if (req.method === "GET" && url.pathname === "/home") {
      send(res, 200, { ok: true, path: os.homedir() }); return;
    }
    // ---------- download-token: a 60s host URL token for /api/fs/raw ----------
    if (req.method === "POST" && url.pathname === "/download-token") {
      const b = await bodyJSON(req);
      const secret = await hostSigningSecret();
      if (!secret) { send(res, 502, { ok: false, error: "no local signing secret" }); return; }
      const jwt = uiSessionJwt(secret);
      for (const cand of mintCandidates(bodyStr(b.origin))) {
        for (const cookieName of cand.cookieNames) {
          const minted = await tryMint(cand.base, cookieName, jwt);
          if (minted) { send(res, 200, { ok: true, ...minted }); return; }
        }
      }
      send(res, 502, { ok: false, error: "could not mint a download token" }); return;
    }
    // ---------- list ----------
    // stat=0 skips per-file stat for an instant name+kind paint; the panel
    // then re-lists with stats in the background to fill sizes/mtimes.
    // Symlink entries (Dirent.isSymbolicLink) are the exception in both
    // modes: a follow-stat resolves their target kind, since the Dirent
    // alone reports neither file nor directory. Broken/loop links keep
    // kind "other" and carry link:true so the panel can badge them.
    if (req.method === "GET" && url.pathname === "/list") {
      const dir = expand(q("dir") || "~");
      const fast = q("stat") === "0";
      const ds = await fsp.readdir(dir, { withFileTypes: true });
      const kinds = ds.slice(0, 5000).map((d) => ({
        name: d.name, kind: d.isDirectory() ? "directory" : d.isFile() ? "file" : "other",
        link: d.isSymbolicLink() ? true : undefined,
      }));
      const targetKind = (s: { isDirectory(): boolean; isFile(): boolean }) =>
        s.isDirectory() ? "directory" : s.isFile() ? "file" : "other";
      if (fast) {
        await Promise.all(kinds.filter((k) => k.link).map(async (k) => {
          try { k.kind = targetKind(await fsp.stat(path.join(dir, k.name))); }
          catch { /* broken/loop/denied link: keep kind "other" */ }
        }));
        kinds.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1));
        send(res, 200, { entries: kinds }); return;
      }
      const entries = await Promise.all(kinds.map(async (k) => {
        const fp = path.join(dir, k.name);
        let size: number | undefined, mtime: number | undefined, mode: number | undefined;
        try {
          const s = await fsp.stat(fp);
          if (k.link) k.kind = targetKind(s);
          size = s.isFile() ? s.size : undefined;
          mtime = s.mtimeMs;
          mode = s.mode;
        } catch { /* per-file stat is best effort */ }
        return { ...k, size, mtime, mode };
      }));
      entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1));
      send(res, 200, { entries }); return;
    }
    // ---------- stat ----------
    if (req.method === "GET" && url.pathname === "/stat") {
      const p = expand(q("path"));
      try {
        const s = await fsp.stat(p);
        send(res, 200, { kind: s.isDirectory() ? "directory" : s.isFile() ? "file" : "other", size: s.size, mtime: s.mtimeMs, mode: s.mode }); return;
      } catch { send(res, 200, { kind: "missing", missing: true }); return; }
    }
    // ---------- read ----------
    if (req.method === "GET" && url.pathname === "/read") {
      const p = expand(q("path"));
      const s = await fsp.stat(p);
      if (s.size > 8 * 1024 * 1024) { send(res, 413, { ok: false, error: "too large, use /download" }); return; }
      const content = await fsp.readFile(p, "utf-8");
      send(res, 200, { content }); return;
    }
    // ---------- download ----------
    // Raw bytes for downloads, hex heads, and (when S.serviceBytes) video
    // chunks. Supports ?offset&?length ranged slices (6MB clamp, like
    // /read-base64 ranged) so large videos never load through base64 JSON;
    // without them it keeps the legacy whole-file (?max truncation) shape.
    // Old hosts without the byte bridge never reach this with wantBytes:
    // svc() falls back to /read-base64, whose ranged mode is the same slice.
    if (req.method === "GET" && url.pathname === "/download") {
      const p = expand(q("path"));
      const ranged = url.searchParams.has("offset") || url.searchParams.has("length");
      if (ranged) {
        try {
          const s = await fsp.stat(p);
          if (!s.isFile()) { send(res, 400, { ok: false, error: "not a file" }); return; }
          const off = Math.max(0, Number(q("offset") || 0));
          const len = Math.min(Number(q("length") || 6_000_000), 6_000_000);
          if (!Number.isFinite(off) || !Number.isFinite(len) || len <= 0) { send(res, 400, { ok: false, error: "bad range" }); return; }
          if (off >= s.size) { send(res, 416, { ok: false, error: "range past end of file" }); return; }
          const n = Math.min(len, s.size - off);
          const fh = await fsp.open(p, "r");
          try {
            const buf = Buffer.alloc(n);
            await fh.read(buf, 0, n, off);
            sendBytes(res, buf, "application/octet-stream"); return;
          } finally { await fh.close(); }
        } catch (e: unknown) {
          send(res, 500, { ok: false, error: errText(e) }); return;
        }
      }
      const max = Math.min(Number(q("max") || 0), 64 * 1024 * 1024);
      let buf = await fsp.readFile(p);
      let truncated = false;
      if (max > 0 && buf.length > max) { buf = buf.subarray(0, max); truncated = true; }
      sendBytes(res, buf, "application/octet-stream", truncated ? { "x-truncated": "1" } : {}); return;
    }
    // ---------- read-base64 (image preview over the JSON service bridge) ----------
    // serviceRequest answers are JSON ({status, body}); raw bytes on /download can
    // be mangled by hosts that only forward a text body. Base64 in JSON survives
    // every host, so image previews load through this endpoint. Kept under the
    // ~8MB serviceRequest answer cap: default max 5MB of file bytes (~6.7MB b64).
    function previewMime(p: string): string {
      const i = p.lastIndexOf(".");
      const x = (i < 0 ? "" : p.slice(i + 1)).toLowerCase();
      if (x === "png") return "image/png";
      if (x === "jpg" || x === "jpeg") return "image/jpeg";
      if (x === "gif") return "image/gif";
      if (x === "webp") return "image/webp";
      if (x === "bmp") return "image/bmp";
      if (x === "avif") return "image/avif";
      if (x === "ico") return "image/x-icon";
      if (x === "svg") return "image/svg+xml";
      if (x === "mp4") return "video/mp4";
      if (x === "mov") return "video/quicktime";
      if (x === "webm") return "video/webm";
      if (x === "ogg" || x === "ogv") return "video/ogg";
      return "application/octet-stream";
    }
    if (req.method === "GET" && url.pathname === "/read-base64") {
      const p = expand(q("path"));
      const ranged = url.searchParams.has("offset") || url.searchParams.has("length");
      const max = Math.min(Number(q("max") || 5_000_000), 6_000_000);
      try {
        const s = await fsp.stat(p);
        if (!s.isFile()) { send(res, 400, { ok: false, error: "not a file" }); return; }
        if (ranged) {
          const off = Math.max(0, Number(q("offset") || 0));
          const len = Math.min(Number(q("length") || max), 6_000_000);
          if (!Number.isFinite(off) || !Number.isFinite(len) || len <= 0) { send(res, 400, { ok: false, error: "bad range" }); return; }
          if (off >= s.size) { send(res, 416, { ok: false, error: "range past end of file" }); return; }
          const n = Math.min(len, s.size - off);
          const fh = await fsp.open(p, "r");
          try {
            const buf = Buffer.alloc(n);
            await fh.read(buf, 0, n, off);
            send(res, 200, { ok: true, content: buf.toString("base64"), mime: previewMime(p), size: s.size, offset: off }); return;
          } finally { await fh.close(); }
        }
        if (s.size > max) { send(res, 413, { ok: false, error: `too large for preview (${  s.size  } B) — use Download` }); return; }
        const buf = await fsp.readFile(p);
        send(res, 200, { ok: true, content: buf.toString("base64"), mime: previewMime(p), size: buf.length }); return;
      } catch (e: unknown) {
        send(res, 500, { ok: false, error: errText(e) }); return;
      }
    }
    // ---------- file-info (for binary view: size, mtime, mode, sha256) ----------
    if (req.method === "GET" && url.pathname === "/file-info") {
      const p = expand(q("path"));
      try {
        const s = await fsp.stat(p);
        const { createHash } = await import("node:crypto");
        let sha: string | null = null;
        if (s.isFile() && s.size <= 64 * 1024 * 1024) {
          const h = createHash("sha256");
          await new Promise<void>((resolve, reject) => {
            const st = fs.createReadStream(p);
            st.on("data", (c) => h.update(c as Buffer));
            st.on("end", () => { resolve(); });
            st.on("error", reject);
          });
          sha = h.digest("hex");
        }
        send(res, 200, { kind: s.isDirectory() ? "directory" : s.isFile() ? "file" : "other", size: s.size, mtime: s.mtimeMs, mode: s.mode, sha256: sha }); return;
      } catch { send(res, 200, { kind: "missing", missing: true }); return; }
    }
    // ---------- archive-list: files inside any archive ----------
    if (req.method === "GET" && url.pathname === "/archive-list") {
      const p = expand(q("path"));
      const max = Math.min(Number(q("max") || 2000), 5000);
      try {
        const st = await fsp.stat(p);
        if (!st.isFile()) { send(res, 400, { ok: false, error: "not a file" }); return; }
        if (st.size > 2 * 1024 * 1024 * 1024) { send(res, 413, { ok: false, error: "archive too large to list" }); return; }
        const r = await listArchive(p, max);
        send(res, 200, { ok: true, ...r }); return;
      } catch (e: unknown) {
        send(res, 500, { ok: false, error: errText(e) }); return;
      }
    }
    // ---------- archive-read: one inner file (zip via unzip -p) ----------
    if (req.method === "GET" && url.pathname === "/archive-read") {
      const p = expand(q("path")), entry = q("entry");
      const max = Math.min(Number(q("max") || 200000), 1000000);
      if (!p || !entry) { send(res, 400, { ok: false, error: "path/entry required" }); return; }
      try {
        const out = await runOut("unzip", ["-p", p, entry], max + 1024);
        send(res, 200, { ok: true, content: out.subarray(0, max).toString("utf-8"), truncated: out.length > max }); return;
      } catch {
        send(res, 500, { ok: false, error: "cannot read that entry (needs unzip on the server)" }); return;
      }
    }
    // ---------- mkdir ----------
    if (req.method === "POST" && url.pathname === "/mkdir") {
      const b = await bodyJSON(req);
      const p = expand(bodyStr(b.path));
      await fsp.mkdir(p, { recursive: true });
      send(res, 200, { ok: true }); return;
    }
    // ---------- write ----------
    if (req.method === "POST" && url.pathname === "/write") {
      const b = await bodyJSON(req);
      const p = expand(bodyStr(b.path));
      await fsp.mkdir(path.dirname(p), { recursive: true });
      const tmp = `${p  }.tmp-${  Date.now()}`;
      await fsp.writeFile(tmp, typeof b.content === "string" ? b.content : "", "utf-8");
      await fsp.rename(tmp, p);
      send(res, 200, { ok: true }); return;
    }
    // ---------- upload ----------
    if (req.method === "PUT" && url.pathname === "/upload") {
      const p = expand(q("path"));
      const buf = await bodyRaw(req);
      await fsp.mkdir(path.dirname(p), { recursive: true });
      await fsp.writeFile(p, buf);
      send(res, 200, { ok: true, size: buf.length }); return;
    }
    // ---------- rename/move ----------
    if (req.method === "POST" && url.pathname === "/rename") {
      const b = await bodyJSON(req);
      const from = expand(bodyStr(b.from)), to = expand(bodyStr(b.to));
      if (!from || !to) { send(res, 400, { ok: false, error: "from/to required" }); return; }
      await fsp.mkdir(path.dirname(to), { recursive: true });
      // avoid overwrite
      try { await fsp.stat(to); send(res, 409, { ok: false, error: "destination exists" }); return; } catch { /* missing: safe to write */ }
      await fsp.rename(from, to);
      send(res, 200, { ok: true }); return;
    }
    // ---------- copy ----------
    if (req.method === "POST" && url.pathname === "/copy") {
      const b = await bodyJSON(req);
      const from = expand(bodyStr(b.from)), to = expand(bodyStr(b.to));
      if (!from || !to) { send(res, 400, { ok: false, error: "from/to required" }); return; }
      try { await fsp.stat(to); send(res, 409, { ok: false, error: "destination exists" }); return; } catch { /* missing: safe to write */ }
      await fsp.mkdir(path.dirname(to), { recursive: true });
      const st = await fsp.stat(from);
      if (st.isDirectory()) await copyDir(from, to);
      else await fsp.copyFile(from, to);
      send(res, 200, { ok: true }); return;
    }
    // ---------- delete ----------
    if (req.method === "POST" && url.pathname === "/delete") {
      const b = await bodyJSON(req);
      const p = expand(bodyStr(b.path));
      if (!p || p === "/" || p === os.homedir()) { send(res, 400, { ok: false, error: "refusing to delete root/home" }); return; }
      await fsp.rm(p, { recursive: b.recursive === true, force: false });
      send(res, 200, { ok: true }); return;
    }
    // ---------- search ----------
    // q: plain text (name, or full path when it contains "/" or "*"),
    //    or JS regex when regex=1. content=1 also greps inside small text files.
    if (req.method === "GET" && url.pathname === "/search") {
      const dir = expand(q("dir") || "~");
      const needle = q("q") || "";
      const useContent = q("content") === "1";
      const useRegex = q("regex") === "1";
      const max = Math.min(Number(q("max") || 200), 500);
      const showHidden = q("hidden") === "1";
      const results: { path: string; name: string; kind: string }[] = [];
      let re: RegExp | null = null;
      if (useRegex) {
        try { re = new RegExp(needle, "i"); }
        catch { send(res, 400, { ok: false, error: "invalid regex" }); return; }
      } else if (needle.includes("*") || needle.includes("/") || needle.includes("\\")) {
        // glob-ish path query: "path/to/dir", "docs/*.md"
        const escRe = needle.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
        try { re = new RegExp(escRe, "i"); } catch { re = null; }
      }
      const low = needle.toLowerCase();
      await walk(dir, 6, async (fp, kind) => {
        if (results.length >= max) return true;
        const nm = path.basename(fp);
        if (!showHidden && nm.startsWith(".")) return false;
        const hit = re ? re.test(fp) || re.test(nm) : nm.toLowerCase().includes(low);
        if (hit) {
          results.push({ path: fp, name: nm, kind });
          if (!useContent) return false;
        }
        if (useContent && kind === "file" && !results.some(r => r.path === fp)) {
          try {
            const s = await fsp.stat(fp);
            if (s.size < 300_000) {
              const c = await fsp.readFile(fp, "utf-8");
              // for content mode with regex, test file text too
              const textHit = useRegex && re ? re.test(c.slice(0, 100000)) : c.toLowerCase().includes(low);
              if (textHit) results.push({ path: fp, name: nm, kind });
            }
          } catch { /* unreadable file: skip it */ }
        }
        return false;
      }, showHidden);
      send(res, 200, { results }); return;
    }
    // ---------- disk ----------
    if (req.method === "GET" && url.pathname === "/disk") {
      const dir = expand(q("path") || q("dir") || "~");
      let used = 0, files = 0, dirs = 0;
      await walk(dir, 4, async (fp, kind) => {
        if (kind === "file") { files++; try { used += (await fsp.stat(fp)).size; } catch { /* unreadable: skip */ } }
        else if (kind === "directory") dirs++;
        return false;
      }, true);
      send(res, 200, { used, files, dirs }); return;
    }
    // ---------- dir-sizes: recursive size + immediate counts for folders ----------
    // Batch for the listing ({ base, names } keeps bodies short); { paths }
    // covers single-path callers (props dialog). Sizes are recursive file
    // totals (lstat, never follow symlinks); counts are immediate children
    // only. Per-dir failures ride inside `sizes` so one bad dir never fails
    // the batch. Unused by the panel until the loader slice lands.
    if (req.method === "POST" && url.pathname === "/dir-sizes") {
      const b = await bodyJSON(req);
      const baseRaw = bodyStr(b.base);
      const base = baseRaw ? expand(baseRaw) : "";
      // names are basenames, not paths: validate manually (no expand).
      const namesRaw = Array.isArray(b.names) ? b.names.filter((x): x is string => typeof x === "string" && x !== "") : [];
      // paths keeps the caller's raw string as the answer key (expand only
      // for fs access) so `~/…` panel paths match without re-expanding.
      const pathsSent = Array.isArray(b.paths) ? b.paths.filter((x): x is string => typeof x === "string" && x !== "") : [];
      const targets: { key: string; full: string }[] = [];
      if (base && namesRaw.length) {
        for (const n of namesRaw.slice(0, 100)) {
          if (n.includes("/") || n.includes("\\") || n === "..") continue;
          targets.push({ key: n, full: path.join(base, n) });
        }
      } else if (pathsSent.length) {
        for (const p of pathsSent.slice(0, 100)) targets.push({ key: p, full: expand(p) });
      } else if (base) {
        targets.push({ key: baseRaw, full: base });
      } else {
        send(res, 400, { ok: false, error: "base/names or paths required" }); return;
      }
      const sizes: Record<string, { size: number; files: number; dirs: number; truncated: boolean; error?: string }> = {};
      const deadline = Date.now() + 18000;
      // Bounded parallelism (4 walks at once) avoids fd exhaustion.
      for (let i = 0; i < targets.length; i += 4) {
        const batch = targets.slice(i, i + 4);
        const out = await Promise.all(batch.map(async (tg) => ({ tg, r: await dirSize(tg.full, deadline) })));
        for (const { tg, r } of out) sizes[tg.key] = r;
        if (Date.now() > deadline) {
          for (const tg of targets.slice(i + 4)) sizes[tg.key] = { size: 0, files: 0, dirs: 0, truncated: true, error: "budget" };
          break;
        }
      }
      send(res, 200, { sizes }); return;
    }
    // ---------- zip ----------
    if (req.method === "POST" && url.pathname === "/zip") {
      const b = await bodyJSON(req);
      const paths = bodyPaths(b.paths);
      const out = expand(bodyStr(b.out));
      if (!paths.length || !out) { send(res, 400, { ok: false, error: "paths/out required" }); return; }
      await fsp.mkdir(path.dirname(out), { recursive: true });
      const okCli = await tryZipCli(paths, out);
      if (!okCli) await zipStore(paths, out);
      send(res, 200, { ok: true, out }); return;
    }
    // ---------- zip-download ----------
    if (req.method === "POST" && url.pathname === "/zip-download") {
      const b = await bodyJSON(req);
      const paths = bodyPaths(b.paths);
      const tmp = path.join(DATA_DIR, `dl-${  Date.now()  }.zip`);
      const okCli = await tryZipCli(paths, tmp);
      if (!okCli) await zipStore(paths, tmp);
      const buf = await fsp.readFile(tmp);
      void fsp.rm(tmp, { force: true }).catch(() => undefined);
      sendBytes(res, buf, "application/zip"); return;
    }
    // ---------- zip-file: a temporary zip for the host raw download route ----------
    // The panel cannot trigger a browser save itself (sandbox lacks
    // allow-downloads); it opens /api/fs/raw on the host instead. That route
    // needs a file path, so multi/folder downloads are written under DATA_DIR
    // and removed after ten minutes (and swept on the next request).
    if (req.method === "POST" && url.pathname === "/zip-file") {
      const b = await bodyJSON(req);
      const paths = bodyPaths(b.paths);
      if (!paths.length) { send(res, 400, { ok: false, error: "paths required" }); return; }
      const name = safeZipName(bodyStr(b.name));
      await fsp.mkdir(DATA_DIR, { recursive: true });
      void sweepOldDownloads();
      const dir = await fsp.mkdtemp(path.join(DATA_DIR, "dl-"));
      try {
        const out = path.join(dir, name);
        const okCli = await tryZipCli(paths, out);
        if (!okCli) await zipStore(paths, out);
        const timer = setTimeout(() => { void fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined); }, DL_TTL_MS);
        (timer as unknown as { unref?: () => void }).unref?.();
        send(res, 200, { ok: true, path: out, name }); return;
      } catch (e: unknown) {
        await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined);
        throw e;
      }
    }
    // ---------- unzip ----------
    if (req.method === "POST" && url.pathname === "/unzip") {
      const b = await bodyJSON(req);
      const zip = expand(bodyStr(b.zip)), dest = expand(bodyStr(b.dest));
      if (!zip || !dest) { send(res, 400, { ok: false, error: "zip/dest required" }); return; }
      const okCli = await tryUnzipCli(zip, dest);
      if (!okCli) { send(res, 500, { ok: false, error: "unzip unavailable (no unzip CLI)" }); return; }
      send(res, 200, { ok: true }); return;
    }
    // ---------- extract: any archive (zip / tar.* / 7z / rar) via server CLIs ----------
    if (req.method === "POST" && url.pathname === "/extract") {
      const b = await bodyJSON(req);
      const archive = expand(bodyStr(b.archive)), dest = expand(bodyStr(b.dest) || bodyStr(b.zip));
      if (!archive) { send(res, 400, { ok: false, error: "archive required" }); return; }
      const outDir = dest || path.join(path.dirname(archive), path.basename(archive).replace(/\.(zip|tar(\.(gz|bz2|xz|zst))?|tgz|tbz2|txz|7z|rar|gz|bz2|xz)$/i, ""));
      try {
        await fsp.mkdir(outDir, { recursive: true });
        const r = await extractArchive(archive, outDir);
        if (!r.ok) { send(res, 500, { ok: false, error: r.error }); return; }
        send(res, 200, { ok: true, dest: outDir, tool: r.tool }); return;
      } catch (e: unknown) {
        send(res, 500, { ok: false, error: errText(e) }); return;
      }
    }

    // ---------- git: read-only status + blame via the git CLI ----------
    if (req.method === "GET" && url.pathname === "/git-root") {
      const dir = expand(q("dir") || "~");
      send(res, 200, await gitRoot(dir)); return;
    }
    if (req.method === "GET" && url.pathname === "/git-tick") {
      const dir = expand(q("dir") || "~");
      try {
        send(res, 200, await gitTick(dir)); return;
      } catch (e: unknown) {
        send(res, 500, { ok: false, repo: false, error: errText(e) }); return;
      }
    }
    if (req.method === "GET" && url.pathname === "/git-status") {
      const dir = expand(q("dir") || "~");
      try {
        send(res, 200, await gitStatus(dir)); return;
      } catch (e: unknown) {
        send(res, 500, { ok: false, repo: false, error: errText(e) }); return;
      }
    }
    // ---------- git: stage / unstage / rollback (safety-checked, repo-scoped) ----------
    if (req.method === "POST" && url.pathname === "/git-add") {
      const b = await bodyJSON(req);
      const paths = bodyPaths(b.paths).slice(0, 200);
      if (!paths.length) { send(res, 400, { ok: false, error: "paths required" }); return; }
      try {
        const groups = await groupByRepoRoot(paths);
        for (const [root, rels] of groups) await runGit(["add", "--", ...rels], root, 15000, 65536);
        send(res, 200, { ok: true, count: paths.length }); return;
      } catch (e: unknown) {
        send(res, 500, { ok: false, error: errText(e) }); return;
      }
    }
    if (req.method === "POST" && url.pathname === "/git-untrack") {
      const b = await bodyJSON(req);
      const paths = bodyPaths(b.paths).slice(0, 200);
      if (!paths.length) { send(res, 400, { ok: false, error: "paths required" }); return; }
      try {
        const groups = await groupByRepoRoot(paths);
        for (const [root, rels] of groups) await runGit(["rm", "--cached", "--", ...rels], root, 15000, 65536);
        send(res, 200, { ok: true, count: paths.length }); return;
      } catch (e: unknown) {
        send(res, 500, { ok: false, error: errText(e) }); return;
      }
    }
    // Un-ignore: drop the exact repo ignore line hiding each path (located
    // with check-ignore, so globs and nested files are honored). Sources
    // outside the repo (global excludes) are reported, not edited.
    // Non-ignored paths are skipped so mixed selections just work.
    if (req.method === "POST" && url.pathname === "/git-unignore") {
      const b = await bodyJSON(req);
      const paths = bodyPaths(b.paths).slice(0, 200);
      if (!paths.length) { send(res, 400, { ok: false, error: "paths required" }); return; }
      try {
        const groups = await groupByRepoRoot(paths);
        let removed = 0;
        const errors: string[] = [];
        for (const [root, rels] of groups) {
          for (const rel of rels) {
            const r = await gitUnignoreOne(root, rel);
            if (r === "removed") removed++;
            else if (r !== "not-ignored") errors.push(`${rel}: ${r}`);
          }
        }
        send(res, 200, { ok: true, count: removed, errors: errors.slice(0, 5) }); return;
      } catch (e: unknown) {
        send(res, 500, { ok: false, error: errText(e) }); return;
      }
    }
    if (req.method === "POST" && url.pathname === "/git-rollback") {
      const b = await bodyJSON(req);
      const paths = bodyPaths(b.paths).slice(0, 200);
      if (!paths.length) { send(res, 400, { ok: false, error: "paths required" }); return; }
      try {
        const groups = await groupByRepoRoot(paths);
        let restored = 0, unstaged = 0;
        for (const [root, rels] of groups) {
          const st = await gitStatus(root);
          // One path can list twice (e.g. staged deletion + untracked file):
          // collect every status so untracked never masks a restorable entry.
          const sets = new Map<string, Set<string>>();
          for (const f of st.files) {
            let s = sets.get(f.path);
            if (!s) { s = new Set(); sets.set(f.path, s); }
            s.add(f.status);
          }
          const weak = (s: string) => s === "untracked" || s === "ignored" || s === "excluded" || s === "excluded-global";
          const toUnstage: string[] = [], toIndex: string[] = [], toWorktree: string[] = [];
          for (const rel of rels) {
            const set = sets.get(rel) ?? sets.get(rel.replace(/\/$/, ""));
            if (!set) continue;
            const strong = [...set].filter(s => !weak(s));
            if (!strong.length) continue; // untracked/ignored only: nothing to discard
            if (strong.length === 1 && strong[0] === "added") { toUnstage.push(rel); continue; }
            toIndex.push(rel);
            // A worktree file that is also untracked stays untouched — only
            // the index entry is restored, so no local content is ever lost.
            if (!set.has("untracked")) toWorktree.push(rel);
          }
          if (toUnstage.length) { await runGit(["rm", "--cached", "--", ...toUnstage], root, 15000, 65536); unstaged += toUnstage.length; }
          if (toIndex.length) { await runGit(["restore", "--source=HEAD", "--staged", "--", ...toIndex], root, 15000, 65536); restored += toIndex.length; }
          if (toWorktree.length) { await runGit(["restore", "--source=HEAD", "--worktree", "--", ...toWorktree], root, 15000, 65536); }
        }
        send(res, 200, { ok: true, restored, unstaged }); return;
      } catch (e: unknown) {
        send(res, 500, { ok: false, error: errText(e) }); return;
      }
    }
    if (req.method === "GET" && url.pathname === "/git-blame") {      const p = expand(q("path") || "");
      if (!p) { send(res, 400, { ok: false, error: "path required" }); return; }
      try {
        send(res, 200, await gitBlame(p)); return;
      } catch (e: unknown) {
        const msg = errText(e);
        if (msg.startsWith("413:")) { send(res, 413, { ok: false, error: msg.slice(4).trim().slice(0, 300) }); return; }
        if (msg.startsWith("400:")) { send(res, 400, { ok: false, error: msg.slice(4).trim().slice(0, 300) }); return; }
        send(res, 500, { ok: false, error: msg.slice(0, 300) }); return;
      }
    }

    send(res, 404, { ok: false, error: `unknown ${  req.method  } ${  url.pathname}` }); return;
  } catch (e: unknown) {
    send(res, 500, { ok: false, error: errText(e, 500) }); return;
  }
}

function runGit(args: string[], cwd: string, timeoutMs = 10000, maxBytes = 524288, input?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn("git", args, { cwd });
    } catch (e: unknown) { reject(e instanceof Error ? e : new Error(String(e))); return; }
    const chunks: Buffer[] = [];
    let n = 0, killed = false;
    const kill = () => { killed = true; try { child.kill(); } catch { /* already dead */ } };
    const t = setTimeout(kill, timeoutMs);
    const stdout = child.stdout, stderr = child.stderr;
    if (!stdout || !stderr) { reject(new Error("git: no stdio pipes")); return; }
    if (input !== undefined) {
      const stdin = child.stdin;
      if (!stdin) { reject(new Error("git: no stdin pipe")); return; }
      stdin.on("error", () => { /* child may exit before reading it all */ });
      stdin.end(input);
    }
    stdout.on("data", (d: Buffer) => {
      n += d.length;
      if (n > maxBytes + 65536) { kill(); }
      else chunks.push(d);
    });
    stderr.on("data", () => { /* drain */ });
    child.on("error", (e: Error) => { clearTimeout(t); reject(e); });
    child.on("close", (code: number | null) => {
      clearTimeout(t);
      if (killed && n > maxBytes) { resolve(Buffer.concat(chunks).subarray(0, maxBytes + 65536)); return; }
      if (code !== 0) { reject(new Error(`git ${  args.join(" ")  } exited ${  String(code)}`)); return; }
      resolve(Buffer.concat(chunks));
    });
  });
}
async function gitRoot(dir: string): Promise<{ repo: boolean; root?: string; available?: boolean }> {
  try {
    const st = await fsp.stat(dir).catch(() => null);
    const cwd = st?.isDirectory() ? dir : path.dirname(dir);
    const out = await runGit(["rev-parse", "--show-toplevel"], cwd, 8000, 65536);
    const root = out.toString("utf-8").trim();
    if (!root) return { repo: false, available: true };
    return { repo: true, root, available: true };
  } catch (e: unknown) {
    const msg = errText(e);
    if (/ENOENT|spawn git|not found/i.test(msg)) return { repo: false, available: false };
    return { repo: false, available: true };
  }
}
// Group absolute paths by their repo root (repo-relative form for git args).
// Throws when a path is outside any repo, so mutating endpoints never leak
// across repository boundaries.
async function groupByRepoRoot(paths: string[]): Promise<Map<string, string[]>> {
  const groups = new Map<string, string[]>();
  for (const p of paths) {
    const gr = await gitRoot(path.dirname(p));
    if (!gr.repo || !gr.root) throw new Error(`not a git repository: ${p}`);
    const rel = path.relative(gr.root, p);
    if (!rel || rel.startsWith("..")) throw new Error(`outside repository: ${p}`);
    const arr = groups.get(gr.root) ?? [];
    arr.push(rel === "" ? "." : rel);
    groups.set(gr.root, arr);
  }
  return groups;
}
// Cheap realtime signal: max mtime of the .git files that move on stage /
// commit / branch switch. Working-tree edits (modified/untracked) don't touch
// .git — those are caught by the panel's listing-signature change instead —
// so this stays a few stats, never a full status. Global excludes live
// outside .git and are covered by the panel's slow forced refresh.
async function gitTick(dir: string): Promise<{ repo: boolean; root?: string; available?: boolean; tick?: string }> {
  const gr = await gitRoot(dir);
  if (!gr.repo || !gr.root) return { repo: false, available: gr.available };
  try {
    const gdOut = await runGit(["rev-parse", "--absolute-git-dir"], gr.root, 8000, 65536);
    const gdRaw = gdOut.toString("utf-8").trim();
    const gd = path.isAbsolute(gdRaw) ? gdRaw : path.join(gr.root, gdRaw);
    const statM = async (p: string): Promise<number> => {
      try { return (await fsp.stat(p)).mtimeMs; } catch { return 0; }
    };
    let maxM = 0;
    for (const c of ["HEAD", "index", "packed-refs", "ORIG_HEAD", "FETCH_HEAD", path.join("logs", "HEAD"), path.join("info", "exclude")]) {
      maxM = Math.max(maxM, await statM(path.join(gd, c)));
    }
    try {
      const heads = path.join(gd, "refs", "heads");
      maxM = Math.max(maxM, await statM(heads));
      const entries = await fsp.readdir(heads, { withFileTypes: true });
      let n = 0;
      for (const e of entries) {
        if (n++ > 50) break;
        if (e.isFile()) maxM = Math.max(maxM, await statM(path.join(heads, e.name)));
      }
    } catch { /* no heads yet (no commits) */ }
    return { repo: true, root: gr.root, available: true, tick: String(Math.floor(maxM)) };
  } catch {
    return { repo: true, root: gr.root, available: true };
  }
}
function mapPorcelain(x: string, y: string): string {  if (x === "?" && y === "?") return "untracked";
  if (x === "!" && y === "!") return "ignored";
  if (x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D")) return "conflict";
  if (x === "R" || y === "R") return "renamed";
  if (x === "C" || y === "C") return "copied";
  if (x === "A" || y === "A") return "added";
  if (x === "M" || y === "M") return "modified";
  if (x === "T" || y === "T") return "typechanged";
  if (x === "D" || y === "D") return "deleted";
  return "modified";
}
function stripGitQuote(s: string): string {
  s = s.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      const v: unknown = JSON.parse(s);
      return typeof v === "string" ? v : s.slice(1, -1);
    } catch { return s.slice(1, -1); }
  }
  return s;
}
const GIT_STATUS_MAX = 2000;
const GIT_IGNORED_MAX = 1000;

// Ignored paths are a separate query so they can never push real changes out
// of the status cap. `--directory` collapses a fully ignored directory to one
// entry (trailing slash, stripped below) instead of every file below it;
// `--exclude-standard` honors nested .gitignore, .git/info/exclude and the
// global excludes file. A second `check-ignore` pass names the source file so
// the panel can say which mechanism ignored the path.
async function gitIgnored(root: string): Promise<{ files: { path: string; status: string }[]; truncated: boolean }> {
  let out: Buffer;
  try {
    out = await runGit(["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"], root, 10000, 524288);
  } catch {
    return { files: [], truncated: false }; // ignored marks are a bonus: never fail the status colors for them
  }
  const text = out.toString("utf-8");
  const parts = text.split("\0");
  if (text && !text.endsWith("\0")) parts.pop(); // byte-capped output can end mid-path
  const paths: string[] = [];
  let truncated = false;
  for (const raw of parts) {
    const rel = raw.replace(/\/+$/, "");
    if (!rel) continue;
    paths.push(rel);
    if (paths.length >= GIT_IGNORED_MAX) { truncated = true; break; }
  }
  if (!paths.length) return { files: [], truncated };
  const kinds = new Map<string, string>();
  try {
    const src = await runGit(["check-ignore", "-v", "-z", "--stdin"], root, 10000, 524288, `${paths.join("\0")  }\0`);
    const f = src.toString("utf-8").split("\0");
    // -z -v emits one 4-field record per match: source, line, pattern, path
    for (let i = 0; i + 3 < f.length; i += 4) {
      const source = f[i] ?? "", pathname = f[i + 3] ?? "";
      if (pathname) kinds.set(pathname, gitIgnoreKind(source));
    }
  } catch { /* keep the generic ignored status */ }
  return { files: paths.map(p => ({ path: p, status: kinds.get(p) ?? "ignored" })), truncated };
}

function gitIgnoreKind(source: string): string {
  const s = source.replace(/\\/g, "/"); // git for Windows may echo backslashes here
  if (s.endsWith(".gitignore")) return "ignored";
  if (s === ".git/info/exclude" || s.endsWith("/.git/info/exclude")) return "excluded";
  return "excluded-global"; // core.excludesFile / global ignore file
}

// Remove the single ignore line hiding rel, identified by git itself so
// globs, negation and nested .gitignore files are honored. Only files inside
// the repo are edited; global excludes are reported for the panel to surface.
async function gitUnignoreOne(root: string, rel: string): Promise<string> {
  let out: Buffer;
  try {
    out = await runGit(["check-ignore", "-v", "--", rel], root, 10000, 65536);
  } catch {
    return "not-ignored"; // exit 1: git says this path is not ignored
  }
  // non -z form: source:lineno:pattern<TAB>pathname
  const m = /^(.+):(\d+):(.*)\t(.*)$/.exec(out.toString("utf-8").trim());
  if (!m) return "could not parse git response";
  const source = (m[1] ?? "").replace(/\\/g, "/"), pattern = m[3] ?? "";
  if (pattern.startsWith("!")) return "not-ignored"; // last match negates: not ignored
  const lineno = Number(m[2]);
  if (!Number.isInteger(lineno) || lineno < 1) return "could not parse git response";
  const abs = path.isAbsolute(source) ? path.normalize(source) : path.join(root, source);
  const relSrc = path.relative(root, abs);
  if (!relSrc || relSrc.startsWith("..") || path.isAbsolute(relSrc)) return "only repo ignore files can be edited";
  let cur: string;
  try {
    cur = await fsp.readFile(abs, "utf-8");
  } catch {
    return "ignore file is not readable";
  }
  const lines = cur.split("\n");
  if (lineno > lines.length) return "ignore file changed, try again";
  lines.splice(lineno - 1, 1);
  await fsp.writeFile(abs, lines.join("\n"));
  return "removed";
}

async function gitStatus(dir: string): Promise<{ repo: boolean; root?: string; available?: boolean; files: { path: string; status: string }[]; truncated?: boolean }> {
  const gr = await gitRoot(dir);
  if (!gr.repo || !gr.root) return { repo: false, available: gr.available, files: [] };
  const [out, ign] = await Promise.all([
    runGit(["-c", "core.quotepath=false", "status", "--porcelain=v1", "--untracked-files=all", "--ignored=no"], gr.root, 10000, 524288),
    gitIgnored(gr.root),
  ]);
  const files: { path: string; status: string }[] = [];
  let truncated = false;
  for (const ln of out.toString("utf-8").split("\n")) {
    if (!ln || ln.length < 4) continue;
    const x = ln[0] ?? " ", y = ln[1] ?? " ";
    let rest = ln.slice(3);
    if (rest.includes(" -> ")) {
      const parts = rest.split(" -> ");
      const last = parts[parts.length - 1];
      if (last !== undefined) rest = last;
    }
    const rel = stripGitQuote(rest);
    if (!rel) continue;
    files.push({ path: rel, status: mapPorcelain(x, y) });
    if (files.length >= GIT_STATUS_MAX) { truncated = true; break; }
  }
  const seen = new Set(files.map(f => f.path));
  for (const f of ign.files) {
    if (!seen.has(f.path)) files.push(f);
  }
  return { repo: true, root: gr.root, available: true, files, truncated: truncated || ign.truncated };
}
async function gitBlame(p: string): Promise<{ repo: boolean; root?: string; lines: { author: string; date: number; commit: string }[]; truncated?: boolean; noCommits?: boolean }> {
  const st = await fsp.stat(p).catch(() => null);
  if (!st?.isFile()) throw new Error("400: not a file");
  if (st.size > 1024 * 1024) throw new Error("413: file too large for blame (over 1 MB)");
  const parent = path.dirname(p), base = path.basename(p);
  const gr = await gitRoot(parent);
  if (!gr.repo || !gr.root) return { repo: false, lines: [] };
  let out: Buffer;
  try {
    out = await runGit(["-c", "core.quotepath=false", "blame", "--line-porcelain", "--", base], parent, 15000, 2 * 1024 * 1024);
  } catch (e: unknown) {
    // blame cannot run in a repo that has no commits yet — report it cleanly
    // instead of a 500, so the panel shows "No commits yet" once
    try {
      await runGit(["rev-parse", "--verify", "HEAD"], parent, 8000, 65536);
    } catch {
      return { repo: true, root: gr.root, lines: [], noCommits: true };
    }
    throw e;
  }
  const lines: { author: string; date: number; commit: string }[] = [];
  let cur: { commit: string; author: string; time: number } | null = null;
  let pending = 0;
  for (const ln of out.toString("utf-8").split("\n")) {
    const m = /^([0-9a-f]{40}) \d+ \d+ \d+$/.exec(ln);
    if (m) {
      cur = { commit: (m[1] ?? "").slice(0, 7), author: "", time: 0 };
      pending = Number(m[0].split(" ")[3]);
      continue;
    }
    if (!cur) continue;
    if (ln.startsWith("author ")) cur.author = ln.slice(7).slice(0, 60) || "Unknown";
    else if (ln.startsWith("author-time ")) cur.time = Number(ln.slice(12)) * 1000 || 0;
    else if (ln.startsWith("\t")) {
      for (let i = 0; i < pending; i++) {
        if (lines.length >= 5000) break;
        lines.push({ author: cur.author || "Unknown", date: cur.time || 0, commit: cur.commit });
      }
      pending = 0; cur = null;
      if (lines.length >= 5000) break;
    }
  }
  return { repo: true, root: gr.root, lines, truncated: lines.length >= 5000 };
}

function runOut(cmd: string, args: string[], maxBytes = 1048576): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const c = spawn(cmd, args);
    const chunks: Buffer[] = [];
    let n = 0, killed = false;
    const kill = () => { killed = true; try { c.kill(); } catch { /* already dead */ } };
    const t = setTimeout(kill, 60000);
    c.stdout.on("data", (d: Buffer) => {
      n += d.length;
      if (n > maxBytes + 65536) { kill(); }
      else chunks.push(d);
    });
    c.stderr.on("data", () => { /* drain */ });
    c.on("error", (e: Error) => { clearTimeout(t); reject(e); });
    c.on("close", (code: number | null) => {
      clearTimeout(t);
      if (killed && n > maxBytes) { resolve(Buffer.concat(chunks).subarray(0, maxBytes + 65536)); return; }
      if (code !== 0) { reject(new Error(`${cmd  } ${  args.join(" ")  } exited ${  String(code)}`)); return; }
      resolve(Buffer.concat(chunks));
    });
  });
}
function hasCmd(cmd: string): Promise<boolean> {
  const args = cmd === "7z" ? [] : cmd === "unzip" ? ["-v"] : ["--version"];
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 8000 }, (err) => { resolve(!err); });
  });
}

interface ArcEntry { name: string; size: number; dir: boolean }
async function listArchive(p: string, max: number): Promise<{ entries: ArcEntry[]; total: number; truncated: boolean; tool: string }> {
  const low = p.toLowerCase();
  const isZip = /\.(zip|jar|apk|aar|xpi|whl|ipa|cbz|epub|docx|xlsx|pptx|ods|odt)$/.test(low);
  const isTar = /\.(tar|tgz|tar\.gz|tbz2|tar\.bz2|txz|tar\.xz|tzst|tar\.zst)$/.test(low);
  const isPack = /\.(7z|rar)$/.test(low);
  const isSingle = /\.(gz|bz2|xz|zst)$/.test(low) && !isTar;
  if (isSingle) {
    const st = await fsp.stat(p);
    const inner = path.basename(p).replace(/\.(gz|bz2|xz|zst)$/i, "");
    return { entries: [{ name: inner || "stream", size: st.size, dir: false }], total: 1, truncated: false, tool: "stream" };
  }
  if (isZip) {
    if (await hasCmd("unzip")) {
      try {
        const out = (await runOut("unzip", ["-l", p])).toString("latin1");
        const entries: ArcEntry[] = [];
        let inList = false;
        for (const ln of out.split("\n")) {
          if (ln.startsWith("----")) { inList = !inList; continue; }
          if (!inList || !ln.trim()) continue;
          // "  12345  12-08-2026 14:31  path/name" (date format varies by locale)
          const m = /^\s*(\d+)\s+(\S+)\s+(\S+)\s+(.*\S)\s*$/.exec(ln);
          if (!m) continue;
          const datePart = m[2] ?? "", timePart = m[3] ?? "";
          if (!/[-/]/.test(datePart) || !timePart.includes(':')) continue;
          const name = m[4] ?? "";
          if (!name) continue;
          entries.push({ name, size: Number(m[1] ?? 0), dir: name.endsWith("/") });
          if (entries.length >= max) break;
        }
        return finishArc(entries, max, "unzip");
      } catch { /* unzip CLI failed: try the built-in reader next */ }
    }
    // built-in central-directory reader (no CLI needed)
    return finishArc(await zipCentralList(p, max), max, "zip-index");
  }
  if (isTar) {
    if (await hasCmd("tar")) {
      try {
        const out = (await runOut("tar", ["tvf", p])).toString("latin1");
        const entries: ArcEntry[] = [];
        for (const ln of out.split("\n")) {
          if (!ln.trim()) continue;
          // -rw-r--r-- user/group SIZE ... NAME (name may contain spaces / " -> " links)
          const m = /^([bcdlps-][rwxst-]{9})\s+\S+\s+(\d+)\s+\S+\s+\S+\s+(.*)$/.exec(ln);
          if (!m) {
            const nm = ln.trim().split(/\s+/).pop();
            if (nm) entries.push({ name: nm.replace(/\r$/, ""), size: 0, dir: nm.endsWith("/") });
          } else {
            const rawName = m[3] ?? "";
            let name = rawName.replace(/\r$/, "");
            const li = name.indexOf(" -> ");
            if (li >= 0) name = name.slice(0, li);
            entries.push({ name, size: Number(m[2] ?? 0), dir: (m[1] ?? "").startsWith("d") || name.endsWith("/") });
          }
          if (entries.length >= max) break;
        }
        return finishArc(entries, max, "tar");
      } catch (e: unknown) {
        throw new Error(`cannot list tar (${  errText(e, 120)  })`, { cause: e });
      }
    }
    throw new Error("listing tar needs the tar CLI on the server");
  }
  if (isPack) {
    if (await hasCmd("7z")) {
      const out = (await runOut("7z", ["l", "-slt", p])).toString("latin1");
      const entries: ArcEntry[] = [];
      let cur: Record<string, string> | null = null;
      const flush = () => {
        const name = cur?.Path;
        if (name !== undefined && name !== "") {
          entries.push({ name, size: Number(cur?.Size ?? 0), dir: cur?.Folder === "+" });
        }
        cur = null;
      };
      for (const ln of out.split("\n")) {
        if (!ln.trim()) { flush(); continue; }
        const m = /^(\w[\w ]*?)\s*=\s?(.*)$/.exec(ln);
        if (!m) continue;
        const key = m[1], val = m[2] ?? "";
        if (!key) continue;
        if (key === "Path" && cur?.Path !== undefined) flush();
        if (!cur) cur = {};
        cur[key] = val.replace(/\r$/, "");
        if (entries.length >= max) break;
      }
      flush();
      return finishArc(entries.filter(e => e.name && e.name !== p), max, "7z");
    }
    throw new Error("listing this format needs 7z on the server");
  }
  throw new Error("unknown archive type (zip, tar.*, 7z, rar, gz supported)");
}
function finishArc(entries: ArcEntry[], max: number, tool: string) {
  const truncated = entries.length >= max;
  return { entries: entries.slice(0, max), total: entries.length, truncated, tool };
}
// central-directory reader for zips (names + sizes, no decompression)
async function zipCentralList(p: string, max: number): Promise<ArcEntry[]> {
  const fh = await fsp.open(p, "r");
  try {
    const st = await fh.stat();
    const tailLen = Math.min(st.size, 70000);
    const tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, st.size - tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) { eocd = st.size - tailLen + i; break; }
    }
    if (eocd < 0) throw new Error("not a zip (no end-of-central-directory)");
    const eocdBuf = Buffer.alloc(22);
    await fh.read(eocdBuf, 0, 22, eocd);
    const count = eocdBuf.readUInt16LE(10);
    const cdOff = eocdBuf.readUInt32LE(16);
    const entries: ArcEntry[] = [];
    let off = cdOff;
    for (let i = 0; i < count && entries.length < max; i++) {
      const h = Buffer.alloc(46);
      await fh.read(h, 0, 46, off);
      if (h.readUInt32LE(0) !== 0x02014b50) break;
      const flags = h.readUInt16LE(8);
      const compSize = h.readUInt32LE(20);
      const uncompSize = h.readUInt32LE(24);
      const nameLen = h.readUInt16LE(28);
      const extraLen = h.readUInt16LE(30);
      const commentLen = h.readUInt16LE(32);
      const extAttr = h.readUInt32LE(38);
      const nb = Buffer.alloc(nameLen);
      await fh.read(nb, 0, nameLen, off + 46);
      const name = (flags & 0x800) ? nb.toString("utf-8") : nb.toString("latin1");
      const isDir = name.endsWith("/") || ((extAttr >>> 16) & 0x10) !== 0 && uncompSize === 0;
      entries.push({ name, size: uncompSize || compSize, dir: isDir });
      off += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  } finally {
    await fh.close().catch(() => { /* already closed */ });
  }
}
async function extractArchive(archive: string, dest: string): Promise<{ ok: boolean; tool?: string; error?: string }> {
  const low = archive.toLowerCase();
  if (/\.(zip|jar|apk|aar|xpi|whl|ipa|cbz|epub|docx|xlsx|pptx|ods|odt)$/.test(low)) {
    if (await run("unzip", ["-o", archive, "-d", dest])) return { ok: true, tool: "unzip" };
    return { ok: false, error: "extracting zip needs the unzip CLI on the server" };
  }
  if (/\.(tar|tgz|tar\.gz|tbz2|tar\.bz2|txz|tar\.xz|tzst|tar\.zst)$/.test(low)) {
    if (await run("tar", ["xf", archive, "-C", dest])) return { ok: true, tool: "tar" };
    return { ok: false, error: "extracting tar needs the tar CLI on the server" };
  }
  if (/\.(7z|rar)$/.test(low)) {
    if (await run("7z", ["x", archive, `-o${  dest}`, "-y"])) return { ok: true, tool: "7z" };
    return { ok: false, error: "extracting this format needs 7z on the server" };
  }
  if (/\.(gz|bz2|xz|zst)$/.test(low)) {
    const inner = path.join(dest, path.basename(archive).replace(/\.(gz|bz2|xz|zst)$/i, "") || "stream");
    const cmd = low.endsWith(".gz") ? "gunzip" : low.endsWith(".bz2") ? "bunzip2" : low.endsWith(".xz") ? "unxz" : "unzstd";
    if (await run("sh", ["-c", `${cmd} -c ${JSON.stringify(archive)} > ${JSON.stringify(inner)}`])) return { ok: true, tool: cmd };
    return { ok: false, error: `extracting needs ${  cmd  } on the server` };
  }
  return { ok: false, error: "unknown archive type" };
}
async function copyDir(from: string, to: string) {
  await fsp.mkdir(to, { recursive: true });
  const ds = await fsp.readdir(from, { withFileTypes: true });
  for (const d of ds) {
    const s = path.join(from, d.name), t = path.join(to, d.name);
    if (d.isDirectory()) await copyDir(s, t);
    else if (d.isFile()) await fsp.copyFile(s, t);
  }
}
async function walk(dir: string, depth: number, visit: (fp: string, kind: string) => Promise<boolean | undefined>, showHidden: boolean) {
  if (depth < 0) return;
  let ds;
  try { ds = await fsp.readdir(dir, { withFileTypes: true }); } catch { /* unreadable dir */ return; }
  for (const d of ds) {
    if (!showHidden && d.name.startsWith(".")) continue;
    if (d.name === "node_modules" || d.name === ".git") continue;
    const fp = path.join(dir, d.name);
    const kind = d.isDirectory() ? "directory" : d.isFile() ? "file" : "other";
    const stop = await visit(fp, kind);
    if (stop) return;
    if (d.isDirectory()) { await walk(fp, depth - 1, visit, showHidden); }
  }
}
// Recursive folder size + immediate counts (backing POST /dir-sizes).
// Truthful du semantics with bounds: lstat (never follow symlinks, so loops
// are impossible and linked targets count 0), hidden files and
// node_modules/.git included, depth cap 10, 30k files per dir. Partial sums
// set truncated:true instead of failing; per-dir IO errors surface as
// { error } so the batch still answers.
async function dirSize(target: string, deadline: number): Promise<{ size: number; files: number; dirs: number; truncated: boolean; error?: string }> {
  let files = 0, dirs = 0;
  try {
    const ds = await fsp.readdir(target, { withFileTypes: true });
    for (const d of ds) {
      if (d.isDirectory()) dirs++;
      else if (d.isFile()) files++;
    }
  } catch (e: unknown) {
    const code = (e as NodeJS.ErrnoException)?.code;
    return { size: 0, files: 0, dirs: 0, truncated: false, error: code === "ENOENT" ? "missing" : code === "EACCES" || code === "EPERM" ? "denied" : errText(e, 60) || "unreadable" };
  }
  let size = 0, seen = 0, truncated = false;
  const stack: { dir: string; depth: number }[] = [{ dir: target, depth: 0 }];
  while (stack.length) {
    if (Date.now() > deadline) { truncated = true; break; }
    const cur = stack.pop();
    if (!cur) break;
    if (cur.depth > 10) { truncated = true; continue; }
    let ds;
    try { ds = await fsp.readdir(cur.dir, { withFileTypes: true }); } catch { truncated = true; continue; }
    for (const d of ds) {
      if (Date.now() > deadline) { truncated = true; break; }
      const fp = path.join(cur.dir, d.name);
      let st;
      try { st = await fsp.lstat(fp); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isFile()) {
        size += st.size; seen++;
        if (seen > 30000) { truncated = true; break; }
      } else if (st.isDirectory()) {
        if (cur.depth + 1 > 10) { truncated = true; continue; }
        stack.push({ dir: fp, depth: cur.depth + 1 });
      }
    }
    if (truncated) break;
  }
  return { size, files, dirs, truncated };
}
function run(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 60000 }, (err) => { resolve(!err); });
  });
}
// The deepest folder that contains every path. Zipping runs from here with
// relative names so archive entries never carry absolute-ish paths such as
// "tmp/opencode/x.txt".
function commonParent(paths: string[]): string {
  const dirs = paths.map(p => path.dirname(p));
  let base = dirs[0] ?? path.parse(process.cwd()).root;
  for (const d of dirs.slice(1)) {
    while (base !== path.parse(base).root && d !== base && !d.startsWith(base + path.sep)) base = path.dirname(base);
  }
  return base;
}
function runIn(cmd: string, args: string[], cwd: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 60000, cwd }, (err) => { resolve(!err); });
  });
}
async function tryZipCli(paths: string[], out: string): Promise<boolean> {
  try {
    await fsp.rm(out, { force: true }).catch(() => { /* nothing to remove */ });
    // zip -r out <relative names> from the common parent, so the archive holds
    // "file.txt" / "dir/file.txt" rather than the absolute source path.
    const base = commonParent(paths);
    const rels = paths.map(p => path.relative(base, p) || path.basename(p));
    const ok = await runIn("zip", ["-r", out, ...rels], base);
    if (!ok) return false;
    try { await fsp.stat(out); return true; } catch { /* zip produced nothing */ return false; }
  } catch { /* zip CLI failed */ return false; }
}
async function tryUnzipCli(zip: string, dest: string): Promise<boolean> {
  await fsp.mkdir(dest, { recursive: true });
  return run("unzip", ["-o", zip, "-d", dest]);
}

// minimal stored (no-compression) zip writer — files only
async function zipStore(paths: string[], out: string) {
  const files: { name: string; data: Buffer }[] = [];
  const first = paths[0];
  const base0 = paths.length === 1 && first !== undefined ? path.dirname(first) : commonParent(paths);
  async function add(fp: string) {
    const st = await fsp.stat(fp);
    if (st.isDirectory()) {
      const ds = await fsp.readdir(fp);
      for (const d of ds) await add(path.join(fp, d));
    } else if (st.isFile()) {
      const data = await fsp.readFile(fp);
      const rel = path.relative(base0, fp) || path.basename(fp);
      files.push({ name: rel, data });
    }
  }
  for (const p of paths) await add(p);
  // build zip (store method)
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const crcTable = makeCrc();
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, "utf-8");
    const crc = crc32(f.data, crcTable);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(0, 8); // store
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(crc >>> 0, 14);
    lh.writeUInt32LE(f.data.length, 18);
    lh.writeUInt32LE(f.data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    chunks.push(lh, nameBuf, f.data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8); ch.writeUInt16LE(0, 10); ch.writeUInt16LE(0, 12);
    ch.writeUInt32LE(crc >>> 0, 14);
    ch.writeUInt32LE(f.data.length, 18); ch.writeUInt32LE(f.data.length, 22);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + f.data.length;
  }
  const cdStart = offset;
  const cdSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(cdStart, 16);
  end.writeUInt16LE(0, 20);
  await fsp.writeFile(out, Buffer.concat([...chunks, ...central, end]));
}
function makeCrc() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
}
function crc32(buf: Buffer, t: Uint32Array) {
  let c = 0xffffffff;
  for (const byte of buf) c = (t[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// handle never throws synchronously past the URL parse, but a malformed
// request line could still reject the promise: keep it off the process.
const server = http.createServer((req, res) => {
  void handle(req, res).catch(() => undefined);
});
server.listen(PORT, "127.0.0.1", () => {
  // ready — host polls /health
});
