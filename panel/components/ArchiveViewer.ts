// ArchiveViewer: list what's inside an archive, preview inner text (zip only).
import { defineComponent, h, computed, type VNodeChild } from "vue";
import { Icon, IconButton, TextButton } from "./controls";
import { HUE, ICONS } from "../icons";
import { ViewerHead } from "./EditorHead";
import { store as S } from "../state";
import { base, dirOf, displayPath } from "../paths";
import { fmtSize, archiveFamily } from "../util";
import { ensureArcState } from "../viewers";
import { previewInner, closeTab } from "../tabs";
import { doExtract, doDownload } from "../ops";
import { t as tx } from "../i18n";

export const ArchiveViewer = defineComponent({
  name: "ArchiveViewer",
  props: { path: { type: String, required: true } },
  emits: ["back"],
  setup(props, { emit }) {
    ensureArcState(props.path);
    const v = computed(() => S.arcStates.get(props.path) ?? {
      entries: null, loading: true, error: "", filter: "", total: 0, truncated: false, tool: "", inner: null, innerLoading: false,
    });
    return () => {
      const st = v.value;
      const _n = st.entries ? st.entries.length : 0; const info = st.entries ? (st.truncated ? tx("viewer.entriesTruncated", { n: _n, total: st.total }) : (_n === 1 ? tx("viewer.entrySingle") : tx("viewer.entries", { n: _n }))) : "";
      const box: VNodeChild[] = [
        h(ViewerHead, {
          title: base(props.path),
          sub: displayPath(dirOf(props.path)) + (info ? ` · ${  info}` : ""),
          icon: "archive", color: HUE.archive,
          onBack: () => { emit("back"); }, onClose: () => { closeTab(props.path); },
        }),
        h("div", { class: "fm-edtools" }, [
          h("input", {
            id: "fm-arc-filter", class: "fm-input", placeholder: tx("viewer.filterArchive"),
            value: st.filter, "aria-label": tx("viewer.filterArchive"),
            onInput: (e: Event) => { st.filter = (e.target as HTMLInputElement).value; },
          }),
          h(TextButton, { label: tx("bar.extract"), icon: "unarchive", cls: "sm primary", title: tx("viewer.extractWhole"), onPress: () => doExtract(props.path) }),
          h(TextButton, { label: tx("bar.get"), icon: "download", cls: "sm", title: tx("viewer.getArchive"), onPress: () => doDownload([props.path]) }),
        ]),
      ];
      const body: VNodeChild[] = [];
      if (st.loading) {
        for (let i = 0; i < 6; i++) body.push(h("div", { class: "fm-skel", key: i, innerHTML: "<i></i><b></b>", style: { "--w": `${35 + ((i * 29) % 50)  }%` } }));
        body.push(h("div", { class: "fm-hint" }, tx("viewer.listingArchive")));
      } else if (st.error) {
        body.push(h("div", { class: "fm-empty" }, [
          h("div", { class: "ring" }, [h(Icon, { name: "warn" })]),
          h("b", tx("viewer.cantListArchive")),
          h("span", st.error),
        ]));
        body.push(h("div", { class: "fm-center" }, [
          h(TextButton, { label: tx("dlg.retry"), icon: "refresh", cls: "sm", onPress: () => { S.arcStates.delete(props.path); ensureArcState(props.path); } }),
        ]));
      } else {
        const q = st.filter.trim().toLowerCase();
        const rows = (st.entries ?? []).filter(e => !q || e.name.toLowerCase().includes(q));
        if (!rows.length) body.push(h("div", { class: "fm-empty" }, q ? tx("viewer.noMatches", { q: st.filter.trim() }) : tx("viewer.archiveEmpty")));
        for (const e of rows.slice(0, 2000)) {
          body.push(h("div", { class: `fm-row${  e.dir ? " is-dir" : ""}` }, [
            h("span", { class: "fm-lead" }, [
              h("span", { class: "fm-tile", innerHTML: `<svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[e.dir ? "folder" : "filetext"]}</svg>` }),
            ]),
            h("button", {
              class: "fm-open", title: e.name,
              onClick: (!e.dir && archiveFamily(props.path) === "zip") ? () => previewInner(props.path, e.name) : undefined,
            }, [
              h("span", { class: `fm-nm${  e.dir ? " dir" : ""}`, title: e.name }, base(e.name) || e.name),
              h("span", { class: "fm-mt" }, e.dir ? tx("list.folder") : fmtSize(e.size)),
            ]),
          ]));
        }
      }
      box.push(h("div", { class: "fm-list" }, body));
      if (st.innerLoading) {
        box.push(h("div", { class: "fm-inprev" }, [
          h("div", { class: "fm-skel", innerHTML: "<i></i><b></b>", style: { "--w": "55%" } }),
          h("div", { class: "fm-hint" }, tx("viewer.readingInner")),
        ]));
      }
      if (st.inner) {
        box.push(h("div", { class: "fm-inprev" }, [
          h("div", { class: "fm-inprev-hd" }, [
            h("b", base(st.inner.name)),
            h(IconButton, { icon: "x", title: tx("viewer.closePreview"), onPress: () => { st.inner = null; } }),
          ]),
          h("div", { class: "fm-pre" }, st.inner.content + (st.inner.truncated ? `\n${  tx("viewer.truncated")}` : "")),
        ]));
      }
      return h("div", { class: "fm-editor-body", key: `arc-${  props.path}` }, box);
    };
  },
});
