// Files strip: item count + New + sort/view controls (component + its CSS).
import { defineComponent, h, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { Icon, ChipButton, TextButton } from "./controls";
import { store as S } from "../state";
import { storeSet } from "../api";
import { applyView, clearSearch, globalSearch } from "../nav";
import { askModal, pressAnchor } from "../tabs";
import { t } from "../i18n";

export const FilesStrip = defineComponent({
  name: "FilesStrip",
  props: { picker: { type: Boolean, default: false } },
  setup(props) {
    injectCss("fm-strip", `
.fm-strip { flex: none; display: flex; align-items: center; gap: 4px; padding: 6px 8px 3px 10px; min-height: 36px; flex-wrap: wrap; }
.fm-count { flex: 1; min-width: 70px; color: var(--fm-muted); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
label.fm-chip { position: relative; cursor: pointer; }
label.fm-chip select {
  appearance: none; -webkit-appearance: none; border: 0; background: transparent; outline: none;
  font-size: 11px; font-weight: 500; padding: 0 2px 0 0; cursor: pointer; min-width: 0;
}
@media (pointer: coarse) { label.fm-chip select { font-size: 16px; } }
/* Narrow files columns (<600px) use the floating FAB instead of the inline New
   button. Unnamed query: measures the .fm-files column (the strip's nearest
   container), so a narrow column in split mode hides the inline button even
   when the outer panel is wide. */
@container (max-width: 599px) { .fm-strip .fm-strip-new { display: none; } }
`);
    const n = () => S.globalResults ? S.globalResults.length : S.entries.length;
    const txt = () => S.loading ? t("list.loading") : S.searching ? t("list.searching")
      : S.globalResults ? t("list.resultsFor", { n: n(), q: S.search.trim() })
        : S.search.trim() ? t("list.matches", { n: n() }) : t("list.items", { n: n() });
    return () => {
      const kids: VNodeChild[] = [h("div", { class: "fm-count", title: txt() }, txt())];
      if (S.globalResults) kids.push(h(ChipButton, { label: t("list.clear"), icon: "x", accent: true, onPress: clearSearch }));
      else if (S.search.trim() && S.serviceOk && !S.loading) kids.push(h(ChipButton, { label: t("list.searchSubfolders"), icon: "search", accent: true, onPress: globalSearch }));
      if (!props.picker) {
        kids.push(h(TextButton, { label: t("app.new"), icon: "plus", cls: "primary sm fm-strip-new", title: t("app.newHint"), onPress: (e: Event) => { askModal({ kind: "newmenu" }, pressAnchor(e)); } }));
        const sel = h("select", {
          "aria-label": t("list.sortBy"),
          value: S.sortKey,
          onChange: (e: Event) => {
            const v = (e.target as HTMLSelectElement | null)?.value;
            S.sortKey = v === "size" || v === "mtime" || v === "type" ? v : "name";
            storeSet("sortKey", S.sortKey); applyView();
          },
        }, [["name", t("list.name")], ["size", t("list.size")], ["mtime", t("list.modified")], ["type", t("list.type")]].map(([v, l]) =>
          h("option", { value: v }, l)));
        kids.push(h("label", { class: "fm-chip", title: t("list.sortBy") }, [h(Icon, { name: "sort", cls: "sm" }), sel]));
        kids.push(h("button", {
          class: "fm-ib sm",
          title: S.sortDir === 1 ? t("list.ascending") : t("list.descending"),
          "aria-label": S.sortDir === 1 ? t("list.ascending") : t("list.descending"),
          innerHTML: `<svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true"><path d="${S.sortDir === 1 ? "M12 19V5M6 11l6-6 6 6" : "M12 5v14M6 13l6 6 6-6"}"/></svg>`,
          onClick: (e: Event) => { e.stopPropagation(); S.sortDir = S.sortDir === 1 ? -1 : 1; storeSet("sortDir", S.sortDir); applyView(); },
        }));
        kids.push(h("button", {
          class: "fm-ib sm",
          title: S.view === "list" ? t("list.gridView") : t("list.listView"),
          "aria-label": S.view === "list" ? t("list.gridView") : t("list.listView"),
          innerHTML: `<svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true"><path d="${S.view === "list"
            ? "M3 3h7.5v7.5H3zM13.5 3H21v7.5h-7.5zM3 13.5h7.5V21H3zM13.5 13.5H21V21h-7.5z"
            : "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"}"/></svg>`,
          onClick: (e: Event) => { e.stopPropagation(); S.view = S.view === "list" ? "grid" : "list"; storeSet("view", S.view); },
        }));
      }
      return h("div", { class: "fm-strip" }, kids);
    };
  },
});
