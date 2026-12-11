// Reusable building blocks: icon, icon-button, text-button, chip.
import { defineComponent, h, type PropType } from "vue";
import { injectCss } from "../css";
import { ICONS } from "../icons";

export const Icon = defineComponent({
  name: "FmIcon",
  props: {
    name: { type: String, required: true },
    cls: { type: String, default: "" },
  },
  setup(props) {
    return () => {
      const d = ICONS[props.name] ?? ICONS.file;
      const fill = props.name === "more" || props.name === "moreh" ? " fill" : "";
      return h("span", {
        class: `fm-ic${  fill  }${props.cls ? ` ${  props.cls}` : ""}`,
        innerHTML: `<svg class="fm-i${fill}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`,
      });
    };
  },
});

export const IconButton = defineComponent({
  name: "FmIconButton",
  props: {
    icon: { type: String, required: true },
    title: { type: String, required: true },
    pressed: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    disabled: { type: Boolean, default: false },
    cls: { type: String, default: "" },
  },
  emits: ["press"],
  setup(props, { emit }) {
    return () => h("button", {
      class: `fm-ib${  props.cls ? ` ${  props.cls}` : ""}`,
      title: props.title,
      "aria-label": props.title,
      "aria-pressed": props.pressed === undefined ? undefined : String(props.pressed),
      disabled: props.disabled,
      onClick: (e: Event) => { e.stopPropagation(); emit("press", e); },
      innerHTML: `<svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[props.icon] ?? ICONS.file}</svg>`,
    });
  },
});

export const TextButton = defineComponent({
  name: "FmTextButton",
  props: {
    label: { type: String, required: true },
    icon: { type: String, default: "" },
    cls: { type: String, default: "" },
    title: { type: String, default: "" },
    disabled: { type: Boolean, default: false },
  },
  emits: ["press"],
  setup(props, { emit }) {
    return () => h("button", {
      class: `fm-btn${  props.cls ? ` ${  props.cls}` : ""}`,
      title: props.title || undefined,
      disabled: props.disabled,
      onClick: (e: Event) => { e.stopPropagation(); emit("press", e); },
    }, [
      props.icon ? h(Icon, { name: props.icon }) : null,
      h("span", props.label),
    ]);
  },
});

export const ChipButton = defineComponent({
  name: "FmChipButton",
  props: {
    label: { type: String, required: true },
    icon: { type: String, default: "" },
    accent: { type: Boolean, default: false },
    pressed: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    title: { type: String, default: "" },
  },
  emits: ["press"],
  setup(props, { emit }) {
    return () => h("button", {
      class: `fm-chip${  props.accent ? " accent" : ""}`,
      title: props.title || undefined,
      "aria-pressed": props.pressed === undefined ? undefined : String(props.pressed),
      onClick: (e: Event) => { e.stopPropagation(); emit("press"); },
    }, [
      props.icon ? h(Icon, { name: props.icon, cls: "sm" }) : null,
      h("span", props.label),
    ]);
  },
});

injectCss("fm-controls", `
.fm-ic { display: inline-flex; flex: none; }
.fm-ic .fm-i { pointer-events: none; }
.fm-ib {
  width: var(--fm-ctl); height: var(--fm-ctl); border-radius: 6px; flex: none;
  display: inline-flex; align-items: center; justify-content: center; color: var(--fm-muted);
  transition: background .12s, color .12s;
}
.fm-ib.sm { width: 22px; height: 22px; border-radius: 6px; }
.fm-ib:hover { background: var(--fm-fill-hover); color: var(--fm-fg); }
.fm-ib:active { background: var(--fm-fill-hover); }
.fm-ib:disabled { opacity: .32; pointer-events: none; }
.fm-ib[aria-pressed="true"] { background: var(--fm-accent-soft); color: var(--fm-accent-text); box-shadow: inset 0 0 0 1.5px var(--fm-accent-text); }
.fm-ib[aria-pressed="true"] .fm-i { stroke-width: 2.3; }
.fm-ib[aria-pressed="false"] .fm-i { stroke-width: 1.7; }
.fm-btn {
  height: 32px; padding: 0 12px; border-radius: 10px; background: var(--fm-fill);
  font-weight: 600; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  white-space: nowrap; transition: background .12s, opacity .12s;
}
.fm-btn:hover { background: var(--fm-fill-hover); }
.fm-btn.primary { background: var(--fm-accent); color: var(--fm-on-accent); }
.fm-btn.primary:hover { background: color-mix(in srgb, var(--fm-accent) 88%, var(--fm-fg)); }
.fm-btn.danger { background: var(--fm-danger); color: #fff; }
.fm-btn.sm { height: 23px; padding: 0 9px; font-size: 11.5px; border-radius: 6px; }
.fm-btn:disabled { opacity: .45; }
.fm-chip {
  height: 20px; padding: 0 6px; border-radius: 99px; background: var(--fm-fill);
  display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 500; white-space: nowrap; flex: none;
}
.fm-chip:hover { background: var(--fm-fill-hover); }
.fm-chip.accent { background: var(--fm-accent-soft); color: var(--fm-accent-text); }
.fm-chip[aria-pressed="true"] { background: var(--fm-accent-soft); color: var(--fm-accent-text); box-shadow: inset 0 0 0 1.5px var(--fm-accent-text); }
.fm-chip[aria-pressed="true"] .fm-i { stroke-width: 2.3; }
@media (pointer: coarse) {
  .fm-btn, .fm-btn.sm { height: 40px; }
}
`);
