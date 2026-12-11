// Bottom dock: open-file tabs (mobile + desktop).
import { defineComponent, h } from "vue";
import { injectCss } from "../css";
import { Icon } from "./controls";
import { store as S } from "../state";
import { HUE, visual } from "../icons";
import { base } from "../paths";
import { checkExternalChanges, closeTab } from "../tabs";
import { t } from "../i18n";

export const Dock = defineComponent({
  name: "Dock",
  setup() {
    injectCss("fm-dock", `
.fm-dock {
  flex: none; display: flex; gap: 4px; overflow-x: auto; padding: 4px 6px calc(4px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--fm-border); background: var(--fm-bg); scrollbar-width: none;
  align-items: center;
}
.fm-dock::-webkit-scrollbar { display: none; }
.fm-docktab {
  flex: none; display: inline-flex; align-items: center; gap: 4px; height: 28px; max-width: 56vw;
  padding: 0 6px 0 4px; border-radius: 6px; background: var(--fm-fill); color: var(--fm-muted); font-weight: 550; font-size: 12.5px;
}
.fm-docktab.active { background: var(--fm-bg); color: var(--fm-fg); box-shadow: inset 0 0 0 1px var(--fm-border-strong); }
.fm-docktab .tile { width: 20px; height: 20px; display: grid; place-items: center; flex: none; background: transparent; color: var(--c, var(--fm-muted)); }
.fm-docktab .tile .fm-i { width: 13px; height: 13px; }
.fm-docktab .nm { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fm-docktab .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--fm-warn); flex: none; }
.fm-docktab .x { width: 18px; height: 18px; border-radius: 6px; display: grid; place-items: center; flex: none; }
.fm-docktab .x:hover { background: var(--fm-fill); }
.fm-editor > .fm-dock { border-top: 0; border-bottom: 1px solid var(--fm-border); border-radius: 0; }
.fm-docktab .x .fm-i { width: 11px; height: 11px; }
/* Mobile: the tab strip moves to the bottom of the editor pane (thumb reach).
   Compact covers narrow windows; the named query covers narrow panels in a
   wide window (the editor itself is a container, so this must measure fmapp). */
.fm-app[data-mode="compact"] .fm-editor > .fm-dock { order: 10; border-bottom: 0; border-top: 1px solid var(--fm-border); }
@container fmapp (max-width: 599px) { .fm-editor > .fm-dock { order: 10; border-bottom: 0; border-top: 1px solid var(--fm-border); } }
`);
    return () => h("div", { class: "fm-dock", role: "tablist", "aria-label": t("app.openFiles") }, [...S.tabs].map(([p, tab]) => {
      const active = S.activeTab === p && S.editorOpen;
      const v = tab.kind === "archive" ? { icon: "archive", c: HUE.archive }
        : tab.kind === "binary" ? { icon: "file", c: HUE.other }
          : visual({ name: base(p), kind: "file" });
      return h("button", {
        class: `fm-docktab${  active ? " active" : ""}`,
        role: "tab", "aria-selected": String(active),
        "data-path": p,
        title: p + (tab.dirty ? " (unsaved)" : ""),
        onClick: () => { S.activeTab = p; S.editorOpen = true; S.drawer = false; void checkExternalChanges(true); },
      }, [
        h("span", { class: "tile", style: { "--c": v.c } }, [h(Icon, { name: v.icon, cls: "sm" })]),
        h("span", { class: "nm" }, base(p)),
        h("span", { class: "dot", hidden: !tab.dirty }),
        h("span", {
          class: "x", title: t("dock.closeTab", { name: base(p) }),
          onClick: (e: Event) => { e.stopPropagation(); closeTab(p); },
        }, [h(Icon, { name: "x", cls: "sm" })]),
      ]);
    }));
  },
});
