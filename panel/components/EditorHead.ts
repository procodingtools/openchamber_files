// Viewer header shared by editor/archive/binary panes + the opening skeleton.
import { defineComponent, h } from "vue";
import { injectCss } from "../css";
import { Icon, IconButton } from "./controls";
import { store as S } from "../state";
import { base, dirOf } from "../paths";
import { HUE } from "../icons";
import { t } from "../i18n";
import { copyText } from "../api";
import { doDownload, copyDownloadLink } from "../ops";

export const ViewerHead = defineComponent({
  name: "ViewerHead",
  props: {
    title: { type: String, required: true },
    sub: { type: String, default: "" },
    icon: { type: String, default: "file" },
    color: { type: String, default: "" },
    path: { type: String, default: "" },
    hideActions: { type: Boolean, default: false },
  },
  emits: ["back", "close"],
  setup(props, { emit }) {
    injectCss("fm-edhead", `
.fm-edhead { flex: none; display: flex; align-items: center; gap: 3px; padding: 6px 6px 4px; }
.fm-edtitle { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 0 3px; }
.fm-edtitle.ht { flex-direction: row; align-items: center; gap: 12px; }
.fm-edtitle.ht .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.fm-edtitle b { font-size: 13.5px; font-weight: 650; display: flex; align-items: center; gap: 6px; min-width: 0; }
.fm-edtitle b span.n { overflow-x: auto; overflow-y: hidden; white-space: nowrap; scrollbar-width: none; }
.fm-edtitle b span.n::-webkit-scrollbar, .fm-edtitle small::-webkit-scrollbar { display: none; }
.fm-edtitle small { font-size: 11px; color: var(--fm-muted); white-space: nowrap; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; font-family: var(--fm-mono); }
button.fm-edtitle { background: none; border: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; border-radius: 8px; }
button.fm-edtitle:hover { background: var(--fm-fill-hover); }
.fm-edtitle .fm-tile { width: 20px; height: 22px; flex: none; align-self: center; display: grid; place-items: center;
  background: transparent; color: var(--c, var(--fm-muted)); }
.fm-edtitle .fm-tile .fm-i { width: 15px; height: 15px; }
`);
    const side = S.wide || S.deskSide;
    return () => h("div", { class: "fm-edhead" }, [
      h(IconButton, {
        icon: side ? "chevright" : "back",
        title: side ? t("editor.hideViewer") : t("editor.backToFiles"),
        onPress: () => { emit("back"); },
      }),
      // With a path, the whole title block copies it on click (the sub line is
      // the absolute directory, scrollable when long); without one it is inert.
      h(props.path ? "button" : "div", {
        class: "fm-edtitle ht",
        ...(props.path ? { type: "button", title: props.path, "aria-label": t("ctx.copyPath"), onClick: () => { copyText(props.path); } } : {}),
      }, [
        h("span", { class: "fm-tile", style: { "--c": props.color } }, [h(Icon, { name: props.icon })]),
        h("span", { class: "tx" }, [
          h("b", [h("span", { class: "n" }, props.title)]),
          h("small", props.sub),
        ]),
      ]),
      props.path && !props.hideActions ? h(IconButton, {
        icon: "download", title: t("viewer.download"), disabled: S.busy.has("download"),
        onPress: () => { void doDownload([props.path]); },
      }) : null,
      props.path && !props.hideActions ? h(IconButton, {
        icon: "link", title: t("ctx.copyDownloadLinkHint"), disabled: S.busy.has("download"),
        onPress: () => { void copyDownloadLink([props.path]); },
      }) : null,
      h(IconButton, { icon: "x", title: t("app.close"), onPress: () => { emit("close"); } }),
    ]);
  },
});

export const OpeningPane = defineComponent({
  name: "OpeningPane",
  props: { path: { type: String, required: true } },
  emits: ["back"],
  setup(props, { emit }) {
    // Bare content (no section wrapper): the caller mounts the tab strip above
    // it so tabs stay visible while the file loads.
    return () => [
      h(ViewerHead, {
        title: base(props.path), sub: dirOf(props.path), path: props.path, hideActions: true,
        icon: "file", color: HUE.other, onBack: () => { emit("back"); }, onClose: () => { emit("back"); },
      }),
      h("div", { class: "fm-list" }, [
        ...[0, 1, 2, 3, 4].map(i => h("div", {
          class: "fm-skel", key: i, innerHTML: "<i></i><b></b>",
          style: { "--w": `${45 + ((i * 23) % 40)  }%` },
        })),
        h("div", { class: "fm-hint" }, t("editor.opening")),
      ]),
    ];
  },
});
