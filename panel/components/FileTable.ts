// FileTable: the wide-mode table with sortable headers and select-all.
import { defineComponent, h } from "vue";
import { injectCss } from "../css";
import { store as S } from "../state";
import { ICONS, visual } from "../icons";
import { storeSet } from "../api";
import { fmtDate, fmtSize, fmtTime } from "../util";
import { dirOf, displayPath, extOf } from "../paths";
import { applyView } from "../nav";
import { activate, dirSizeCell, selectAll, toggleSel } from "../files";
import { gitAttrs } from "./fileitem";
import { menuFor } from "../ctx";
import type { Row, SortKey } from "../types";
import { t } from "../i18n";

export const FileTable = defineComponent({
  name: "FileTable",
  props: {
    shown: { type: Array as () => Row[], required: true },
    all: { type: Array as () => Row[], required: true },
  },
  setup(props) {
    injectCss("fm-table", `
.fm-table { width: 100%; border-collapse: separate; border-spacing: 0; }
.fm-table th {
  position: sticky; top: 0; z-index: 1; background: var(--fm-bg); text-align: left; font-weight: 550; font-size: 11.5px; color: var(--fm-muted);
  padding: 6px 8px; border-bottom: 1px solid var(--fm-border); cursor: pointer; white-space: nowrap; user-select: none;
}
.fm-table th:hover { color: var(--fm-fg); }
.fm-table th > .fm-i { width: 11px; height: 11px; vertical-align: -1px; margin-left: 3px; }
.fm-table td { padding: 3px 8px; height: 36px; border-bottom: 1px solid var(--fm-border); vertical-align: middle; font-variant-numeric: tabular-nums; }
.fm-table td.num, .fm-table td.dim { color: var(--fm-muted); font-size: 11px; white-space: nowrap; }
.fm-table tr.fm-tr { cursor: pointer; }
.fm-table tr.fm-tr:hover td { background: var(--fm-fill); }
.fm-table tr.fm-tr.sel td { background: var(--fm-sel); }
.fm-table .c0 { width: 30px; padding-right: 0; }
.fm-table .nmcell { display: flex; align-items: center; gap: 8px; min-width: 0; }
.fm-table .nmcell .fm-tile { width: 20px; height: 22px; background: transparent; }
.fm-table .nmcell .fm-tile .fm-i { width: 13px; height: 13px; }
.fm-table td.nm-td { min-width: 130px; width: 100%; max-width: 360px; overflow: hidden; }
.fm-table .nmcell > div { min-width: 0; flex: 1; overflow: hidden; }
.fm-table .nmcell .fm-nm { overflow: hidden; text-overflow: ellipsis; }
.fm-chk { width: 14px; height: 14px; border-radius: 6px; border: 1.5px solid var(--fm-border-strong); display: inline-grid; place-items: center; color: var(--fm-on-accent); }
.fm-chk .fm-i { width: 9px; height: 9px; stroke-width: 2.75; opacity: 0; }
.fm-chk[aria-checked="true"], .fm-chk[aria-checked="mixed"] { background: var(--fm-accent); border-color: var(--fm-accent); }
.fm-chk[aria-checked="true"] .fm-i, .fm-chk[aria-checked="mixed"] .fm-i { opacity: 1; }
@container (max-width: 560px) { .fm-table .col-type { display: none; } }
@container (max-width: 440px) { .fm-table .col-size { display: none; } }
`);
    const th = (k: SortKey, label: string) => h("th", {
      class: `col-${  k}`,
      innerHTML: label + (S.sortKey === k ? `<svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[S.sortDir === 1 ? "sortasc" : "sortdesc"]}</svg>` : ""),
      onClick: () => {
        if (S.sortKey === k) S.sortDir = S.sortDir === 1 ? -1 : 1; else { S.sortKey = k; S.sortDir = 1; }
        storeSet("sortKey", S.sortKey); storeSet("sortDir", S.sortDir);
        applyView();
      },
    });
    return () => {
      const nSel = props.all.filter(r => S.selection.has(r.path)).length;
      const state = nSel === 0 ? "false" : nSel === props.all.length ? "true" : "mixed";
      const head = h("thead", [h("tr", [
        h("th", {
          class: "c0",
          innerHTML: `<span class="fm-chk" role="checkbox" aria-checked="${state}" title="${t("list.selectAll")}"><svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.check}</svg></span>`,
          onClick: () => { if (nSel) S.selection.clear(); else selectAll(); },
        }),
        th("name", t("list.name")), th("size", t("list.size")), th("mtime", t("list.modified")), th("type", t("list.type")),
      ])]);
      const body = h("tbody", props.shown.map(r => {
        const sel = S.selection.has(r.path);
        const v = visual(r);
        const g = gitAttrs(r);
        const sz = r.kind === "directory" ? dirSizeCell(r) : null;
        return h("tr", {
          class: `fm-tr${  sel ? " sel" : ""}`,
          onClick: (ev: MouseEvent) => { activate(r, false, ev); },
          onContextmenu: (e: MouseEvent) => { e.preventDefault(); menuFor(r, e.clientX, e.clientY); },
        }, [
          h("td", {
            class: "c0",
            innerHTML: `<span class="fm-chk" role="checkbox" aria-checked="${sel}" title="${t("list.select")}"><svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.check}</svg></span>`,
            onClick: (e: Event) => { e.stopPropagation(); toggleSel(r.path); },
          }),
          h("td", { class: "nm-td" }, [
            h("div", { class: "nmcell" }, [
              h("span", { class: "fm-tile", style: { "--c": v.c }, innerHTML: `<svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[v.icon]}</svg>${v.link ? `<span class="fm-linkbadge" aria-hidden="true"><svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS.link}</svg></span>` : ""}` }),
              h("div", { style: { minWidth: "0" } }, [
                h("div", {
                  class: `fm-nm${  r.kind === "directory" ? " dir" : ""}`,
                  title: g.title,
                  "data-git": g.tag || undefined,
                  style: g.col ? { color: g.col } : undefined,
                }, r.name),
                r.deep ? h("div", { class: "fm-mt" }, displayPath(dirOf(r.path))) : null,
              ]),
            ]),
          ]),
          h("td", { class: "num col-size", title: sz?.title ?? "" }, sz ? sz.text : fmtSize(r.size)),
          h("td", { class: "num col-mtime", title: r.mtime ? fmtTime(r.mtime) : "" }, fmtDate(r.mtime)),
          h("td", { class: "dim col-type" }, r.kind === "directory" ? "—" : (extOf(r.name) || t("list.fileFallback"))),
        ]);
      }));
      return h("table", { class: "fm-table" }, [head, body]);
    };
  },
});
