// App: the root component — app shell, header, tree/split/file area, dock,
// footer, floating bars, drawer, sheets and popups.
import { defineComponent, h, computed, type CSSProperties, type VNode, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { IconButton } from "./controls";
import { RootSeg, SearchPill, NavCrumbs, NoteBar } from "./header";
import { FileList } from "./FileList";
import { ActionBar, Fab, FooterBar, Loadbar } from "./bars";
import { TreeDrawer } from "./TreeDrawer";
import { EditorPane } from "./EditorPane";
import { Sheet } from "./Sheet";
import { CtxPopup, DropMenu } from "./CtxPopup";
import { store as S } from "../state";
import { host, storeSet } from "../api";import { cwdAbs, displayPath } from "../paths";
import { refresh } from "../nav";
import { askModal, pressAnchor } from "../tabs";
import { t } from "../i18n";

export const App = defineComponent({
  name: "App",
  setup() {
    injectCss("fm-app", `
.fm-app { position: relative; height: 100%; display: flex; flex-direction: column; min-height: 0; overflow: hidden; container-type: inline-size; container-name: fmapp; }
.fm-head { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 8px 8px 5px; background: var(--fm-bg); }
.fm-line { display: flex; align-items: center; gap: 4px; min-width: 0; }
.fm-title { flex: 1; min-width: 0; padding: 0 6px; display: flex; flex-direction: column; }
.fm-title b { font-size: 13.5px; font-weight: 650; }
.fm-title span { font-size: 10.5px; color: var(--fm-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fm-line > .fm-search { flex: 1; min-width: 0; }
.fm-main { flex: 1; min-height: 0; display: flex; position: relative; border-top: 1px solid var(--fm-border); }
.fm-files { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; position: relative; container-type: inline-size; }
.fm-app[data-mode="wide"] .fm-head { padding: 10px 12px 5px; }
.fm-app[data-mode="wide"] .fm-line { gap: 6px; }
.fm-app[data-mode="wide"] .fm-seg { flex: 0 0 190px; }
.fm-app[data-mode="wide"] .fm-line > .fm-search { max-width: 520px; }
.fm-app[data-mode="wide"] .fm-bar { position: absolute; bottom: 10px; left: 10px; right: 10px; max-width: none; }
.fm-main.vsplit .fm-files { flex: 0 0 min(320px, 42%); min-width: 240px; max-width: calc(100% - 320px); border-left: 0; }
.fm-main.vsplit .fm-splitter { width: 6px; margin: 0; flex: none; cursor: col-resize; touch-action: none; border-radius: 6px; }
.fm-main.vsplit .fm-splitter:hover, .fm-main.vsplit .fm-splitter.drag { background: var(--fm-accent-soft); }
.fm-main.vsplit .fm-splitter:focus-visible { outline: 2px solid var(--fm-accent); outline-offset: -2px; }
/* Narrow panel: single pane even in a wide window — the editor takes over the
   whole interface exactly like compact mode, with its back button as the way
   back. The .fm-app prefix outranks fm-edtools' vsplit rule so the overlay
   wins regardless of stylesheet order; static .fm-main lets inset:0 position
   against .fm-app and cover header/footer too. */
@container (max-width: 599px) {
  .fm-app .fm-main.vsplit { display: block; position: static; }
  .fm-app .fm-main.vsplit .fm-files { min-width: 0; }
  .fm-app .fm-main.vsplit .fm-splitter { display: none; }
  .fm-app .fm-main.vsplit .fm-editor { position: absolute; inset: 0; z-index: 20; border-right: 0; }
}
/* Compact: the editor is a full-app takeover, never a split. Static .fm-main
   lets the absolute editor position against .fm-app. */
.fm-app[data-mode="compact"] .fm-main { position: static; }
.fm-main.vsplit .fm-files > .fm-strip { padding-left: 12px; }
.fm-app[data-mode="wide"] .fm-editor { flex: 1 1 auto; min-width: 0; border-left: 0; }
.fm-files-head { flex: none; border-bottom: 1px solid var(--fm-border); padding-bottom: 4px; background: var(--fm-bg); }
.fm-files-head .fm-line { padding: 4px 8px 0; }
.fm-files-head .fm-search { margin: 4px 8px 0; }
.fm-files-head .fm-nav { padding: 2px 6px 0; }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
`);
    const viewerShown = computed(() => !!(S.editorOpen && S.tabs.size));
    // Desktop side panel docks editor | browser even in a narrow frame.
    const sideBySide = computed(() => viewerShown.value && (S.wide || S.deskSide));
    const picker = computed(() => S.surface === "dialog");

    // split drag (editor ↔ files): files column keeps 240px, editor keeps 320px
    const beginSplit = (sx: number, w: number, filesEl: HTMLElement, spEl: HTMLElement) => {
      spEl.classList.add("drag");
      const total = spEl.parentElement?.clientWidth ?? innerWidth;
      const move = (x: number) => {
        // files is the right column: dragging right (x > sx) shrinks it
        const next = Math.max(240, Math.min(total - 320, w - (x - sx)));
        filesEl.style.flex = `0 0 ${  next  }px`;
      };
      const end = () => {
        spEl.classList.remove("drag");
        S.splitW = filesEl.style.flex.split(" ").pop() || "";
        storeSet("splitW", S.splitW);
        document.removeEventListener("mousemove", mv);
        document.removeEventListener("touchmove", tm);
        document.removeEventListener("mouseup", end);
        document.removeEventListener("touchend", end);
      };
      const mv = (ev: MouseEvent) => { ev.preventDefault(); move(ev.clientX); };
      const tm = (ev: TouchEvent) => { const touch = ev.touches[0]; if (touch) move(touch.clientX); };
      document.addEventListener("mousemove", mv); document.addEventListener("mouseup", end);
      document.addEventListener("touchmove", tm, { passive: true }); document.addEventListener("touchend", end);
    };
    // split drag (editor ↔ files): the files column is the .fm-main's last child
    const splitDrag = (ev: MouseEvent | TouchEvent, touch: boolean) => {
      const main = document.querySelector(".fm-main.vsplit");
      const filesEl = main?.querySelector(":scope > .fm-files");
      const spEl = main?.querySelector(":scope > .fm-splitter");
      if (!(filesEl instanceof HTMLElement) || !(spEl instanceof HTMLElement)) return;
      let x: number;
      if (touch) {
        const te = (ev as TouchEvent).touches[0];
        if (!te) return;
        x = te.clientX;
      } else {
        (ev as MouseEvent).preventDefault();
        x = (ev as MouseEvent).clientX;
      }
      beginSplit(x, filesEl.offsetWidth, filesEl, spEl);
    };

    return () => {
      const kids: VNodeChild[] = [];
      if (picker.value) {
        // attach dialog surface
        const l1 = h("div", { class: "fm-line" }, [
          h("div", { class: "fm-title" }, [h("b", t("app.attachTitle")), h("span", displayPath(cwdAbs()))]),
          h(IconButton, { icon: "x", title: t("app.close"), onPress: () => { void host.close().catch(() => undefined); } }),
        ]);
        kids.push(h("header", { class: "fm-head" }, [l1, h(SearchPill, { picker: true }), h(NavCrumbs)]));
        kids.push(h("div", { class: "fm-main" }, [h("section", { class: "fm-files" }, [h(FileList, { picker: true })])]));
      } else {
        const vw = viewerShown.value;
        const split = sideBySide.value;
        const l1kids: VNodeChild[] = [
          h(IconButton, {
            icon: "panel", title: t("app.folders"),
            onPress: () => { S.drawer = true; },
          }),
          h(RootSeg),
        ];
        const rf = () => h(IconButton, {
          icon: "refresh", title: t("app.refresh"), cls: S.loading ? "spin" : "",
          onPress: () => { void refresh(); },
        });
        let fileHead: VNode | null = null;
        if (split) {
          l1kids.push(rf(), h(IconButton, { icon: "moreh", title: t("app.viewOptions"), onPress: (e: Event) => { askModal({ kind: "options" }, pressAnchor(e)); } }));
          fileHead = h("div", { class: "fm-head fm-files-head" }, [h("div", { class: "fm-line" }, l1kids), h(SearchPill), h(NavCrumbs)]);
        } else if (S.wide) {
          l1kids.push(h(SearchPill), rf(), h(IconButton, { icon: "moreh", title: t("app.viewOptions"), onPress: (e: Event) => { askModal({ kind: "options" }, pressAnchor(e)); } }));
          kids.push(h("header", { class: "fm-head" }, [h("div", { class: "fm-line" }, l1kids), h(NavCrumbs)]));
        } else {
          l1kids.push(rf(), h(IconButton, { icon: "moreh", title: t("app.viewOptions"), onPress: (e: Event) => { askModal({ kind: "options" }, pressAnchor(e)); } }));
          kids.push(h("header", { class: "fm-head" }, [h("div", { class: "fm-line" }, l1kids), h(SearchPill), h(NavCrumbs)]));
        }
        kids.push(...banners());
        const mainKids: VNodeChild[] = [];
        const filesKids: VNodeChild[] = [];
        if (fileHead) filesKids.push(fileHead);
        filesKids.push(h(FileList));
        // floating bars: selection bar goes inside the files column on narrow/split, else app-level.
        // Split keeps the files column narrow (240-320px): keep the FAB inside
        // the column even with a viewer open, so the strip's inline New (hidden
        // below 600px of files-column width) is replaced by the FAB instead of wrapping.
        if (S.selection.size || S.clip) {
          if (split || !S.wide) filesKids.push(h(ActionBar));
          else kids.push(h(ActionBar));
        } else if (split) filesKids.push(h(Fab));
        else if (!vw) kids.push(h(Fab));
        const files = h("section", { class: "fm-files", style: (split && S.splitW ? { flex: `0 0 ${  S.splitW}` } : undefined) as CSSProperties | undefined }, filesKids);
        if (split) {
          mainKids.push(h(EditorPane));
          mainKids.push(h("div", {
            class: "fm-splitter", title: t("app.dragResize"), role: "separator", "aria-orientation": "vertical",
            tabindex: "0", "aria-label": t("app.dragResize"),
            onMousedown: (e: MouseEvent) => { splitDrag(e, false); },
            onTouchstart: (e: TouchEvent) => { splitDrag(e, true); },
            onKeydown: (e: KeyboardEvent) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              const main = document.querySelector(".fm-main.vsplit");
              const filesEl = main?.querySelector(":scope > .fm-files");
              if (!(filesEl instanceof HTMLElement)) return;
              const total = main?.clientWidth ?? innerWidth;
              // files is the right column: Left grows it, Right shrinks it
              const cur = filesEl.offsetWidth + (e.key === "ArrowLeft" ? 16 : -16);
              const next = Math.max(240, Math.min(total - 320, cur));
              filesEl.style.flex = `0 0 ${  next  }px`;
              S.splitW = `${next  }px`;
              storeSet("splitW", S.splitW);
            },
          }));
          mainKids.push(files);
        } else {
          mainKids.push(files);
          if (vw) mainKids.push(h(EditorPane));
        }
        kids.push(h("div", { class: `fm-main${  split ? " vsplit" : ""}` }, mainKids));
        kids.push(h(FooterBar));
        if (S.drawer) {
          kids.push(h("div", { class: "fm-scrim", onClick: () => { S.drawer = false; } }));
          kids.push(h(TreeDrawer, { drawer: true }));
        }
      }
      kids.push(h(Loadbar));
      kids.push(h(CtxPopup));
      kids.push(h(DropMenu));
      kids.push(h(Sheet));
      return h("div", { class: "fm-app", "data-mode": S.wide ? "wide" : "compact" }, kids);
    };
  },
});
function banners(): VNodeChild[] {
  const out: VNodeChild[] = [];
  if (S.banner) {
    out.push(h(NoteBar, { tone: S.banner.tone === "error" ? "error" : S.banner.tone === "info" ? "info" : "warn", text: S.banner.text }));
  }
  if (!S.projectDir && S.rootSel === "project") {
    out.push(h(NoteBar, { tone: "info", text: t("app.noProject") }));
  }
  return out;
}
