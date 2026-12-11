// Canonical file-kind extension sets + archive family (single source of truth).
// Imported by util (isPreviewable/archive), icons (visual), media (img/vid),
// PreviewPane (preview branches). Behavior-preserving: sets match the union of
// the pre-split lists; archive detection keeps the regex implementation.
import { base } from "./paths";

export const IMAGE_EXTS: ReadonlySet<string> = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "ico",
]);

export const VIDEO_EXTS: ReadonlySet<string> = new Set([
  "mp4", "mov", "webm",
]);

export const AUDIO_EXTS: ReadonlySet<string> = new Set([
  "mp3", "wav", "ogg",
]);

export const PREVIEWABLE_EXTS: ReadonlySet<string> = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif", "ico",
  "pdf", "mp4", "mov", "webm", "mp3", "wav", "ogg",
  "md", "markdown", "html",
]);

// archives open in the archive viewer, never in the text editor
const ARCHIVE_FAM: [RegExp, string][] = [
  [/\.(zip|jar|apk|aar|xpi|whl|ipa|cbz|epub|docx|xlsx|pptx|ods|odt)$/, "zip"],
  [/\.(tar|tgz|tar\.gz|tbz2|tar\.bz2|txz|tar\.xz|tzst|tar\.zst)$/, "tar"],
  [/\.(7z|rar)$/, "pack"],
  [/\.(gz|bz2|xz|zst)$/, "single"],
];

export function archiveFamily(p: string): string | null {
  const low = base(p).toLowerCase();
  for (const [re, fam] of ARCHIVE_FAM) if (re.test(low)) return fam;
  return null;
}

export function isArchive(p: string): boolean { return archiveFamily(p) !== null; }
