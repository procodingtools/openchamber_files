// Inline SVG icon set, file-type visuals and git colors (ported from main.ts).
import { extOf } from "./paths";
import { IMAGE_EXTS, VIDEO_EXTS, AUDIO_EXTS } from "./filekinds";
import type { Kind } from "./types";
import { t } from "./i18n";

const pth = (d: string) => `<path d="${d}"/>`;
const MORE_SVG = `<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>`;
export const ICONS: Record<string, string> = {
  folder: pth("M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"),
  folderopen: pth("M3 8V6a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v2") + pth("M3 8h18l-1.6 9.2a2 2 0 0 1-2 1.8H6.6a2 2 0 0 1-2-1.8z"),
  file: pth("M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z") + pth("M14 3v5h5"),
  filetext: pth("M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z") + pth("M14 3v5h5M9 13h6M9 17h6"),
  code: pth("M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"),
  braces: pth("M8 3H7a2 2 0 0 0-2 2v4a2 2 0 0 1-2 2 2 2 0 0 1 2 2v4a2 2 0 0 0 2 2h1M16 3h1a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2 2 2 0 0 0-2 2v4a2 2 0 0 1-2 2h-1"),
  image: `<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.7"/>${  pth("m21 15-4.5-4.5L6 21")}`,
  video: `<rect x="3" y="5" width="18" height="14" rx="3"/>${  pth("m10.5 9.5 4 2.5-4 2.5z")}`,
  music: `${pth("M9 18V5l11-2v13")  }<circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>`,
  archive: `<rect x="3" y="4" width="18" height="5" rx="1.5"/>${  pth("M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4")}`,
  unarchive: `<rect x="3" y="4" width="18" height="5" rx="1.5"/>${  pth("M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M12 18v-6M9.5 14.5 12 12l2.5 2.5")}`,
  terminal: pth("M4 17l6-5-6-5M12 19h8"),
  db: `<ellipse cx="12" cy="5" rx="8" ry="3"/>${  pth("M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6")}`,
  globe: `<circle cx="12" cy="12" r="9"/>${  pth("M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18")}`,
  chevright: pth("m9 6 6 6-6 6"),
  chevleft: pth("m15 6-6 6 6 6"),
  back: pth("M19 12H5M11 6l-6 6 6 6"),
  forward: pth("M5 12h14M13 6l6 6-6 6"),
  up: pth("M12 19V5M5 12l7-7 7 7"),
  refresh: pth("M3 12a9 9 0 0 1 15.5-6.3L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.3L3 16M3 21v-5h5"),
  more: MORE_SVG,
  moreh: MORE_SVG,
  search: `<circle cx="11" cy="11" r="7"/>${  pth("m21 21-4.3-4.3")}`,
  x: pth("M18 6 6 18M6 6l12 12"),
  plus: pth("M12 5v14M5 12h14"),
  panel: `<rect x="3" y="4" width="18" height="16" rx="3"/>${  pth("M9 4v16")}`,
  home: pth("M3 11.5 12 4l9 7.5M5.5 10v9.5a.5.5 0 0 0 .5.5h3.5v-6h5v6H18a.5.5 0 0 0 .5-.5V10"),
  check: pth("m5 12.5 4.5 4.5L19 7.5"),
  download: pth("M12 4v11M7 11l5 5 5-5M5 20h14"),
  upload: pth("M12 16V5M7 9l5-5 5 5M5 20h14"),
  copy: `<rect x="9" y="9" width="11" height="11" rx="2.5"/>${  pth("M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15")}`,
  scissors: `<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/>${  pth("M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12")}`,
  move: pth("M3 12h13M12 6l6 6-6 6M21 4v16"),
  trash: pth("M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"),
  pencil: pth("M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z M13.5 6.5l4 4"),
  star: pth("m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.2 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"),
  link: pth("M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"),
  sparkles: pth("M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"),
  chat: pth("M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"),
  info: `<circle cx="12" cy="12" r="9"/>${  pth("M12 11v5M12 7.8h.01")}`,
  warn: pth("M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"),
  save: pth("M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM8 3v5h7V3M8 21v-7h8v7"),
  eye: `${pth("M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z")  }<circle cx="12" cy="12" r="3"/>`,
  edit: pth("M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"),
  wrap: pth("M3 6h18M3 12h14a3 3 0 0 1 0 6h-4M13 15l-3 3 3 3M3 18h4"),
  clock: `<circle cx="12" cy="12" r="9"/>${  pth("M12 7v5l3 2")}`,
  hl: pth("M15.5 3.5a2.1 2.1 0 0 1 3 3L9 16l-4 1 1-4z") + pth("M4 21h16"),
  grid: `<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>`,
  list: pth("M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"),
  sortasc: pth("M12 19V5M6 11l6-6 6 6"),
  sortdesc: pth("M12 5v14M6 13l6 6 6-6"),
  sort: pth("M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"),
  selectall: `<rect x="3" y="3" width="18" height="18" rx="4.5"/>${  pth("m8 12 3 3 5-6")}`,
  paste: pth("M9 4h6v3H9zM7 5.5H6a2 2 0 0 0-2 2V20a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5a2 2 0 0 0-2-2h-1"),
  branch: `<circle cx="7" cy="6" r="2.5"/><circle cx="7" cy="18" r="2.5"/><circle cx="17" cy="8" r="2.5"/>${  pth("M7 8.5v7M17 10.5c0 3.5-6 3-8.5 5.5")}`,
  open: pth("M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"),
  props: `<circle cx="12" cy="12" r="9"/>${  pth("M12 11v5M12 7.8h.01")}`,
  hidden: pth("M3 3l18 18M10.6 5.2A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 4-.9M9.9 9.9a3 3 0 0 0 4.2 4.2"),
  duplicate: `<rect x="8" y="8" width="13" height="13" rx="3"/>${  pth("M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2")}`,
  force: pth("M12 3v4M12 17v4M3 12h4M17 12h4"),
  play: pth("M8 5v14l11-7z"),
  pause: pth("M9 5v14M15 5v14"),
  vol: pth("M4 9v6h4l5 4V5L8 9H4z") + pth("M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"),
  mute: pth("M4 9v6h4l5 4V5L8 9H4z") + pth("M16 9.5l5 5M21 9.5l-5 5"),
  full: pth("M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"),
  repeat: pth("M17 1l4 4-4 4") + pth("M3 11V9a4 4 0 0 1 4-4h14") + pth("M7 23l-4-4 4-4") + pth("M21 13v2a4 4 0 0 1-4 4H3"),
  pip: `<rect x="3" y="5" width="18" height="14" rx="3"/>` + `<rect x="12" y="11" width="6" height="4" rx="1"/>`,
  blame: `<circle cx="9" cy="8" r="3"/>${  pth("M3.5 20c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M15 4h6M15 10h6M15 16h4")}`,
};

export const HUE = {
  dir: "var(--oc-primary, #3b82f6)",
  code: "hsl(214 86% 58%)", web: "hsl(24 92% 54%)", data: "hsl(262 66% 63%)", doc: "hsl(205 22% 52%)",
  image: "hsl(152 60% 42%)", media: "hsl(328 72% 58%)", archive: "hsl(40 88% 47%)", pdf: "hsl(2 74% 56%)",
  shell: "hsl(174 60% 40%)", other: "var(--oc-muted, #6b7280)",
} as const;

export const GIT: Record<string, string> = {
  added: "color-mix(in srgb, var(--oc-success, hsl(142 70% 32%)) 55%, hsl(142 85% 28%))",
  modified: "var(--oc-info, hsl(214 86% 48%))",
  untracked: "var(--oc-warning, hsl(22 82% 40%))",
  deleted: "var(--oc-muted, hsl(0 0% 55%))",
  renamed: "hsl(180 60% 32%)",
  copied: "hsl(180 60% 32%)",
  ignored: "var(--fm-muted)",
  excluded: "var(--fm-muted)",
  "excluded-global": "var(--fm-muted)",
  conflict: "var(--oc-error, hsl(0 75% 48%))",
  typechanged: "hsl(272 60% 52%)",
};
export function gitColor(s: string): string { return (GIT)[s] ?? "var(--fm-fg)"; }
export function shortAuthor(a: string): string {
  const s = (a || t("editor.unknown")).replace(/<.*?>/g, "").trim() || t("editor.unknown");
  return s.length > 14 ? `${s.slice(0, 13)  }…` : s;
}
export function visual(e: { name: string; kind: Kind; link?: boolean }): { icon: string; c: string; link?: boolean } {
  const link = e.link ? true : undefined;
  if (e.kind === "directory") return { icon: "folder", c: HUE.dir, link };
  const x = extOf(e.name);
  const has = (l: string) => l.split(" ").includes(x);
  if (IMAGE_EXTS.has(x) || x === "svg") return { icon: "image", c: HUE.image, link };
  if (VIDEO_EXTS.has(x) || x === "mkv" || x === "avi") return { icon: "video", c: HUE.media, link };
  if (AUDIO_EXTS.has(x) || has("flac m4a aac")) return { icon: "music", c: HUE.media, link };
  if (x === "pdf") return { icon: "filetext", c: HUE.pdf, link };
  if (has("zip tar gz tgz rar 7z bz2 xz")) return { icon: "archive", c: HUE.archive, link };
  if (has("md markdown txt log rtf")) return { icon: "filetext", c: HUE.doc, link };
  if (has("json jsonc yaml yml toml ini env lock")) return { icon: "braces", c: HUE.data, link };
  if (has("html htm")) return { icon: "globe", c: HUE.web, link };
  if (has("css scss less")) return { icon: "hl", c: HUE.web, link };
  if (has("vue svelte")) return { icon: "code", c: HUE.code, link };
  if (has("sql db sqlite")) return { icon: "db", c: HUE.data, link };
  if (has("sh bash zsh fish bat ps1")) return { icon: "terminal", c: HUE.shell, link };
  if (has("ts tsx js jsx mjs cjs py rs go java kt c h cpp hpp cs rb php swift dart lua")) return { icon: "code", c: HUE.code, link };
  return { icon: "file", c: HUE.other, link };
}
