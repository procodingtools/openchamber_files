// ImagePreview: cached base64 preview with retry (ported from imagePreviewEl()).
import { defineComponent, h, computed } from "vue";
import { injectCss } from "../css";
import { Icon } from "./controls";
import { store as S, imgLoading } from "../state";
import { base } from "../paths";
import { ensureImg, imgMime } from "../media";
import { t as tx } from "../i18n";

export const ImagePreview = defineComponent({
  name: "ImagePreview",
  props: { path: { type: String, required: true } },
  setup(props) {
    injectCss("fm-imgprev", `
.fm-imgprev { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 12px 12px 0; }
.fm-imgprev img { max-width: 100%; height: auto; border-radius: 10px; box-shadow: 0 0 0 1px var(--fm-border); background: var(--fm-fill); }
.fm-imgprev .fm-skel { width: 100%; }
.fm-preview .fm-imgprev { padding: 4px 0 0; }
`);
    ensureImg(props.path);
    const st = computed(() => S.imgStates.get(props.path) ?? { b64: null, mime: imgMime(props.path), loading: true, error: "" });
    return () => {
      const s = st.value;
      if (s.b64) {
        return h("div", { class: "fm-imgprev" }, [
          h("img", {
            alt: base(props.path),
            src: `data:${  s.mime  };base64,${  s.b64}`,
            onError: () => {
              S.imgStates.set(props.path, { b64: null, mime: s.mime, loading: false, error: tx("viewer.imageFailed") });
            },
          }),
        ]);
      }
      if (s.loading) {
        return h("div", { class: "fm-imgprev" }, [
          h("div", { class: "fm-skel", innerHTML: "<i></i><b></b>" }),
          h("div", { class: "fm-hint" }, tx("viewer.loadingPreview")),
        ]);
      }
      return h("div", { class: "fm-imgprev" }, [
        h("div", { class: "fm-empty" }, [
          h("div", { class: "ring" }, [h(Icon, { name: "warn" })]),
          h("b", tx("viewer.previewFailed")),
          h("span", s.error || tx("viewer.couldNotLoad")),
        ]),
        h("div", { class: "fm-center" }, [
          h("button", {
            class: "fm-btn sm", title: tx("dlg.retry"),
            onClick: () => { S.imgStates.delete(props.path); imgLoading.delete(props.path); ensureImg(props.path); },
          }, [h(Icon, { name: "refresh" }), h("span", tx("dlg.retry"))]),
        ]),
      ]);
    };
  },
});
