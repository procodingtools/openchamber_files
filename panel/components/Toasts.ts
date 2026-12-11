// Toasts: transient confirmations (e.g. file saved) stacked at the top-left of
// the mounting pane (the editor). Standalone and reusable: items come in
// through props, dismissal goes out through the dismiss event — the component
// never touches the store itself. Tap dismisses at once; otherwise each toast
// fades out on its own timer.
import { defineComponent, h } from "vue";
import { injectCss } from "../css";
import { Icon } from "./controls";
import type { PanelToast, ToastTone } from "../types";

export const Toasts = defineComponent({
  name: "Toasts",
  props: {
    items: { type: Array as () => PanelToast[], default: () => [] as PanelToast[] },
  },
  emits: ["dismiss"],
  setup(props, { emit }) {
    injectCss("fm-toasts", `
.fm-toasts { position: absolute; top: 8px; left: 0; right: 0; z-index: 60; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 0 12px; pointer-events: none; }
.fm-toast {
  pointer-events: auto; display: inline-flex; align-items: center; gap: 6px; max-width: min(400px, 100%);
  padding: 6px 10px 6px 6px; border-radius: 999px; font-size: 10px; font-weight: 600; line-height: 1.35;
  color: var(--fm-fg); background: color-mix(in srgb, var(--fm-bg) 92%, transparent);
  border: 1px solid var(--tone, var(--fm-accent));
  box-shadow: 0 4px 16px rgba(0, 0, 0, .25); animation: fm-toast-in .18s ease-out;
  white-space: nowrap; overflow: hidden;
}
.fm-toast > .fm-ic { color: var(--tone, var(--fm-accent)); }
.fm-toast > span { overflow: hidden; text-overflow: ellipsis; }
.fm-toast.success { --tone: var(--oc-success, hsl(142 70% 32%)); }
.fm-toast.error { --tone: var(--fm-danger); }
.fm-toast.info { --tone: var(--oc-info, #0284c7); }
@keyframes fm-toast-in { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: none; } }
`);
    const iconFor = (tone: ToastTone) => tone === "success" ? "check" : tone === "error" ? "warn" : "info";
    return () => {
      if (!props.items.length) return null;
      return h("div", { class: "fm-toasts", role: "status", "aria-live": "polite" }, props.items.map(tst => h("button", {
        key: tst.id, class: `fm-toast ${  tst.tone}`, title: tst.text,
        onClick: () => { emit("dismiss", tst.id); },
      }, [h(Icon, { name: iconFor(tst.tone), cls: "sm" }), h("span", tst.text)])));
    };
  },
});
