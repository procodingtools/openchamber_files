// Image + video preview loaders (ported from main.ts). The DOM for both lives
// in the ImagePreview / VideoPlayer components; this module only fetches and
// caches bytes. All state maps are reactive, so components update themselves.
import { asBytes, asRecord, asStatInfo, asString, svc, uStat } from "./api";
import { withBusy } from "./busy";
import { extOf } from "./paths";
import { IMAGE_EXTS, VIDEO_EXTS } from "./filekinds";
import { store as S, imgLoading, vidLoading, VID_SINGLE_MAX, VID_CHUNK, vidMaxBytes } from "./state";
import { b64ToBytes, errMsg, fmtSize } from "./util";
import { t } from "./i18n";

// ---------- image preview (shared by the text viewer and the binary tab) ----------
// Images always open as binary tabs (their bytes contain NUL), so the text-viewer
// image branch alone never shows them. Both views render through this cache:
// one fetch per file, re-render when it settles, retry by dropping the entry.
const IMG_MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", bmp: "image/bmp", avif: "image/avif", ico: "image/x-icon",
};
export function imgMime(p: string): string { return IMG_MIME[extOf(p)] ?? "image/*"; }
export function isImagePath(p: string): boolean { return IMAGE_EXTS.has(extOf(p)); }
export function ensureImg(path: string) {
  if (imgLoading.has(path)) return;
  const cur = S.imgStates.get(path);
  if (cur && (cur.b64 || cur.loading)) return;
  imgLoading.add(path);
  S.imgStates.set(path, { b64: cur?.b64 ?? null, mime: imgMime(path), loading: true, error: "" });
  void (async () => {
    try {
      if (!S.serviceOk) throw new Error(t("viewer.binaryUnavailable"));
      let b64: string | null = null, mime = imgMime(path);
      try {
        const r = asRecord(await withBusy("preview", svc("GET", "/read-base64", { path }, undefined, undefined, false, 120000)));
        const content = asString(r?.content);
        if (content) {
          b64 = content;
          const m = asString(r?.mime);
          if (m) mime = m;
        } else throw new Error(t("viewer.emptyPreview"));
      } catch (e: unknown) {
        // a file too large for base64 stays an error (Download handles it);
        // anything else (e.g. an older service without /read-base64) falls
        // back to raw bytes below
        if (/too large for preview/i.test(errMsg(e))) throw e;
        const bytes = asBytes(await withBusy("preview", svc("GET", "/download", { path }, undefined, undefined, true, 120000)));
        const u8 = bytes ?? new Uint8Array(0);
        let bin = "";
        const CH = 0x8000;
        for (let i = 0; i < u8.length; i += CH) bin += String.fromCharCode(...u8.subarray(i, i + CH));
        b64 = btoa(bin);
      }
      if (!b64) throw new Error(t("viewer.emptyPreview"));
      S.imgStates.set(path, { b64, mime, loading: false, error: "" });
    } catch (e: unknown) {
      S.imgStates.set(path, { b64: null, mime: imgMime(path), loading: false, error: errMsg(e, 200) });
    } finally {
      imgLoading.delete(path);
    }
  })();
}

// ---------- video preview: chunked loader + custom player ----------
// Videos open as binary tabs, so they get the same treatment as images: an
// inline preview above the file info. Files up to VID_SINGLE_MAX load in one
// call; larger ones load in VID_CHUNK slices and are assembled into a single
// Blob. New hosts (S.serviceBytes) fetch raw bytes via ranged /download;
// older hosts fall back to /read-base64 base64 JSON through svc()'s bridge.
// A Blob URL lets the browser's own demuxer play any format it understands
// (unfragmented MP4 included).
const VID_MIME: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
export function vidMime(p: string): string { return VID_MIME[extOf(p)] ?? "video/mp4"; }
export function isVideoPath(p: string): boolean { return VIDEO_EXTS.has(extOf(p)); }
export function dropVid(p: string) {
  const st = S.vidStates.get(p);
  if (st?.url) { try { URL.revokeObjectURL(st.url); } catch { /* already revoked */ } }
  S.vidStates.delete(p);
}
export function vidProg(f: number) {
  // progress without a full re-render: only the active tab can show a player
  const pct = `${Math.round(f * 100)  }%`;
  const n = document.querySelector(".fm-vidprog");
  if (n) n.textContent = t("viewer.loadingVideo", { n: Math.round(parseFloat(pct)) });
  const b = document.querySelector(".fm-vidbuf");
  if (b) b.textContent = t("viewer.buffered", { n: Math.round(parseFloat(pct)) });
}
export function ensureVid(path: string) {
  if (vidLoading.has(path)) return;
  const cur = S.vidStates.get(path);
  if (cur && (cur.url || cur.loading)) return;
  vidLoading.add(path);
  S.vidStates.set(path, { url: cur?.url ?? null, mime: vidMime(path), loading: true, error: "", progress: 0, size: 0, stream: false, total: 0, loaded: 0 });
  void (async () => {
    try {
      if (!S.serviceOk) throw new Error(t("viewer.videoUnavailable"));
      let info = asStatInfo(await svc("GET", "/file-info", { path }).catch(() => uStat(path)));
      if (!info) info = await uStat(path);
      const total = info.size ?? 0;
      if (!total) throw new Error(t("viewer.cannotStatVideo"));
      const max = vidMaxBytes();
      if (total > max) throw new Error(t("viewer.tooLarge", { size: fmtSize(total), max: fmtSize(max) }));
      await fullVid(path, total);
    } catch (e: unknown) {
      dropVid(path);
      S.vidStates.set(path, { url: null, mime: vidMime(path), loading: false, error: errMsg(e, 200), progress: 0, size: 0, stream: false, total: 0, loaded: 0 });
    } finally {
      vidLoading.delete(path);
    }
  })();
}
// Assemble the file into a Blob and hand it to the native <video>. Small files
// load in one call; large streamable files (WebM, faststart MP4/MOV) publish
// an early prefix URL and extend it with throttled Blob swaps, so the player
// appears after the first chunk instead of at 100%. Moov-at-end files fall
// back to silent full assembly. Blob URLs are immutable, so every swap builds
// a new Blob — the player preloads each prefix on a hidden standby element
// and promotes it once it can play (see tryPromote in VideoPlayer).
const SWAP_MIN = 8_000_000;
// One ranged slice: raw bytes on new hosts, base64 JSON on older ones.
async function readSlice(path: string, off: number, len: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime?: string }> {
  if (S.serviceBytes) {
    const bytes = asBytes(await withBusy("preview", svc("GET", "/download", { path, offset: String(off), length: String(len) }, undefined, undefined, true, 120000)));
    if (!bytes?.length) throw new Error(t("viewer.emptyPreview"));
    return { bytes };
  }
  const r = asRecord(await withBusy("preview", svc("GET", "/read-base64", { path, offset: String(off), length: String(len) }, undefined, undefined, false, 120000)));
  const content = asString(r?.content);
  if (!content) throw new Error(t("viewer.emptyPreview"));
  return { bytes: b64ToBytes(content), mime: off === 0 ? asString(r?.mime) : undefined };
}
function isWebM(b: Uint8Array): boolean {
  return b.length >= 4 && (b[0] ?? 0) === 0x1a && (b[1] ?? 0) === 0x45 && (b[2] ?? 0) === 0xdf && (b[3] ?? 0) === 0xa3;
}
// MP4/MOV top-level box scan: moov before the first mdat means the prefix is
// demuxable (faststart). Anything else (mdat first, a box running past the
// probe, no moov at all) falls back to full assembly — never an early reveal,
// so a moov-less prefix can never flash the player's error state.
function sniffMp4(head: Uint8Array): "faststart" | "later" {
  let moovAt = -1, mdatAt = -1, off = 0;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  while (off + 8 <= head.length) {
    const size32 = view.getUint32(off);
    const type = String.fromCharCode(head[off + 4] ?? 0, head[off + 5] ?? 0, head[off + 6] ?? 0, head[off + 7] ?? 0);
    let size = size32, hdr = 8;
    if (size32 === 1) {
      if (off + 16 > head.length) break;
      const hi = view.getUint32(off + 8), lo = view.getUint32(off + 12);
      if (hi !== 0 || lo < 16) break;
      size = lo; hdr = 16;
    } else if (size32 === 0) {
      if (type === "moov" && moovAt < 0) moovAt = off;
      if (type === "mdat" && mdatAt < 0) mdatAt = off;
      break;
    }
    if (type === "moov" && moovAt < 0) moovAt = off;
    if (type === "mdat" && mdatAt < 0) mdatAt = off;
    if (moovAt >= 0 && mdatAt >= 0) break;
    if (size < hdr || off + size > head.length) {
      if (type === "mdat" && mdatAt < 0) mdatAt = off;
      break;
    }
    off += size;
  }
  return moovAt >= 0 && (mdatAt < 0 || moovAt < mdatAt) ? "faststart" : "later";
}
async function fullVid(path: string, total: number): Promise<void> {
  let mime = vidMime(path);
  // Small files load in one call — a single round trip is already fast, so no
  // early reveal is needed.
  if (total <= VID_SINGLE_MAX) {
    let bytes: Uint8Array<ArrayBuffer>;
    if (S.serviceBytes) {
      const raw = asBytes(await withBusy("preview", svc("GET", "/download", { path }, undefined, undefined, true, 120000)));
      if (!raw?.length) throw new Error(t("viewer.emptyPreview"));
      bytes = raw;
    } else {
      const r = asRecord(await withBusy("preview", svc("GET", "/read-base64", { path }, undefined, undefined, false, 120000)));
      const content = asString(r?.content);
      if (!content) throw new Error(t("viewer.emptyPreview"));
      const m = asString(r?.mime);
      if (m) mime = m;
      bytes = b64ToBytes(content);
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    dropVid(path);
    vidProg(1);
    S.vidStates.set(path, { url, mime, loading: false, error: "", progress: 1, size: total, stream: false, total, loaded: total });
    return;
  }
  // Large files: the first chunk doubles as the faststart probe (chunk
  // aligned, never re-fetched).
  const firstLen = Math.min(VID_CHUNK, total);
  const first = await readSlice(path, 0, firstLen);
  if (first.mime) mime = first.mime;
  const head = first.bytes;
  const ext = extOf(path);
  const streamable = ext === "webm" ? isWebM(head) : (ext === "mp4" || ext === "mov") ? sniffMp4(head) === "faststart" : false;
  if (!streamable) {
    await assembleFull(path, total, mime, head);
    return;
  }
  await streamFill(path, total, mime, head);
}
// Full assembly reusing the probe head as parts[0]: same bytes, order and
// progress as before, no extra fetch.
async function assembleFull(path: string, total: number, mime: string, head: Uint8Array<ArrayBuffer>): Promise<void> {
  const parts: Uint8Array<ArrayBuffer>[] = [head];
  let done = head.length;
  vidProg(done / total);
  const st0 = S.vidStates.get(path);
  if (st0) S.vidStates.set(path, { ...st0, progress: done / total, total, loaded: done });
  for (let off = done; off < total; off += VID_CHUNK) {
    if (!S.vidStates.get(path)?.loading) return; // tab closed while loading
    const len = Math.min(VID_CHUNK, total - off);
    const { bytes } = await readSlice(path, off, len);
    parts.push(bytes);
    done += len;
    vidProg(done / total);
    const st = S.vidStates.get(path);
    if (st) S.vidStates.set(path, { ...st, progress: done / total, total, loaded: done });
  }
  const blob = new Blob(parts, { type: mime });
  parts.length = 0; // let the slice buffers go before the player takes over
  dropVid(path);
  const url = URL.createObjectURL(blob);
  S.vidStates.set(path, { url, mime, loading: false, error: "", progress: 1, size: total, stream: false, total, loaded: total });
}
// Progressive fill for streamable files: publish the probe head immediately,
// then extend the Blob with throttled swaps. The swap threshold bounds the
// count (~16 max) however large the file is. Cumulative Blob-of-Blobs keeps
// peak heap near one copy of the file instead of two.
async function streamFill(path: string, total: number, mime: string, head: Uint8Array<ArrayBuffer>): Promise<void> {
  let prefix = new Blob([head], { type: mime });
  let url = URL.createObjectURL(prefix);
  let done = head.length, published = done;
  S.vidStates.set(path, { url, mime, loading: true, error: "", progress: done / total, size: 0, stream: true, total, loaded: done });
  vidProg(done / total);
  let pending: Uint8Array<ArrayBuffer>[] = [];
  const swapEvery = Math.max(SWAP_MIN, Math.ceil(total / 16));
  for (let off = done; off < total; off += VID_CHUNK) {
    if (!S.vidStates.get(path)?.loading) return; // tab closed while loading
    const len = Math.min(VID_CHUNK, total - off);
    const { bytes } = await readSlice(path, off, len);
    pending.push(bytes);
    done += len;
    vidProg(done / total);
    const st = S.vidStates.get(path);
    if (st) S.vidStates.set(path, { ...st, progress: done / total, total, loaded: done });
    if (done < total && done - published >= swapEvery) {
      prefix = new Blob([prefix, ...pending], { type: mime });
      pending = [];
      const nu = URL.createObjectURL(prefix);
      const old = url;
      url = nu; published = done;
      const cur = S.vidStates.get(path);
      if (!cur?.loading) { URL.revokeObjectURL(nu); return; }
      S.vidStates.set(path, { ...cur, url: nu, progress: done / total, total, loaded: done });
      // The visible element still shows the old prefix until the standby
      // promotes itself; revoke only once that has surely happened.
      setTimeout(() => { try { URL.revokeObjectURL(old); } catch { /* already revoked */ } }, 5000);
    }
  }
  if (pending.length) prefix = new Blob([prefix, ...pending], { type: mime });
  const finalUrl = URL.createObjectURL(prefix);
  dropVid(path); // revokes the last prefix URL once the full one exists
  vidProg(1);
  S.vidStates.set(path, { url: finalUrl, mime, loading: false, error: "", progress: 1, size: total, stream: false, total, loaded: total });
}
