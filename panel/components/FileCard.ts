// FileCard: one grid card.
import { defineComponent, h, withDirectives, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { Icon } from "./controls";
import { longpress } from "./longpress";
import { store as S } from "../state";
import { visual } from "../icons";
import { dirOf, displayPath } from "../paths";
import { fmtSize } from "../util";
import { activate, dirSizeLabel, toggleSel } from "../files";
import { tileNode, moreButton, gitAttrs } from "./fileitem";
import { menuFor } from "../ctx";
import type { Row } from "../types";
import { t } from "../i18n";

export const FileCard = defineComponent({
  name: "FileCard",
  props: {
    row: { type: Object as () => Row, required: true },
    picker: { type: Boolean, default: false },
  },
  setup(props) {
    injectCss("fm-card", `
.fm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(88px, 1fr)); gap: 6px; padding: 4px; }
.fm-card {
  position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 6px 8px;
  border-radius: 16px; background: var(--fm-fill); text-align: center; min-width: 0; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
}
.fm-card:hover { background: var(--fm-fill-hover); }
.fm-card.sel { background: var(--fm-sel); box-shadow: inset 0 0 0 1.5px var(--fm-accent); }
.fm-card .fm-tile { width: 26px; height: 26px; background: transparent; }
.fm-card .fm-tile .fm-i { width: 18px; height: 18px; }
.fm-card .fm-nm { font-size: 12px; white-space: normal; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; word-break: break-word; width: 100%; line-height: 1.3; }
.fm-card .fm-mt { font-size: 10.5px; }
.fm-card .fm-body { display: flex; flex-direction: column; align-items: center; gap: 6px; width: 100%; min-width: 0; }
.fm-pick { position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 99px; display: grid; place-items: center; color: var(--fm-muted); }
.fm-pick .box { width: 14px; height: 14px; border-radius: 99px; border: 1.5px solid var(--fm-border-strong); display: grid; place-items: center; background: var(--fm-bg); }
.fm-card.sel .fm-pick .box { background: var(--fm-accent); border-color: var(--fm-accent); color: var(--fm-on-accent); }
.fm-pick .box .fm-i { width: 11px; height: 11px; stroke-width: 3; opacity: 0; }
.fm-card.sel .fm-pick .box .fm-i { opacity: 1; }
.fm-card .fm-more-btn { position: absolute; top: 1px; right: 1px; width: 23px; height: 23px; }
@media (hover: hover) and (pointer: fine) {
  .fm-card .fm-more-btn { opacity: 0; }
  .fm-card:hover .fm-more-btn, .fm-card:focus-within .fm-more-btn { opacity: 1; }
}
.fm-card .fm-more-btn:focus-visible { opacity: 1; }
`);
    return () => {
      const r = props.row;
      const sel = S.selection.has(r.path), v = visual(r);
      const g = gitAttrs(r);
      const meta = r.kind === "directory" ? (r.deep ? displayPath(dirOf(r.path)) : dirSizeLabel(r)) : (r.deep ? displayPath(dirOf(r.path)) : fmtSize(r.size));
      const body = h("button", {
        class: "fm-body", title: g.title,
        onClick: (ev: MouseEvent) => { activate(r, props.picker, ev); },
      }, [
        tileNode(sel, v.icon, v.c, v.link),
        h("span", {
          class: `fm-nm${  r.kind === "directory" ? " dir" : ""}`,
          "data-git": g.tag || undefined,
          style: g.col ? { color: g.col } : undefined,
        }, r.name),
        h("span", { class: "fm-mt" }, meta),
      ]);
      const kids: VNodeChild[] = [body];
      if (!props.picker) {
        kids.push(h("button", {
          class: "fm-pick", title: sel ? t("row.deselect") : t("row.select"), "aria-pressed": String(sel),
          onClick: (e: Event) => { e.stopPropagation(); toggleSel(r.path); },
        }, [h("span", { class: "box" }, [h(Icon, { name: "check" })])]));
        kids.push(moreButton(r, "fm-ib fm-more-btn"));
      }
      const card = h("div", {
        class: `fm-card${  sel ? " sel" : ""}`,
        onContextmenu: props.picker ? undefined : (e: MouseEvent) => { e.preventDefault(); menuFor(r, e.clientX, e.clientY); },
      }, kids);
      return props.picker ? card : withDirectives(card, [[longpress, () => { toggleSel(r.path); }]]);
    };
  },
});
