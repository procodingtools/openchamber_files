// FileList: strip + the scrollable list (rows / grid / table) + empty & skeleton states.
import { defineComponent, h, computed, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { Icon, ChipButton, TextButton } from "./controls";
import { FilesStrip } from "./FilesStrip";
import { FileRow } from "./FileRow";
import { FileCard } from "./FileCard";
import { FileTable } from "./FileTable";
import { store as S, PAGE } from "../state";
import { currentRows } from "../nav";
import { askModal, pressAnchor } from "../tabs";
import { openCtx } from "../ctx";
import { pickFiles } from "../ops";
import { showMore } from "../files";
import { t } from "../i18n";

export const FileList = defineComponent({
  name: "FileList",
  props: { picker: { type: Boolean, default: false } },
  setup(props) {
    injectCss("fm-list", `
.fm-list { flex: 1; min-height: 0; overflow: auto; padding: 2px 4px calc(var(--fm-clear, 72px) + 6px); overscroll-behavior: contain; }
.fm-empty .acts { display: flex; gap: 6px; margin-top: 10px; flex-wrap: wrap; justify-content: center; }
.fm-more-rows { display: flex; margin: 6px auto 0; }
`);
    const rows = computed(() => currentRows());
    const shown = computed(() => rows.value.slice(0, S.shown));
    const empty = () => {
      const q = S.search.trim();
      if (q) {
        return h("div", { class: "fm-empty" }, [
          h("div", { class: "ring" }, [h(Icon, { name: "search" })]),
          h("b", t("list.noMatches", { q })),
          h("span", S.serviceOk ? t("list.deepHint") : t("list.scopeHint")),
        ]);
      }
      const acts = props.picker ? null : h("div", { class: "acts" }, [
        h(TextButton, { label: t("list.new"), icon: "plus", cls: "primary sm", onPress: (e: Event) => { askModal({ kind: "newmenu" }, pressAnchor(e)); } }),
        h(TextButton, { label: t("list.upload"), icon: "upload", cls: "sm", onPress: () => { pickFiles(); } }),
      ]);
      return h("div", { class: "fm-empty" }, [
        h("div", { class: "ring" }, [h(Icon, { name: "folderopen" })]),
        h("b", t("list.empty")),
        h("span", t("list.emptyHint")),
        acts,
      ]);
    };
    return () => {
      const listKids: VNodeChild[] = [];
      const clear = props.picker ? "12px" : (S.selection.size || S.clip) ? "96px" : "72px";
      if (S.loading) {
        for (let i = 0; i < 7; i++) {
          listKids.push(h("div", {
            class: "fm-skel", key: `sk${  i}`,
            innerHTML: "<i></i><b></b>",
            style: { "--w": `${40 + ((i * 17) % 45)  }%` },
          }));
        }
      } else if (!rows.value.length) {
        listKids.push(empty());
      } else {
        if (S.view === "grid") {
          listKids.push(h("div", { class: "fm-grid" }, shown.value.map(r => h(FileCard, { row: r, picker: props.picker, key: r.path }))));
        } else if (S.wide && !props.picker && !(S.editorOpen && S.tabs.size)) {
          listKids.push(h(FileTable, { shown: shown.value, all: rows.value }));
        } else {
          for (const r of shown.value) listKids.push(h(FileRow, { row: r, picker: props.picker, key: r.path }));
        }
        if (rows.value.length > S.shown) {
          listKids.push(h(ChipButton, {
            class: "fm-more-rows",
            label: t("list.showMore", { n: Math.min(PAGE, rows.value.length - S.shown), total: rows.value.length - S.shown }),
            onPress: showMore,
          }));
        }
      }
      return [
        h(FilesStrip, { picker: props.picker }),
        h("div", {
          class: "fm-list", style: { "--fm-clear": clear },
          onContextmenu: (e: MouseEvent) => {
            const el = e.target instanceof Element ? e.target : null;
            // File targets own their menu (row/card/table stop at their own
            // handler); only blank list background reaches here.
            if (el?.closest(".fm-row,.fm-card,.fm-tr,.fm-mi,.fm-pop,.fm-drop")) return;
            e.preventDefault();
            if (props.picker) return;
            openCtx(e.clientX, e.clientY, [], false);
          },
        }, listKids),
      ];
    };
  },
});
