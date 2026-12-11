// Shared types for the Files Pro panel (ported from main.ts).
export type Kind = "file" | "directory" | "other";
export interface Entry { name: string; kind: Kind; size?: number; mtime?: number; mode?: number }
export interface Tab { path: string; kind: "text" | "archive" | "binary"; content: string; saved: string; dirty: boolean; lang: string; preview: boolean; wrap: boolean; mtime?: number; size?: number; conflict?: boolean; readOnly?: boolean }
export type Clip = { mode: "copy" | "cut"; paths: string[] } | null;
export interface ArcEntry { name: string; size: number; dir: boolean }
export type Row = Entry & { path: string; deep?: boolean };
export type SortKey = "name" | "size" | "mtime" | "type";
export interface MI { icon?: string; label: string; sub?: string; fn?: () => void; danger?: boolean; sep?: boolean; disabled?: boolean; children?: MI[] }
export type GitStatus = "added" | "modified" | "untracked" | "deleted" | "renamed" | "copied" | "ignored" | "excluded" | "excluded-global" | "conflict" | "typechanged";
export interface GitDirState { root: string | null; files: Map<string, GitStatus>; dirs: Set<string>; ignored: Set<string>; loading: boolean; checkedAt: number; available: boolean; tick?: string }
// Recursive folder size + immediate child counts for one folder (backing
// POST /dir-sizes). Renderers read it synchronously; ensureDirSizes fills it.
export interface DirSizeState { size: number; files: number; dirs: number; truncated: boolean; loading: boolean; error: string; checkedAt: number }
export interface BlameLine { author: string; date: number; commit: string }
export interface BlameState { lines: BlameLine[] | null; loading: boolean; error: string; mtime?: number; truncated?: boolean; noCommits?: boolean }
export interface ArcState { entries: ArcEntry[] | null; loading: boolean; error: string; filter: string; total: number; truncated: boolean; tool: string; inner: { name: string; content: string; truncated: boolean } | null; innerLoading: boolean }
export type BinInfo = {
  kind: "file" | "directory" | "other" | "missing";
  size?: number;
  mtime?: number;
  mode?: number;
  sha256?: string | null;
  missing?: boolean;
} | null;
export interface BinState { info: BinInfo; hex: string; loading: boolean; error: string }
export interface ImgState { b64: string | null; mime: string; loading: boolean; error: string }
export interface VidState { url: string | null; mime: string; loading: boolean; error: string; progress: number; size: number; stream: boolean; total: number; loaded: number }
export type ToastTone = "info" | "success" | "error";
export interface PanelToast { id: number; tone: ToastTone; text: string }
export type ModalState =
  | { kind: "create"; createKind: "file" | "folder" }
  | { kind: "rename"; path: string }
  | { kind: "delete"; paths: string[] }
  | { kind: "move"; paths: string[]; mode: "copy" | "move" }
  | { kind: "zip"; paths: string[] }
  | { kind: "download"; paths: string[] }
  | { kind: "attachlog"; log: string[]; paths: string[] }
  | { kind: "ask"; path: string }
  | { kind: "discard"; paths?: string[]; all?: boolean }
  | { kind: "gitrollback"; paths: string[] }
  | { kind: "props"; path: string; isDir?: boolean }
  | { kind: "info"; title: string; body: string }
  | { kind: "summary"; path: string; title: string; body: string | null; error: string | null }
  | { kind: "newmenu" }
  | { kind: "options" }
  | { kind: "sessions" }
  | { kind: "ctx"; paths: string[]; isTree?: boolean };
