// FileRow: one list row (tile = select, row = open, ⋯ = actions).
import { defineComponent, h, withDirectives, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { longpress } from "./longpress";
import { store as S } from "../state";
import { visual } from "../icons";
import { activate, metaOf, toggleSel } from "../files";
import { tileNode, moreButton, gitAttrs } from "./fileitem";
import { menuFor } from "../ctx";
import type { Row } from "../types";
import { t } from "../i18n";

export const FileRow = defineComponent({
  name: "FileRow",
  props: {
    row: { type: Object as () => Row, required: true },
    picker: { type: Boolean, default: false },
  },
  setup(props) {
    injectCss("fm-row", `
.fm-row.sel { background: var(--fm-sel); }
.fm-row.sel .fm-tile, .fm-card.sel .fm-tile { color: var(--fm-accent-text); }
.fm-lead:active .fm-tile { transform: scale(.92); }
.fm-nm[data-git="deleted"] { text-decoration: line-through; opacity: .75; }
.fm-nm[data-git="conflict"] { font-weight: 700; }
.fm-nm[data-git="modified-dir"] { font-weight: 620; }
.fm-row .fm-more { margin-right: 2px; }
/* pointer devices: kebab appears on hover/focus (right-click menu holds the
   same actions); touch keeps the always-visible kebab */
@media (hover: hover) and (pointer: fine) {
  .fm-row .fm-more { opacity: 0; }
  .fm-row:hover .fm-more, .fm-row:focus-within .fm-more { opacity: 1; }
}
.fm-row .fm-more:focus-visible { opacity: 1; }
@media (max-width: 340px) { .fm-lead { width: 46px; } }
`);
    return () => {
      const r = props.row;
      const sel = S.selection.has(r.path), v = visual(r);
      const g = gitAttrs(r);
      const lead = h(props.picker ? "span" : "button", {
        class: "fm-lead",
        title: props.picker ? undefined : (sel ? `${t("row.deselect")  } ${  r.name}` : `${t("row.select")  } ${  r.name}`),
        "aria-pressed": props.picker ? undefined : String(sel),
        "aria-label": props.picker ? undefined : (sel ? `${t("row.deselect")  } ` : `${t("row.select")  } `) + r.name,
        onClick: (e: Event) => { if (props.picker) return; e.stopPropagation(); toggleSel(r.path); },
      }, [tileNode(sel, v.icon, v.c, v.link)]);
      const open = h("button", {
        class: "fm-open", title: g.title,
        onClick: (ev: MouseEvent) => { activate(r, props.picker, ev); },
      }, [
        h("span", {
          class: `fm-nm${  r.kind === "directory" ? " dir" : ""}`,
          "data-git": g.tag || undefined,
          style: g.col ? { color: g.col } : undefined,
        }, r.name),
        h("span", { class: "fm-mt" }, metaOf(r)),
      ]);
      const kids: VNodeChild[] = [lead, open];
      if (!props.picker) {
        kids.push(moreButton(r));
      }
      const row = h("div", {
        class: `fm-row${  sel ? " sel" : ""}`,
        onContextmenu: props.picker ? undefined : (e: MouseEvent) => { e.preventDefault(); menuFor(r, e.clientX, e.clientY); },
      }, kids);
      return props.picker ? row : withDirectives(row, [[longpress, () => { toggleSel(r.path); }]]);
    };
  },
});
