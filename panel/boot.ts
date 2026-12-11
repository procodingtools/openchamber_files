// Boot: host wiring, persisted prefs, global keys, drag-drop, resize (ported
// from main.ts boot()/applyInsets()).
import {
  isGuestAttachItem,
  isGuestLinkItem,
  type HostReadyContext,
} from "@openchamber/sdk";
import { applyHostReady } from "@openchamber/sdk/ui";
import { watch } from "vue";
import { checkService, host, loadAutoSave, storeGet, toast, uRead, asNumber, asRecord, asString } from "./api";
import { cwdAbs, dirOf, join, norm } from "./paths";
import { isStringArray } from "./util";
import { store as S, cwdReady, setCwdReady } from "./state";
import { adoptProjectChange, navTo, openAncestors, pushHist, refresh, savedProjectCwd } from "./nav";
import { attachFile, summarizeFile, doUpload, fileChip } from "./ops";
import { openFile, startExternalWatcher, checkExternalChanges, syncAutoSave, saveTab, askModal, closeModal, persistTabsFor, restoreProjectTabs, tabsSwitching } from "./tabs";
import { startBrowserWatcher, pokeBrowser } from "./watch";
import { closeCtx } from "./ctx";
import { setLocale, t } from "./i18n";

// Device info arrives unvalidated from older hosts, so read it defensively:
// only numbers participate, everything else falls back to zero.
function applyInsets(dev: { keyboard?: unknown; insets?: unknown } | null | undefined) {
  const kb = typeof dev?.keyboard === "number" ? dev.keyboard : 0;
  const bottom = asNumber(asRecord(dev?.insets)?.bottom) ?? 0;
  const px = (kb > 0 ? kb : bottom) || 0;
  document.body.style.setProperty("--fm-pb", `${px  }px`);
}
export function computeWide(): boolean { return S.surface !== "dialog" && window.innerWidth >= 600; }

export async function boot() {
  let resolveReady: (() => void) | null = null;
  const firstReady = new Promise<void>((resolve) => { resolveReady = () => { resolve(); }; });
  host.onReady((c: HostReadyContext) => {
    try { applyHostReady(c, document.documentElement); } catch { /* older host without theme tokens */ }
    // Hosts on older SDKs send fewer fields than the current context type, so
    // the historically-optional reads go through a partial view instead of the
    // required-typed fields.
    const p = c as unknown as Partial<HostReadyContext>;
    const mode = p.theme?.mode;
    document.body.dataset.theme = typeof mode === "string" ? mode : "";
    const dir = c.directory ?? null;
    const sess = c.session ? c.session.id : null;
    const changed = cwdReady && (dir !== S.projectDir || sess !== S.sessionId);
    const oldDir = S.projectDir;
    S.projectDir = dir;
    S.sessionId = sess;
    S.sessionTitle = c.session ? c.session.title : "";
    S.surface = p.surface ?? "panel";
    try { setLocale(typeof p.locale === "string" ? p.locale : null); } catch { /* keep the default locale */ }
    S.serviceBytes = c.features?.serviceBytes === true;
    S.deskSide = c.device?.formFactor === "desktop";
    applyInsets(c.device);
    S.wide = computeWide();
    if (resolveReady) { resolveReady(); resolveReady = null; }
    // First ready: boot resolves the remembered folder first, so the frame's
    // first painted path is the saved one and the project root never flashes.
    if (changed) void adoptProjectChange(dir, oldDir);
  });
  host.onDirectory((dir: string | null) => {
    const next = dir ?? null;
    if (next === S.projectDir) return;
    const oldDir = S.projectDir;
    S.projectDir = next;
    if (cwdReady) void adoptProjectChange(next, oldDir);
  });
  host.onItem((item) => {
    if (!item) return;
    if (item.kind === "file" && item.path) {
      S.rootSel = item.path.startsWith("~") ? "home" : "project";
      void navTo(dirOf(item.path)).then(() => openFile(item.path)).catch(() => undefined);
    }
    else if (item.kind === "file" && item.action === "fm-attach") void attachFile(item.path);
    else if (item.kind === "file" && item.action === "fm-summarize") void summarizeFile(item.path);
    else if (item.kind === "session" && item.action === "fm-ask") {
      void host.prompt({ text: t("op.askSessionSummary") }).catch(() => undefined);
    } else if (isGuestAttachItem(item) && item.providerId === "file-manager-pro") {
      // our own file chip was clicked: reopen the file it names
      const chipPath = asString(asRecord(item.data)?.path);
      if (!chipPath) return;
      S.rootSel = chipPath.startsWith("~") ? "home" : "project";
      void navTo(dirOf(chipPath)).then(() => openFile(chipPath)).catch(() => undefined);
    } else if (isGuestLinkItem(item)) {
      toast("info", t("op.linkPrefix", { text: (item.identifier || item.url || "").slice(0, 120) }));
    }
  });
  host.onResolve(async ({ command, args }) => {
    if (command !== "fm") return null;
    const q = args.trim();
    if (!q) return null;
    const p = q.startsWith("/") || q.startsWith("~") ? q : join(cwdAbs(), q);
    try {
      const { canAttachSync, ATTACH_MAX_CHARS } = await import("./canAttach");
      if (!canAttachSync(p, {}).ok) return null;
      const c = await uRead(p);
      if (!c || c.includes("\0")) return null;
      if (c.length > ATTACH_MAX_CHARS) return null;
      return fileChip(p, c);
    } catch { return null; }
  });

  // persisted prefs — all in parallel so one slow read can't stall startup
  const [showHidden, sortKey, sortDir, view, searchRegex, searchContent, favorites, recent, treeW, splitW, root, homeCwd, dismissedLimited, autoSave, gitBlame, gitColors] = await Promise.all([
    storeGet("showHidden", false), storeGet("sortKey", "name"), storeGet("sortDir", 1),
    storeGet("view", "list"), storeGet("searchRegex", false), storeGet("searchContent", false),
    storeGet("favorites", []), storeGet("recent", []), storeGet("treeWidth", ""), storeGet("splitW", ""),
    storeGet("root", "project"), storeGet("cwd.home", ""), storeGet("dismissedLimited", false),
    loadAutoSave(false), storeGet("gitBlame", false), storeGet("gitColors", true),
  ]);
  S.showHidden = showHidden;
  S.sortKey = sortKey === "size" || sortKey === "mtime" || sortKey === "type" ? sortKey : "name";
  S.sortDir = sortDir === -1 ? -1 : 1;
  S.view = view === "grid" ? "grid" : "list";
  S.searchRegex = searchRegex;
  S.searchContent = searchContent;
  S.favorites = isStringArray(favorites) ? favorites : [];
  S.recent = isStringArray(recent) ? recent : [];
  S.treeW = treeW;
  S.splitW = splitW;
  S.dismissedLimited = dismissedLimited;
  S.autoSave = autoSave;
  S.gitBlameOn = gitBlame;
  S.gitColorsOn = gitColors;
  S.rootSel = root === "home" ? "home" : "project";

  // Resolve the initial folder only after the host said which project this
  // frame belongs to: a saved folder is restored from that project's own key
  // and only when it still lives inside the project. This is what stops a
  // project switch from painting the previous project's files.
  if (!S.projectDir) {
    await Promise.race([firstReady, new Promise<void>((resolve) => setTimeout(resolve, 4000))]);
  }
  if (S.rootSel === "home") {
    S.cwd = homeCwd && norm(homeCwd).startsWith("~") ? norm(homeCwd) : "~";
    // heal persisted values mangled by the old path bug ("~projects" instead
    // of "~/projects"): a home cwd must be "~" or "~/…"
    if (S.cwd !== "~" && !S.cwd.startsWith("~/")) S.cwd = "~";
  } else {
    // the host may report a project change while the saved folder is loading:
    // never end boot with a folder belonging to another project
    let dir = S.projectDir;
    S.cwd = await savedProjectCwd(dir);
    if (S.projectDir !== dir) {
      dir = S.projectDir;
      S.cwd = await savedProjectCwd(dir);
    }
    if (S.projectDir !== dir) S.cwd = S.projectDir ?? "~";
  }
  if (!S.cwd) S.cwd = S.rootSel === "home" ? "~" : (S.projectDir ?? "~");
  setCwdReady(true);
  S.history = []; S.hIndex = -1;
  pushHist(S.cwd);

  // global keys
  document.addEventListener("keydown", (e: KeyboardEvent) => {
    const tag = document.activeElement?.tagName;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && S.activeTab) { e.preventDefault(); void saveTab(S.activeTab); }
    // Ctrl/Cmd+F opens the editor find bar (text tabs only). The keydown from
    // the editor textarea bubbles up here, so one handler covers both the
    // typing case and toolbar/preview focus. Selection pre-fills the query,
    // mirroring native editor behavior.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f" && S.editorOpen && S.activeTab && !S.modal) {
      const tab = S.tabs.get(S.activeTab);
      if (tab?.kind === "text") {
        e.preventDefault();
        const ae = document.activeElement;
        if (ae?.id !== "fm-find" && ae?.id !== "fm-replace") {
          try {
            const ta = document.querySelector<HTMLTextAreaElement>("textarea.fm-code");
            if (ta) {
              const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
              if (sel && sel.length <= 200) S.findQ = sel;
            }
          } catch { /* selection unavailable on a detached textarea */ }
        }
        S.findOpen = true;
        S.findHiOn = true;
        setTimeout(() => {
          const el = document.getElementById("fm-find") as HTMLInputElement | null;
          if (el) { el.focus(); el.select(); }
        }, 30);
      }
    }
    // Ctrl/Cmd+L edits the breadcrumb path inline (same goto as the old
    // options sheet had). Skipped while typing in any field.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "l" && !S.modal && tag !== "INPUT" && tag !== "TEXTAREA") {
      e.preventDefault();
      S.crumbEdit = true;
      setTimeout(() => {
        const el = document.getElementById("fm-crumb-input") as HTMLInputElement | null;
        if (el) { el.focus(); el.select(); }
      }, 30);
    }
    if (e.key === "Escape") {
      if (S.drop) S.drop = null;
      else if (S.ctx) closeCtx();
      else if (S.modal) closeModal();
      else if (S.drawer) S.drawer = false;
      else if (S.selection.size && tag !== "INPUT" && tag !== "TEXTAREA") S.selection.clear();
    }
    if (e.key === "Delete" && S.selection.size && tag !== "INPUT" && tag !== "TEXTAREA") {
      askModal({ kind: "delete", paths: [...S.selection] });
    }
  });
  // drag-drop upload — the overlay must never stick when a file drag only
  // passes over this frame (e.g. en route to the main composer, which lives
  // outside this iframe and so never sends this document a drop). A plain
  // depth counter wedges in that case: child enter/leave events unbalance it
  // and the matching leave/drop may land outside the frame entirely.
  let dragTimer: number | undefined;
  const clearDrag = () => {
    if (dragTimer) { clearTimeout(dragTimer); dragTimer = undefined; }
    document.body.classList.remove("dragging");
  };
  const armDragTimer = () => {
    if (dragTimer) clearTimeout(dragTimer);
    // dragover fires continuously while the pointer is over this frame; when
    // it stops, the drag left (or ended) elsewhere — release the overlay.
    dragTimer = window.setTimeout(clearDrag, 180);
  };
  document.addEventListener("dragenter", (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    document.body.classList.add("dragging");
    armDragTimer();
  });
  document.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (document.body.classList.contains("dragging")) armDragTimer();
  });
  document.addEventListener("dragleave", (e) => {
    const to = e.relatedTarget as Node | null;
    // moving between children keeps the overlay; leaving the document clears it
    if (!to || !document.documentElement.contains(to)) clearDrag();
  });
  document.addEventListener("drop", (e) => {
    const files = e.dataTransfer?.files.length ? e.dataTransfer.files : null;
    clearDrag();
    if (files) { e.preventDefault(); void doUpload(files); }
  });
  document.addEventListener("dragend", clearDrag);
  window.addEventListener("blur", clearDrag);
  window.addEventListener("resize", () => {
    S.wide = computeWide();
  });
  // returning to this panel picks up auto-save changes made in another project,
  // external edits (an agent) made while we were away, and folder/git changes
  const resync = () => { if (document.visibilityState !== "hidden") { void syncAutoSave(); void checkExternalChanges(false); pokeBrowser(); } };
  window.addEventListener("focus", resync);
  document.addEventListener("visibilitychange", resync);
  if (!S.cwd) { S.cwd = S.rootSel === "home" ? "~" : (S.projectDir ?? "~"); pushHist(S.cwd); }
  openAncestors(cwdAbs());
  startExternalWatcher();
  startBrowserWatcher();
  // list immediately (host API) while the service check runs in parallel —
  // no premature empty-state paint, and no waiting on the service to see files
  await Promise.all([refresh(), checkService()]);
  if (S.serviceOk) await refresh(true); // quiet upgrade: service enriches sizes/mtimes

  // Open tabs are memorized per project (docs: "tabs + prefs in
  // host.storage"). Project files live under `tabs.project:<dir>`, home files
  // under global `tabs.home`; the legacy global `tabs` key migrates split on
  // first read. Dialog/status frames never own the editor.
  let tabSaveT: ReturnType<typeof setTimeout> | null = null;
  const saveTabs = () => {
    if (tabsSwitching) return; // a switch is reconciling: it persists itself
    if (tabSaveT) clearTimeout(tabSaveT);
    tabSaveT = setTimeout(() => { persistTabsFor(S.projectDir); }, 450);
  };
  watch(() => [S.tabs.size, S.activeTab, [...S.tabs.keys()].join("\n")], saveTabs);
  if (S.surface !== "dialog" && S.surface !== "status") {
    await restoreProjectTabs(S.projectDir);
  }
}
