// BinaryViewer: file info, hex dump of the first bytes, media preview on top.
import { defineComponent, h, computed, type VNode, type VNodeChild } from "vue";
import { Icon, TextButton } from "./controls";
import { ViewerHead } from "./EditorHead";
import { mediaViewerNode } from "./mediaPreview";
import { store as S } from "../state";
import { base, dirOf, displayPath } from "../paths";
import { HUE } from "../icons";
import { fmtSize, fmtTime, esc, errMsg } from "../util";
import { ensureBinState } from "../viewers";
import { closeTab, askModal } from "../tabs";
import { host, toast } from "../api";
import { isImagePath, ensureImg } from "../media";
import { doDownload, attachFile } from "../ops";
import { canAttachSync, attachDisabledKey } from "../canAttach";
import { t as tx } from "../i18n";

export const BinaryViewer = defineComponent({
  name: "BinaryViewer",
  props: { path: { type: String, required: true } },
  emits: ["back"],
  setup(props, { emit }) {
    ensureBinState(props.path);
    const v = computed(() => S.binStates.get(props.path) ?? { info: null, hex: "", loading: true, error: "" });
    // Images open here (a PNG contains NUL bytes), so the "Full size" action
    // that the preview pane advertises has to live on this toolbar too.
    const openFullSize = async () => {
      try {
        let st = S.imgStates.get(props.path);
        if (!st?.b64) {
          ensureImg(props.path);
          for (let i = 0; i < 120; i++) {
            await new Promise(r => setTimeout(r, 250));
            st = S.imgStates.get(props.path);
            if (st && !st.loading) break;
          }
          st = S.imgStates.get(props.path);
          if (!st?.b64) throw new Error(st?.error || tx("viewer.previewNotReady"));
        }
        await host.openUrl(`data:${  st.mime  };base64,${  st.b64}`);
      } catch (e: unknown) { toast("error", tx("viewer.fullSizeFailed", { msg: errMsg(e, 160) })); }
    };
    return () => {
      const st = v.value;
      const attachCheck = canAttachSync(props.path, {});
      const attachTitle = attachCheck.ok ? tx("dlg.attachHint") : tx(attachDisabledKey(attachCheck.reason));
      const box: VNodeChild[] = [
        h(ViewerHead, {
          title: base(props.path), sub: displayPath(dirOf(props.path)),
          icon: "file", color: HUE.other,
          onBack: () => { emit("back"); }, onClose: () => { closeTab(props.path); },
        }),
        h("div", { class: "fm-edtools" }, [
          isImagePath(props.path) ? h(TextButton, { label: tx("viewer.fullSize"), icon: "open", cls: "sm", title: tx("viewer.openInBrowser"), onPress: () => { void openFullSize(); } }) : null,
          h(TextButton, { label: tx("viewer.download"), icon: "download", cls: "sm primary", onPress: () => doDownload([props.path]) }),
          h(TextButton, { label: tx("viewer.options"), icon: "moreh", cls: "sm", onPress: () => { askModal({ kind: "download", paths: [props.path] }); } }),
          h(TextButton, { label: tx("viewer.attach"), icon: "link", cls: "sm", title: attachTitle, disabled: !attachCheck.ok, onPress: () => attachFile(props.path) }),
        ]),
      ];
      const body: VNodeChild[] = [];
      const mediaNode = mediaViewerNode(props.path);
      if (mediaNode) body.push(mediaNode);
      if (st.loading) {
        for (let i = 0; i < 4; i++) body.push(h("div", { class: "fm-skel", key: i, innerHTML: "<i></i><b></b>", style: { "--w": `${30 + ((i * 31) % 55)  }%` } }));
        body.push(h("div", { class: "fm-hint" }, tx("viewer.readingInfo")));
      } else if (st.error) {
        body.push(h("div", { class: "fm-empty" }, [
          h("div", { class: "ring" }, [h(Icon, { name: "warn" })]),
          h("b", tx("viewer.cantRead")),
          h("span", st.error),
        ]));
      } else {
        const info = st.info ?? { kind: "other" as const };
        const dd: VNode[] = [
          h("dt", tx("viewer.size")), h("dd", fmtSize(info.size)),
          h("dt", tx("viewer.modified")), h("dd", fmtTime(info.mtime)),
        ];
        if (info.mode !== undefined) dd.push(h("dt", tx("viewer.mode")), h("dd", esc(String(info.mode))));
        if (info.sha256) dd.push(h("dt", tx("viewer.sha")), h("dd", { class: "mono" }, `${esc(info.sha256).slice(0, 32)  }…`));
        body.push(h("dl", { class: "fm-kv" }, dd));
        if (st.hex) {
          body.push(h("div", { class: "fm-group-label" }, tx("viewer.firstBytes")));
          body.push(h("div", { class: "fm-pre mono" }, st.hex));
        }
        body.push(h("div", { class: "fm-hint" }, tx("viewer.binaryHint")));
      }
      box.push(h("div", { class: "fm-list" }, body));
      return h("div", { class: "fm-editor-body", key: `bin-${  props.path}` }, box);
    };
  },
});
