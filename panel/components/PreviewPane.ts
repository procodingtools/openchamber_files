// PreviewPane: the read-only preview side of a text tab (image, svg, video,
// pdf, audio, markdown, html, code) with its small action bars.
import { defineComponent, h, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { TextButton } from "./controls";
import { mediaViewerNode } from "./mediaPreview";
import { store as S } from "../state";
import { extOf, base } from "../paths";
import { md, highlight, HL_MAX } from "../highlight";
import { esc, errMsg } from "../util";
import { toast, host } from "../api";
import { doDownload } from "../ops";
import { ensureImg } from "../media";
import { IMAGE_EXTS, VIDEO_EXTS, AUDIO_EXTS, PREVIEWABLE_EXTS } from "../filekinds";
import type { Tab } from "../types";
import { t as tx } from "../i18n";

export const PreviewPane = defineComponent({
  name: "PreviewPane",
  props: { tab: { type: Object as () => Tab, required: true } },
  setup(props) {
    injectCss("fm-preview", `
.fm-preview { flex: 1; min-height: 0; overflow: auto; padding: 12px; line-height: 1.6; }
.fm-preview img { max-width: 100%; height: auto; border-radius: 10px; box-shadow: 0 0 0 1px var(--fm-border); }
.fm-preview pre { margin: 0; padding: 10px; border-radius: 10px; background: var(--fm-fill); overflow: auto; font-family: var(--fm-mono); font-size: 12px; line-height: 1.55; }
.fm-preview.code pre { background: transparent; padding: 0; white-space: pre-wrap; word-break: break-word; }
.fm-preview h1, .fm-preview h2, .fm-preview h3 { line-height: 1.25; margin: 1.2em 0 .5em; }
.fm-preview h1 { font-size: 1.5em; } .fm-preview h2 { font-size: 1.25em; } .fm-preview h3 { font-size: 1.08em; }
.fm-preview > :first-child { margin-top: 0; }
.fm-preview p { margin: .6em 0; }
.fm-preview code { font-family: var(--fm-mono); font-size: .9em; padding: 1px 6px; border-radius: 6px; background: var(--fm-fill); }
.fm-preview pre code { padding: 0; background: none; }
.fm-preview a { color: var(--fm-accent-text); }
.fm-preview blockquote { margin: .8em 0; padding: 2px 12px; border-left: 3px solid var(--fm-border-strong); color: var(--fm-muted); }
.fm-preview ul, .fm-preview ol { padding-left: 1.4em; }
.fm-preview hr { border: 0; border-top: 1px solid var(--fm-border); margin: 1.2em 0; }
.fm-preview iframe { width: 100%; height: 60vh; border: 1px solid var(--fm-border); border-radius: 10px; background: #fff; }
.fm-preview .fm-mt { margin: 8px 0; }
.fm-prevbar { display: flex; gap: 8px; padding: 8px 12px 0; flex-wrap: wrap; }
`);
    const fullSize = async () => {
      try {
        let st = S.imgStates.get(props.tab.path);
        if (!st?.b64) {
          ensureImg(props.tab.path);
          for (let i = 0; i < 120; i++) {
            await new Promise(r => setTimeout(r, 250));
            st = S.imgStates.get(props.tab.path);
            if (st && !st.loading) break;
          }
          st = S.imgStates.get(props.tab.path);
          if (!st?.b64) throw new Error(st?.error || tx("viewer.previewNotReady"));
        }
        await host.openUrl(`data:${  st.mime  };base64,${  st.b64}`);
      } catch (e: unknown) { toast("error", tx("viewer.fullSizeFailed", { msg: errMsg(e, 160) })); }
    };
    return () => {
      const t = props.tab;
      const x = extOf(t.path);
      const d: VNodeChild[] = [];
      if (IMAGE_EXTS.has(x)) {
        d.push(h("div", { class: "fm-prevbar" }, [
          h(TextButton, { label: tx("viewer.fullSize"), icon: "open", cls: "sm", title: tx("viewer.openInBrowser"), onPress: fullSize }),
          h(TextButton, { label: tx("viewer.download"), icon: "download", cls: "sm", onPress: () => { void doDownload([t.path]); } }),
        ]));
        d.push(mediaViewerNode(t.path, "prev-"));
      } else if (x === "svg") {
        d.push(h("img", { alt: base(t.path), src: `data:image/svg+xml;charset=utf-8,${  encodeURIComponent(t.content)}` }));
      } else if (x === "pdf") {
        d.push(h("div", { class: "fm-mt" }, tx("viewer.pdfUnavailable")));
        d.push(h(TextButton, { label: tx("viewer.download"), icon: "download", cls: "sm", onPress: () => { void doDownload([t.path]); } }));
      } else if (VIDEO_EXTS.has(x)) {
        d.push(h("div", { class: "fm-prevbar" }, [
          h(TextButton, { label: tx("viewer.download"), icon: "download", cls: "sm", onPress: () => { void doDownload([t.path]); } }),
        ]));
        d.push(mediaViewerNode(t.path, "prev-"));
      } else if (AUDIO_EXTS.has(x)) {
        d.push(h("div", { class: "fm-mt" }, tx("viewer.audioHint")));
        d.push(h(TextButton, { label: tx("viewer.download"), icon: "download", cls: "sm", onPress: () => { void doDownload([t.path]); } }));
      } else if (["md", "markdown"].includes(x)) {
        d.push(h("div", { class: "fm-preview-body", innerHTML: md(t.content) }));
      } else if (x === "html") {
        // allow-scripts + allow-forms only: the srcdoc document keeps an
        // opaque origin (no allow-same-origin), so its scripts cannot reach
        // the panel DOM or host APIs — but JS-driven files like dashboards
        // render instead of stalling on their loading shell.
        d.push(h("iframe", { sandbox: "allow-scripts allow-forms", srcdoc: t.content, title: tx("viewer.htmlPreview") }));
      } else {
        if (t.readOnly) {d.push(h("div", { class: "fm-prevbar" }, [
          h(TextButton, { label: tx("viewer.download"), icon: "download", cls: "sm", onPress: () => { void doDownload([t.path]); } }),
        ]));}
        d.push(h("pre", {
          innerHTML: (t.lang === "text" || t.content.length > HL_MAX) ? esc(t.content) : highlight(t.content, t.lang),
        }));
      }
      return h("div", { class: `fm-preview${  PREVIEWABLE_EXTS.has(x) ? "" : " code"}` }, d);
    };
  },
});
