// Central sync gate for "can this path be attached to chat?" (pure, no IO).
// host.attach is text-only (AttachIssueRequest.text ≤16k, no binary fields),
// so binaries, dirs, empty and >16k files must disable Attach everywhere.
// Render paths call only the sync gate — never async stat/read from render.
// Async post-read checks (NUL, unreadable) stay in ops.ts / boot.ts /fm.
import { extOf } from "./paths";
import { IMAGE_EXTS, VIDEO_EXTS, AUDIO_EXTS, archiveFamily } from "./filekinds";

export const ATTACH_MAX_CHARS = 16000;

export type AttachReason = "dir" | "binary-kind" | "empty" | "too-large" | "ok";

export interface AttachCheck {
  ok: boolean;
  reason: AttachReason;
}

// Text-extractable kinds stay attachable even when previewed as binary.
const TEXT_ALLOW = new Set([
  "svg", "svgz",
  "md", "markdown", "html", "htm",
  "xml", "json", "txt",
]);

// Office / executable / font binaries outside archiveFamily + media sets.
const EXTRA_BINARY_EXTS: ReadonlySet<string> = new Set([
  "doc", "dot", "docm", "dotm",
  "xls", "xlt", "xlsm", "xltm",
  "ppt", "pot", "pptm", "potm",
  "odg", "ott", "ots", "otp",
  "pdf",
  "exe", "msi", "dll", "so", "dylib",
  "bin", "dat", "iso", "img", "dmg", "pkg", "deb", "rpm",
  "class", "pyc", "pyo", "o", "obj", "a", "lib",
  "woff", "woff2", "ttf", "otf", "eot",
]);

export function isAttachableKind(path: string): boolean {
  const ext = extOf(path);
  if (!ext) return true;
  if (TEXT_ALLOW.has(ext)) return true;
  if (IMAGE_EXTS.has(ext)) return false;
  if (VIDEO_EXTS.has(ext)) return false;
  if (AUDIO_EXTS.has(ext)) return false;
  if (EXTRA_BINARY_EXTS.has(ext)) return false;
  if (archiveFamily(path) !== null) return false;
  return true;
}

export function canAttachSync(
  path: string,
  opts?: { isDir?: boolean; size?: number | null },
): AttachCheck {
  if (opts?.isDir === true) return { ok: false, reason: "dir" };
  if (path.endsWith("/")) return { ok: false, reason: "dir" };
  const size = opts?.size;
  if (size !== undefined && size !== null) {
    if (size === 0) return { ok: false, reason: "empty" };
    if (size > ATTACH_MAX_CHARS) return { ok: false, reason: "too-large" };
  }
  if (!isAttachableKind(path)) return { ok: false, reason: "binary-kind" };
  return { ok: true, reason: "ok" };
}

// i18n key for the disabled tooltip. Empty for ok (no tooltip).
export function attachDisabledKey(reason: AttachReason): string {
  switch (reason) {
    case "dir": return "op.attachDisabledDir";
    case "binary-kind": return "op.attachDisabledBinary";
    case "empty": return "op.attachDisabledEmpty";
    case "too-large": return "op.attachDisabledLarge";
    case "ok": return "";
  }
}
