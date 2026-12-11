# Files Pro — Complete File Manager for OpenChamber

> Extension id `file-manager-pro`. A complete file-manager extension for OpenChamber (web / desktop / mobile). Browse the open project or `~`, edit with a multi-tab editor, and do everything a file manager needs — including the operations the host file API alone cannot do, via an explicitly approved local service.

Checked against DeepWiki (`openchamber/openchamber`):
- Guest extensions + SDK (`8.8`): manifest, `contributes`, capabilities, `service`, `panel.mobile`, `statusSection`, theme tokens (`ready.theme.tokens` → `applyHostReady`).
- File Browser (`3.5`): tree, breadcrumbs, search, create/rename/delete, upload/download, editor/preview, git/diff hooks, mobile `MobileFilesSurface` behaviour.
- Mobile UI (`8.3`): `MobileShell`, `MobileFullscreenSurface`, safe-area/keyboard handling, phone vs tablet layout.

## Why Files instead of the built-in browser

OpenChamber already ships a built-in File Browser. It is split across three surfaces in the DeepWiki index:

- `SidebarFilesTree` (+ `sidebarFilesTree/`) — desktop tree, listing, filename search, git marks.
- `FilesView` (+ `views/files/view/`, `views/files/previews/`) — opening, editing, Markdown/HTML/diagram/canvas/artifact previews.
- `MobileFilesSurface` (`apps/MobileFilesSurface.tsx`) — the phone's separate browser-and-editor flow, handing edits to the shared `FilesView`.
- Filesystem API underneath: `packages/web/server/lib/fs/`.

It is a good viewer. Files exists for the moment you need to **finish file work without leaving the session** — large folders, real search, archives, binaries, transfers, git context, chat handoffs — on desktop **and** on a phone.

| Area | Built-in (per DeepWiki context) | Files |
| --- | --- | --- |
| Listing size | 1,000-entry threshold skips **auto**-relist; manual refresh still reads. No hard max stated in the supplied context. | **5,000-entry service listing** (host caps at 2,000). Hidden-file toggle on both paths. |
| Search | Sidebar: filename + `files.searchContents` content search with regex option, match lines open as preview/pinned tab. **Phone: debounced filename search, max 40 results, no content-search mode.** | Filter-as-you-type **plus deep search (Enter)**: name, `path/to/…`, `*`/`?` wildcards, `.*` regex toggle, **content-search toggle via service**. Without the service it filters the loaded folder. Same search on mobile. |
| Upload | Only when the runtime exposes `files.uploadFile`. Desktop drag-drop + picker, one-at-a-time in batches of three, confirm before overwrite. Phone: upload picker when permitted. | Drag-drop + picker. **Text without service, binary with service.** Same flow on mobile. |
| Download | Binary previews expose a download action; **no general-purpose download-everything command shown** in the supplied context. | **Single file or multi-select as `.zip`. Download options… sheet** with Copy text / Attach to chat / Preview fallbacks (panels run sandboxed, so the browser can block the download — the sheet always works). |
| Zip / unzip | **Not specified** in the supplied code context — cannot confirm support. | **First-class: Zip on any selection, Extract here on any archive** — zip, tar.*, 7z, rar, gz/bz2/xz (`unzip`/`tar`/`7z` CLIs when present, else built-in zip reader/writer). **Archives open as tabs** with inside-view listing + filter, text preview for zip entries. |
| Reads | Context-file opening guarded by `MAX_OPEN_FILE_BYTES` / `MAX_OPEN_FILE_LINES`; over-limit files do not open through that route. | Host 2 MB respected; **service `/read` 8 MB, unlimited via `/download`**. Large/binary files go through the service instead of refusing. |
| Editor | `FilesView`: source editing + save, Markdown/HTML preview, diagram/canvas, comments, artifact renderers (images, PDF, audio/video, fonts, tables, Office read-only, binary view + download; SVG/Mermaid/delimited have preview/source toggles). | **Multi-tab editor**: dirty dots, Save / Reload / Close, `Ctrl/Cmd+S`, Tab = 2 spaces, line numbers, word-wrap toggle, find (Enter), language label + line/size count. **Binaries open as tabs** (size, modified, mode, SHA-256 + hex dump) — never a binary dump in the editor. Preview: images incl. **Full size** + Download, SVG/Markdown/HTML/code-highlight, PDF/audio guidance + Download, **inline video with seek/speed/loop** (chunked Blob loads: ≤512 MB desktop, ≤96 MB touch; no MediaSource, so unfragmented MP4s and screen recordings play). |
| Git | Tree rows + folder badges; editor git-change gutter vs baseline, show/revert as ordinary edits. `node_modules` filtered as fallback outside a repo; gitignored hidden unless configured. | **Service-only git, auto-detected per folder, JetBrains-style**: file names follow VCS status, ignored files show in olive — **folders with changes are highlighted too**. Hovering a name explains its status. No colors outside a repo. **Blame gutter** (toggle in editor toolbar, persisted): per-line author + short date, full commit on hover, hidden for word-wrap/previews; shows committed version when buffer is dirty; "No commits yet" when the repo has none. |
| Chat / AI handoff | Extension actions supported by the platform, but the built-in browser itself is not documented as a chat-attach pipeline. | **Session-first**: attach file(s) as real chips (one per file, up to 10; content rides the chip up to 16k as model context; re-attaching replaces the chip; clicking a chip reopens the file). `/fm <path>` attaches the same way. **Ask agent** (`prompt send:true`), **Summarize** (`generate` Small Model). File-row Send-to-chat / Summarize, session action, `+` attach dialog (`dialog` file picker), full-screen page (`page:true`). |
| Surfaces | Sidebar tree + FilesView + phone surface. | **Panel + full-screen page + attach dialog + local service + Work Status section** (`statusSection`, 120px, opens the manager). Project list (`listProjects`), project-switch follow (`onDirectory`), background-shell watch (best effort), clipboard, toasts, `openSurface('terminal')`, unsaved-count rail badge (`setBadge`), tabs + prefs in `host.storage`. |
| Mobile | `MobileFilesSurface`: **one directory at a time**, parent navigation **bounded to the selected root**, refresh, upload, filename search, row actions, long-press actions incl. Copy path + extension actions; edits hand off to `FilesView`. No bottom-sheet/filter-chips/editor-tabs story documented for it. Tablet: one- vs two-panel based on room; phones render dialogs as bottom sheets. | **Mobile is a first-class target, not a cut-down view** (see below). `panel.mobile:true`, `page mobile`, fullscreen single-column, folder drawer, bottom-sheet menus, safe-area `insets`, `keyboard` padding, coarse-pointer CSS. **Every desktop operation is reachable on a phone.** |

## What you get

**Browse**
- Project ⇄ Home (`~/**`) toggle, breadcrumbs + ↑, back/forward history, refresh
- Go to path (⋯ View & options → Go to path, or click the current breadcrumb, or `Ctrl/Cmd+L`): relative or absolute path (`../x`, `~/notes`, `/a/b`); folders navigate, files open
- Per-project folder memory: each project reopens the folder you last had open there; switching projects never carries the previous project's path
- Expandable folder tree (lazy), favorites ★, recent files, disk-usage summary
- List + grid views, sort by name/size/modified/type, show-hidden, touch-sized rows; folders show their recursive size plus immediate file/folder counts (fetched in parallel with the listing, each paints as it lands)
- Filter-as-you-type + deep search (Enter): name, `path/to/…` with `*`/`?` wildcards, `.*` regex toggle, content-search toggle (service). Without the service it filters the loaded folder.
- 5000-entry service listing (host caps at 2000), hidden-file toggle
- Git status colors (service-only, auto-detected per folder, JetBrains-style, toggleable in View & options): names follow VCS status, ignored files show in muted grey — folders with changes are highlighted too. No colors outside a repo.

**Manage (service = full, no-service = read/edit fallback)**
- New file / folder, rename, duplicate, copy / cut / paste, move-to dialog
- Delete with confirm (refuses `/` and `~` by design)
- Upload (drag-drop + picker, text without service / binary with service)
- Download single file or multi-select as `.zip`; **Download options…** sheet (panels run sandboxed, so the browser can block the download — the sheet gives Copy text / Attach to chat / Preview fallbacks that always work)
- Zip / unzip: **Zip** on any selection (selection bar, `⋯` menu, right-click), **Extract here** on any archive — zip, tar.*, 7z, rar, gz/bz2/xz (`unzip`/`tar`/`7z` CLIs when present, else the built-in zip reader/writer)
- Properties: kind / size / modified / mode + copy-path / attach / summarize shortcuts (folders show recursive size + contents, with a note when too large to scan fully)
- Copy path / name, ★ favorite folders, clear selection, select-all

**Edit**
- Multi-tab editor, dirty dots, Save / Reload / Close, `Ctrl/Cmd+S`, Tab = 2 spaces
- Open files belong to their project: a project switch closes the previous project's tabs; unsaved edits are written first (a failed save keeps its tab open with an error), Home tabs stay
- Line numbers, word-wrap toggle, find (Enter), language label + line/size count
- Git blame gutter (service-only, toggle in the editor toolbar, persisted, outside a repo the gutter stays empty): per-line author + short date, full commit on hover, hidden for word-wrap and previews; shows the committed version when the buffer is dirty; needs at least one commit in the repo ("No commits yet" otherwise)
- Preview: images incl. **Full size** (browser panel) + Download, SVG/Markdown/HTML/code-highlight, PDF/audio guidance + Download, inline video player with seek/speed/loop
- **Archives open as tabs**: inside-view file listing with filter, text preview for zip entries, **Extract here** for any supported format — never a binary dump
- **Binaries open as tabs** with an info view: size, modified, mode, SHA-256 + hex dump of the first bytes
- Busy feedback everywhere: top loading bar, list skeletons, search spinner, modal buttons disable with a spinner label while an op runs (no double-submits)
- Unsaved-count rail badge (`setBadge`), tabs + prefs in `host.storage`
- 2 MB host read limit respected; large/binary files go through the service

**OpenChamber advanced**
- `files` + `filesystem (~/**)` capabilities, `prompt`, `sessions`, `model`, `shells`
- Attach file(s) to chat as real chips (one per file, up to 10): file content rides the chip as model context, re-attaching replaces the chip, clicking a chip reopens the file. `/fm <path>` attaches the same way. Ask agent (`prompt send:true`), Summarize (`generate` Small Model).
- File-row actions (Send to chat / Summarize), session action, `+` attach dialog (surface `dialog` renders a file picker), full-screen page (`page:true`)
- Work Status section (`statusSection`, 120px, opens the manager)
- Project list (`listProjects`), project-switch follow (`onDirectory`), background-shell watch (best effort), clipboard, toasts, `openSurface('terminal')`
- Theme: `applyHostReady` on every `onReady`, CSS vars `--oc-bg/--oc-fg/--oc-primary…`, `--oc-syntax-*`, light/dark auto, interface-font sizing
- Locales: `en` baseline + `ar de es fr he ja ko nl pl pt-BR tr uk zh-CN zh-TW` (missing keys fall back to `en`; `check:i18n` enforces parity)

## Mobile: the same manager, thumb-first

The built-in phone surface is a compact, root-bounded single-directory browser (list, parent-up, refresh, upload, filename search, long-press row actions) that hands editing off. Files keeps **the whole workflow** on a phone:

- **Fullscreen single column** (`panel.mobile:true`, `page mobile`): header → file list → footer; everything else is a layer (drawer, sheet, editor). No wide-layout assumptions.
- **Thumb reach**: floating **New** button (file / folder / upload), floating selection bar (Get, Zip, Extract, Copy, Cut, Move, Rename, Attach, All, Delete, Paste), tap tile / long-press to select, tap row to open, `⋯` + right-click menus, always-visible kebab on touch, 44px rows (≥40px control targets), 16px inputs so iOS never focus-zooms.
- **Layers, not panes**: folders open as a left drawer (favorites, tree, recent files); actions as **bottom sheets**; editor as a full-pane view with back button and tab chips; "N files open" in the footer returns to it. Below ~720px panel width there is one pane (list *or* editor, with back affordance).
- **Phone-safe shell**: safe-area `insets`, `keyboard` padding, `100dvh` / `-webkit-fill-available` viewport handling, coarse-pointer CSS, list bottom clearance so the FAB never covers a row or kebab.
- **No mobile-only ceilings**: deep search (wildcards, regex, content via service), 5000-entry listings, zip/unzip, multi-select zip download with fallbacks, archive tabs, binary info tabs, video chunked playback, git colors + blame, attach-to-chat / summarize / ask-agent — all reachable on mobile. On mobile the panel uses the server's service.
- **Wide is progressive enhancement**: at ≥720px the same code adds a folder rail, sortable table, side-by-side editor (editor keeps ≥55%), anchored dropdown/popovers instead of sheets/FAB. Compact-first never breaks.

## Layout (v1.1)

Redesigned compact-first: OpenChamber loads the panel as a narrow **sidebar** on desktop and as a **fullscreen** interface on mobile, so the UI is a single column with layers on top.

- Header: Project/Home switch, search (with regex + content toggles), back/forward/up + breadcrumbs
- Files: list or grid; tap the icon tile (or long-press) to select, tap the row to open, `⋯` for actions
- Floating **New** button (file / folder / upload) and a floating selection bar (Get, Zip, Extract, Copy, Cut, Move, Rename, Attach, All, Delete, Paste)
- Folders drawer (favorites, tree, recent files); View & options (Go to path, show-hidden, git colors, select-all, folder properties, projects, terminal)
- Editor opens as a full-pane view with tab chips; “N files open” in the footer returns to it
- Full-screen page surface (≥ 720 px) adds a folder rail, sortable table and a side-by-side editor

## Install

Folder (dev):
1. `bun install && bun run build`
2. OpenChamber → Settings → Extensions → paste absolute folder path → Add
3. Approve: *Read and write project files*, *`~/**`*, *local service*

Git/zip installs run from a copy — ship the built `panel/main.js`, `service/main.js`, `status/main.js` (already committed). Bump `version` to ship an update.

## Releasing

Push a version tag and CI does the rest (`.github/workflows/release.yml`): it runs the full `bun run verify` gate on the tagged commit, builds `file-manager-pro-<version>.zip`, and publishes it to GitHub Releases.

```bash
git tag v1.0.0 && git push origin v1.0.0
```

To re-run for an existing tag: Actions → Release → Run workflow → enter the tag.

## Layout

```
package.json            manifest (panel+page+attach+service+statusSection+actions+commands)
icon.svg
panel/index.html        theme + mobile CSS, #root + main.js
panel/main.ts → main.js full manager (IIFE, SDK bundled)
service/main.ts → main.js Node loopback: /health /list /stat /read /download
                    /file-info /archive-list /archive-read /mkdir /write /upload
                    /rename /copy /delete /search /disk /dir-sizes /zip /zip-download
                    /unzip /extract /git-root /git-status /git-blame
                    (read-only git via git CLI)
status/index.html + status/main.ts → main.js Work Status section
```

No CDN, no runtime compile: sandbox loads only package files; `fetch` is unused except `host.request`-style `serviceRequest`.

## Security

The panel is sandboxed (host file APIs only). The service runs with your user rights (full FS) — the approval dialog says so. Delete refuses `/` and `$HOME`; `..` is normalized; search skips `.git`/`node_modules`; zip/download cap at 64 MiB per `serviceRequest`.

## Limits

- Never schedule `render()` from inside a render pass (e.g. `promise.then(render)` in a builder). While the promise is pending that becomes an endless microtask render loop that starves the event loop and freezes the browser. Async loaders repaint themselves once they settle (`ensureTreeKids` is the reference implementation).
- Host text reads 2 MB; service reads 8 MB (`/read`), unlimited via `/download`.
- Every wait is time-boxed (host calls ~25s, service 60s, big ops up to 5 min): a hung call ends in an error with Retry, never a forever-spinner.
- Rapid taps are raced: only the latest open paints.
- No host push events — open files and the visible folder poll quietly (2.5s / 4s); Refresh is the manual fallback.
- Host storage is global to the extension, so the current folder is stored under a per-project key (`cwd.project:<directory>`) and only restored inside that project; the `ready`/`directory` context is authoritative and re-checked on every handshake.
- Extract needs a server CLI for that format (`unzip` for zips, `tar` for tarballs, `7z` for 7z/rar); zip listing falls back to a built-in reader when `unzip` is missing.
- Image previews use one base64 call (≤5 MB); videos load in 4 MB slices into a Blob (≤512 MB desktop, ≤96 MB touch). MediaSource streaming is not used: it rejects the unfragmented MP4 that downloads and screen recordings normally are.
- VS Code does not load extensions; mobile uses the server's service.
