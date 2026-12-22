// EditorPane: dispatches the viewer area — opening skeleton, archive viewer,
// binary viewer, or the text editor (toolbar + conflict banner + editor/preview).
import { defineComponent, h, computed, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { Icon, IconButton } from "./controls";
import { OpeningPane } from "./EditorHead";
import { Dock } from "./Dock";
import { ArchiveViewer } from "./ArchiveViewer";
import { BinaryViewer } from "./BinaryViewer";
import { CodeEditor } from "./CodeEditor";
import { PreviewPane } from "./PreviewPane";
import { Toasts } from "./Toasts";
import { store as S } from "../state";
import type { Tab } from "../types";
import { base } from "../paths";
import { saveTab, closeTab, setAutoSave, askTools, pressAnchor } from "../tabs";
import { uRead, uStat, toast, storeSet, ensureBlame, dismissPanelToast, copyText } from "../api";
import { doDownload, copyDownloadLink } from "../ops";
import { errMsg } from "../util";
import { t as tx } from "../i18n";

// Least-used view toggles, shared by the toolbar and the narrow-pane overflow
// menu so both render the same controls. Grouped: preview/wrap (view),
// find (search), auto-save/blame (persistence/awareness).
export function editorToggles(tab: Tab): VNodeChild[] {
  return [
    tab.readOnly ? null : h(IconButton, {
      key: "ed-preview",
      icon: "eye", title: tab.preview ? tx("editor.previewOn") : tx("editor.preview"),
      pressed: tab.preview, cls: "opt",
      onPress: () => { tab.preview = !tab.preview; },
    }),
    tab.readOnly ? null : h(IconButton, {
      key: "ed-wrap",
      icon: "wrap", title: tx("editor.wordWrap"), pressed: tab.wrap, cls: "opt",
      onPress: () => { tab.wrap = !tab.wrap; },
    }),
    tab.readOnly ? null : h(IconButton, {
      key: "ed-find",
      icon: "search", title: `${tx("editor.find")  } (Ctrl/Cmd+F)`, pressed: S.findOpen, cls: "opt",
      onPress: () => { S.findOpen = !S.findOpen; if (S.findOpen) setTimeout(() => (document.getElementById("fm-find") as HTMLInputElement | null)?.focus(), 30); },
    }),
    h(IconButton, {
      key: "ed-autosave",
      icon: "clock", title: S.autoSave ? tx("editor.autoSaveOn") : tx("editor.autoSaveOff"), pressed: S.autoSave, cls: "opt",
      onPress: () => { setAutoSave(!S.autoSave); },
    }),
    S.serviceOk ? h(IconButton, {
      key: "ed-blame",
      icon: "blame",
      title: S.gitBlameOn ? tx("editor.blameOn") : tx("editor.blameOff"),
      pressed: S.gitBlameOn, cls: "opt",
      onPress: () => {
        S.gitBlameOn = !S.gitBlameOn;
        storeSet("gitBlame", S.gitBlameOn);
        if (S.gitBlameOn) ensureBlame(tab.path, tab.mtime);
      },
    }) : null,
  ];
}

export const EditorPane = defineComponent({
  name: "EditorPane",
  setup() {
    injectCss("fm-edtools", `
.fm-edtools { flex: none; display: flex; align-items: center; gap: 2px; padding: 2px 6px 4px; border-bottom: 1px solid var(--fm-border); overflow-x: auto; scrollbar-width: none; }
.fm-edtools::-webkit-scrollbar { display: none; }
.fm-edtools .fm-tsep { width: 1px; align-self: stretch; background: var(--fm-border); margin: 5px 3px; flex: none; }
.fm-edtools .fm-tools-more { display: none; }
.fm-editor { container-type: inline-size; }
/* narrow pane: view toggles collapse into the overflow menu, file + nav stay */
@container (max-width: 400px) {
  .fm-edtools > .opt, .fm-edtools > .fm-tsep.opt { display: none; }
  .fm-edtools > .fm-tools-more { display: inline-flex; }
}
.fm-path { flex: 1 1 auto; min-width: 0; height: 32px; display: flex; align-items: center; padding: 0 8px; border-radius: 6px; color: var(--fm-muted); font-family: var(--fm-mono); font-size: 12px; }
.fm-path:hover { background: var(--fm-fill-hover); color: var(--fm-fg); }
.fm-path-t { flex: 1; min-width: 0; text-align: left; white-space: nowrap; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.fm-path-t::-webkit-scrollbar { display: none; }
.fm-save { width: 32px; height: 32px; padding: 0; border-radius: 10px; background: var(--fm-accent); color: var(--fm-on-accent); display: inline-flex; align-items: center; justify-content: center; flex: none; }
.fm-save:disabled { background: var(--fm-fill); color: var(--fm-muted); }
.fm-editor { position: relative; display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--fm-bg); }
.fm-main.vsplit .fm-editor { position: relative; inset: auto; z-index: auto; animation: none; flex: 1 1 auto; min-width: 0; border-left: 0; border-right: 1px solid var(--fm-border); }
/* Compact overlay: full-app takeover, never a vertical stack. The stronger
   selector wins over the vsplit rule when both match (desktop form-factor in
   a narrow window). .fm-main is static in compact (see fm-app css) so inset:0
   positions against .fm-app and covers header/footer too. */
.fm-app[data-mode="compact"] .fm-main .fm-editor { position: absolute; inset: 0; z-index: 20; animation: fm-fade .12s ease-out; border-right: 0; }
.fm-editor-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
`);
    const t = computed(() => (S.activeTab ? S.tabs.get(S.activeTab) ?? null : null));
    const side = () => S.wide || S.deskSide;
    const reload = async (path: string) => {
      try {
        const c = await uRead(path);
        const tt = S.tabs.get(path);
        if (!tt) return;
        if (tt.kind !== "text") return;
        tt.content = c; tt.saved = c; tt.dirty = false; tt.conflict = false;
        try { const st = await uStat(path); if (st.kind !== "missing") { tt.mtime = st.mtime; tt.size = st.size; } } catch { /* keep the reloaded content */ }
        toast("info", tx("editor.reloaded"));
      } catch (e: unknown) { toast("error", errMsg(e, 160)); }
    };
    const conflictReload = async (path: string) => {
      try {
        const c = await uRead(path);
        if (c.includes("\0")) { toast("error", tx("editor.stillBinary")); return; }
        const tt = S.tabs.get(path);
        if (!tt) return;
        tt.content = c; tt.saved = c; tt.dirty = false; tt.conflict = false;
        try { const st = await uStat(path); if (st.kind !== "missing") { tt.mtime = st.mtime; tt.size = st.size; } } catch { /* keep the reloaded content */ }
      } catch (e: unknown) { toast("error", tx("editor.reloadFailed", { msg: errMsg(e, 140) })); }
    };
    return () => {
      if (S.opening) {
        // Loading keeps the tab strip mounted: only the body shows the skeleton.
        const openingTabs = S.tabs.size ? h(Dock, { key: "tabs" }) : null;
        return h("section", { class: "fm-editor" }, [openingTabs, h(OpeningPane, { path: S.opening, onBack: () => { S.opening = null; } })]);
      }
      const tab = t.value;
      if (!tab) return h("section", { class: "fm-editor" });
      // open-file tabs live at the top of the editor pane only
      const tabBar = S.tabs.size ? h(Dock, { key: "tabs" }) : null;
      if (tab.kind === "archive") {
        return h("section", { class: "fm-editor" }, [tabBar, h(ArchiveViewer, { path: tab.path, onBack: () => { S.editorOpen = false; } })]);
      }
      if (tab.kind === "binary") {
        return h("section", { class: "fm-editor" }, [tabBar, h(BinaryViewer, { path: tab.path, onBack: () => { S.editorOpen = false; } })]);
      }
      const sep = (key: string, opt = false) => h("div", { class: `fm-tsep${  opt ? " opt" : ""}`, key });
      const bar = h("div", { class: "fm-edtools", key: "tools" }, [
        h(IconButton, {
          icon: side() ? "chevright" : "back",
          title: side() ? tx("editor.hideEditor") : tx("editor.backToFiles"),
          onPress: () => { S.editorOpen = false; },
        }),
        h(IconButton, { icon: "refresh", title: tx("editor.reload"), onPress: () => { void reload(tab.path); } }),
        sep("s1"),
        ...editorToggles(tab),
        h(IconButton, {
          icon: "moreh", title: tx("viewer.moreOptions"), cls: "fm-tools-more",
          onPress: (e: Event) => { askTools(pressAnchor(e)); },
        }),
        sep("s2"),
        // Full path, horizontally scrollable when long; clicking copies it.
        h("button", {
          key: "path", class: "fm-path", title: tab.path, "aria-label": tx("ctx.copyPath"),
          onClick: () => { copyText(tab.path); },
        }, [h("span", { class: "fm-path-t" }, tab.path)]),
        h(IconButton, {
          key: "download", icon: "download", title: tx("viewer.download"), disabled: S.busy.has("download"),
          onPress: () => { void doDownload([tab.path]); },
        }),
        h(IconButton, {
          key: "copy-link", icon: "link", title: tx("ctx.copyDownloadLinkHint"), disabled: S.busy.has("download"),
          onPress: () => { void copyDownloadLink([tab.path]); },
        }),
        !S.autoSave && !tab.readOnly ? h("button", {
          class: "fm-save", title: tx("editor.save"), "aria-label": tx("editor.save"), disabled: !tab.dirty,
          onClick: () => { void saveTab(tab.path); },
        }, [h(Icon, { name: "save" })]) : null,
        h(IconButton, { icon: "x", title: tx("editor.closeFile"), onPress: () => { closeTab(tab.path); } }),
      ]);
      const kids: VNodeChild[] = [tabBar, bar];
      if (tab.conflict) {
        kids.push(h("div", { class: "fm-note warn", key: "conflict", style: { margin: "6px 8px 0" } }, [
          h(Icon, { name: "warn" }),
          h("span", tx("editor.conflict", { name: base(tab.path) })),
          h("span", { style: { display: "inline-flex", gap: "6px", flex: "none" } }, [
            h("button", {
              textContent: tx("editor.reloadBtn"),
              style: { height: "26px", padding: "0 10px", borderRadius: "6px", background: "var(--fm-accent)", color: "var(--fm-on-accent)", fontWeight: "650", fontSize: "12px" },
              onClick: () => conflictReload(tab.path),
            }),
            h("button", {
              textContent: tx("editor.keepMine"),
              style: { height: "26px", padding: "0 10px", borderRadius: "6px", background: "var(--fm-fill-hover)", fontWeight: "600", fontSize: "12px" },
              onClick: () => { tab.conflict = false; },
            }),
          ]),
        ]));
      }
      if (tab.preview) kids.push(h(PreviewPane, { tab, key: `prev-${  tab.path}` }));
      else {
        if (S.gitBlameOn && S.serviceOk && tab.dirty) {
          kids.push(h("div", { class: "fm-hint", key: "blamehint", style: { padding: "4px 12px 0" } }, tx("editor.blameHint")));
        }
        kids.push(h(CodeEditor, { tab, key: `code-${  tab.path}` }));
      }
      kids.push(h(Toasts, { key: "toasts", items: S.toasts, onDismiss: (id: number) => { dismissPanelToast(id); } }));
      return h("section", { class: "fm-editor" }, kids);
    };
  },
});
