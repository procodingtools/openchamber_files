# Changelog — Files Pro

All notable changes to Files Pro. The newest release is at the top.

## v1.2.2 — Downloads that just work, symlink badges, copyable paths

**Downloads, fixed for real**
- Single files, folders, and multi-select downloads now open through the host's own file route instead of trying (and often silently failing) inside the sandboxed panel. It works the same on desktop and on the phone PWA.
- Downloads opened outside the app previously could hit a sign-in error ("401", and worse, clear your session). Files Pro now gets a fresh, short-lived (about 60 seconds) download token first, so the file opens cleanly in any browser tab.
- Folders and multi-selects are zipped on the server into a temporary file, downloaded, and cleaned up automatically after a few minutes.
- New **Copy download link** action (right-click menu, editor toolbar, and viewer header). It puts a link on your clipboard that works in any browser — handy for sending a file to your phone. Links expire after about a minute on purpose; copy again for a fresh one.
- The old **Download options…** sheet is gone. Downloads either work, or you get a clear error message instead of a menu of workarounds.

**Symlinks are now recognisable**
- Linked files and folders show a small link badge on their icon in list, grid, table, and folder-tree views.
- Links now show the right icon for what they point to (folder, image, archive…) instead of a generic one — including broken links, which are clearly marked.
- Opening a linked folder found through deep search now navigates into it correctly.
- Table view now uses the proper file-type icons everywhere it previously showed a plain folder/file icon.

**Paths you can actually use**
- The editor and viewer headers now show the file's full path. Click it to copy the path to your clipboard.
- Long file names and paths scroll sideways instead of being cut off with "…".
- Download and Copy-link buttons now live in one consistent header everywhere (editor, binary, archive and preview views), replacing the scattered Download buttons each view used to have.
- The Save button is icon-only now, freeing up room for the path (it keeps its tooltip and shortcut).

**Under the hood**
- Two small new internal helpers support the above: one that resolves your home folder (so `~/…` downloads work), and one that mints the short-lived download tokens safely.
- All 15 languages updated for the new and removed labels.
- README refreshed to match the new download flow.

## v1.1.0
- Deep search: typing a path-like query such as `public/*.png` automatically runs a deep content/filename search instead of only filtering the current folder.

## v1.0.1
- HTML preview now works for files that rely on JavaScript to render.

## v1.0.0
- First public release: a complete file manager for OpenChamber — browse, edit, search, zip/unzip, upload/download, git status/blame, with project/home roots, mobile layout, and theme support. Includes the automated release workflow (verify + production zip + GitHub Release) used for this and later releases.
