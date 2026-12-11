// Reactive application state (ported from main.ts's S object).
// Everything components need to read lives here; mutations trigger Vue updates.
import { reactive } from "vue";
import type { ArcState, BinState, Clip, DirSizeState, Entry, GitDirState, BlameState, ImgState, ModalState, PanelToast, Tab, VidState } from "./types";

export const PAGE = 300;

export const store = reactive({
  projectDir: null as string | null,
  sessionId: null as string | null,
  sessionTitle: "",
  surface: "panel",
  wide: false,
  rootSel: "project",
  cwd: "", // absolute-ish: project-relative display uses projectDir + rel; home uses ~/...
  history: [] as string[],
  hIndex: -1,
  entries: [] as Entry[],
  treeCache: new Map<string, Entry[]>(),
  treeOpen: new Set<string>(),
  selection: new Set<string>(),
  sortKey: "name",
  sortDir: 1,
  showHidden: false,
  gitColorsOn: true, // JetBrains-style git status colors on file/folder names
  view: "list",
  drawer: false,
  treeW: "",
  splitW: "",
  editorOpen: false,
  findOpen: false,
  autoSave: false, // write dirty editors shortly after typing pauses
  shown: PAGE,
  raw: [] as Entry[],
  dismissedLimited: false,
  search: "",
  globalResults: null as null | { path: string; name: string; kind: Entry["kind"] }[],
  searching: false,
  searchContent: false,
  searchRegex: false,
  tabs: new Map<string, Tab>(),
  activeTab: null as string | null,
  clip: null as Clip,
  favorites: [] as string[],
  recent: [] as string[],
  serviceOk: false,
  serviceChecked: false,
  serviceMsg: "",
  serviceBytes: false, // host can move raw bytes to/from the service (OpenChamber 2.9.1+); older hosts fall back to base64 text
  banner: null as null | { tone: string; text: string },
  modalBusy: null as string | null,
  modalError: null as string | null,
  busy: new Set<string>(),
  opening: null as string | null,
  openSeq: 0, // opening generation: a slow open that loses a race never paints
  deskSide: false, // desktop rail: viewer docks as a second side panel instead of full overlay
  arcStates: new Map<string, ArcState>(),
  binStates: new Map<string, BinState>(),
  imgStates: new Map<string, ImgState>(),
  vidStates: new Map<string, VidState>(),
  loading: true, // first paint shows skeletons, never a premature "empty" message
  disk: null as null | { used: number; files: number; dirs: number },
  gitBlameOn: false, // per-line author + date gutter in the editor, persisted
  gitByDir: new Map<string, GitDirState>(),
  blameByPath: new Map<string, BlameState>(),
  // Folder sizes: norm(fullPath) -> recursive size + immediate counts.
  // Filled by ensureDirSizes (one batch per listed folder, 30s TTL);
  // row/card/table/props renderers read it synchronously, never fetch it.
  dirSizes: new Map<string, DirSizeState>(),
  // modal sheet state (was module-level `modalState`)
  modal: null as ModalState | null,
  // transient in-panel toasts (tap or timeout dismisses; host toasts don't
  // always surface, so saves confirm here too)
  toasts: [] as PanelToast[],
  // find/replace state for the editor (was module-level lets)
  findQ: "",
  findReplace: "",
  findRegexOn: false,
  findHiOn: false,
  // wide-mode context popup state (narrow mode uses the ctx sheet)
  ctx: null as { x: number; y: number; paths: string[]; isTree: boolean } | null,
  // wide-mode dropdown state for New / options / editor tools (narrow uses sheets)
  drop: null as { kind: "newmenu" | "options" | "tools"; x: number; y: number } | null,
  // inline breadcrumb path editor (opened by clicking the current crumb or Ctrl+L)
  crumbEdit: false,
});

// Non-reactive bookkeeping (loading guards, timers) — no rendering depends on it.
export const gitLoading = new Set<string>();
export const dirSizeLoading = new Set<string>();
export const gitTickLoading = new Set<string>();
export const blameLoading = new Set<string>();
export const treeLoading = new Set<string>();
export const arcLoading = new Set<string>();
export const binLoading = new Set<string>();
export const imgLoading = new Set<string>();
export const vidLoading = new Set<string>();
export const autoSaveT = new Map<string, ReturnType<typeof setTimeout>>();
export const projectCwdCache = new Map<string, string>();
// Folder listing cache: dir (normed absolute-ish) -> last good uList() rows.
// Lets a revisit paint instantly (no skeleton flash) and then revalidate quietly
// in the background. Bounded so long sessions can't grow it without limit.
export const folderCache = new Map<string, Entry[]>();
export function folderCacheSet(dir: string, entries: Entry[]) {
  const k = dir;
  // refresh LRU order on update
  if (folderCache.has(k)) folderCache.delete(k);
  folderCache.set(k, entries);
  if (folderCache.size > 200) {
    const oldest = folderCache.keys().next().value;
    if (oldest !== undefined) folderCache.delete(oldest);
  }
}

export let cwdReady = false;
export function setCwdReady(v: boolean) { cwdReady = v; }

// Video preview limits. Every video is assembled into one Blob (the native
// demuxer is the only way to play unfragmented MP4), so the cap is a memory
// budget: generous on a desktop tab, small on a phone.
export const VID_SINGLE_MAX = 5_000_000, VID_CHUNK = 4_000_000;
export function vidMaxBytes(): number {
  try {
    if (window.matchMedia("(pointer: coarse)").matches) return 96 * 1024 * 1024;
    // deviceMemory is Chromium-only and typed as always present, but it is
    // undefined elsewhere — read it through a widened local, not an any cast.
    const nav = navigator as Navigator & { deviceMemory?: unknown };
    const mem = typeof nav.deviceMemory === "number" ? nav.deviceMemory : 0;
    if (mem > 0 && mem <= 4) return 256 * 1024 * 1024;
  } catch { /* matchMedia/clamping unavailable: fall through to the default */ }
  return 512 * 1024 * 1024;
}

export const LS_KEY = "fmpro.v1.";
