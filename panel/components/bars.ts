// Floating selection bar, New FAB, slim footer, top load bar.
import { defineComponent, h, computed, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { Icon, IconButton, TextButton } from "./controls";
import { store as S } from "../state";
import { cwdAbs } from "../paths";
import { isArchive, fmtSize } from "../util";
import { canAttachSync, attachDisabledKey } from "../canAttach";
import { t } from "../i18n";
import { askModal, dirtyCount, pressAnchor } from "../tabs";
import { doDownload, doExtract, doPaste, attachFiles } from "../ops";
import { isDirPath } from "../nav";
import { copyClip } from "../ctx";
import { toggleSelectAll } from "../files";
import { busyCount } from "../busy";

// ---------- selection action bar ----------
export const ActionBar = defineComponent({
  name: "ActionBar",
  setup() {
    injectCss("fm-bar", `
.fm-bar {
  position: absolute; z-index: 15; left: 7px; right: 7px; bottom: calc(var(--fm-foot) + 6px);
  display: flex; align-items: center; gap: 2px; padding: 5px; border-radius: 16px; background: var(--fm-raised);
  box-shadow: var(--fm-shadow); animation: fm-up .16s ease-out; max-width: 600px; margin: 0 auto;
}
.fm-bar-count { display: flex; align-items: center; gap: 2px; flex: none; padding-right: 5px; border-right: 1px solid var(--fm-border); margin-right: 3px; font-weight: 650; font-variant-numeric: tabular-nums; }
.fm-bar-count .fm-ib { width: 24px; height: 24px; }
.fm-bar-acts { display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; flex: 1; min-width: 0; }
.fm-bar-acts::-webkit-scrollbar { display: none; }
.fm-act {
  flex: none; min-width: 42px; height: 38px; padding: 0 5px; border-radius: 10px; font-size: 10.5px; font-weight: 500;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; white-space: nowrap;
}
.fm-act:hover { background: var(--fm-fill-hover); }
.fm-act .fm-i { width: 16px; height: 16px; }
.fm-act.danger { color: var(--fm-danger-text); }
.fm-act:disabled { opacity: .4; }
.fm-act.accent { color: var(--fm-accent-text); }
.fm-clip-msg { flex: 1; min-width: 0; padding: 0 10px; font-weight: 550; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`);
    const act = (icon: string, label: string, fn: () => void, cls = "", disabled = false, title?: string) =>
      h("button", {
        class: `fm-act ${  cls}`, title: title ?? label, disabled,
        "aria-disabled": disabled ? "true" : undefined,
        onClick: (e: Event) => { e.stopPropagation(); fn(); },
      }, [h(Icon, { name: icon }), h("span", label)]);
    // Every action except All dismisses the bar: paths are snapshotted above,
    // so clearing the selection right after invoking is safe.
    const actClose = (icon: string, label: string, fn: () => void, cls = "", disabled = false, title?: string) =>
      act(icon, label, () => { fn(); S.selection.clear(); }, cls, disabled, title);
    return () => {
      if (S.selection.size) {
        const paths = [...S.selection];
        const single = paths.length === 1 ? paths[0] : null;
        const isArc = !!single && isArchive(single);
        const attachChecks = paths.map((p) => canAttachSync(p, { isDir: isDirPath(p) }));
        const attachBad = attachChecks.find((c) => !c.ok);
        const attachDisabledTitle = attachBad ? t(attachDisabledKey(attachBad.reason)) : undefined;
        return h("div", { class: "fm-bar" }, [
          h("div", { class: "fm-bar-count" }, [
            h(IconButton, { icon: "x", title: t("bar.clearSelection"), onPress: () => { S.selection.clear(); } }),
            h("span", String(paths.length)),
          ]),
          h("div", { class: "fm-bar-acts" }, [
            actClose("paste", t("bar.paste"), () => { if (S.clip) void doPaste(cwdAbs()); }, "accent", !S.clip),
            actClose("download", t("bar.get"), () => { void doDownload(paths); }),
            actClose("archive", t("bar.zip"), () => { askModal({ kind: "zip", paths }); }),
            isArc ? actClose("unarchive", t("bar.extract"), () => { if (single) void doExtract(single); }) : null,
            actClose("copy", t("bar.copy"), () => { copyClip(paths, "copy"); }),
            actClose("scissors", t("bar.cut"), () => { copyClip(paths, "cut"); }),
            actClose("move", t("bar.move"), () => { askModal({ kind: "move", paths, mode: "move" }); }),
            single ? actClose("pencil", t("bar.rename"), () => { askModal({ kind: "rename", path: single }); }) : null,
            actClose("link", t("bar.attach"), () => { void attachFiles(paths); }, "", !!attachBad, attachDisabledTitle),
            act("selectall", t("bar.all"), toggleSelectAll),
            actClose("trash", t("bar.delete"), () => { askModal({ kind: "delete", paths }); }, "danger"),
          ]),
        ]);
      }
      if (S.clip) {
        const n = S.clip.paths.length;
        const msg = S.clip.mode === "cut" ? t("bar.clipboardCut", { n }) : t("bar.clipboardCopied", { n });
        return h("div", { class: "fm-bar" }, [
          h(IconButton, { icon: "x", title: t("bar.clearClipboard"), onPress: () => { S.clip = null; } }),
          h("div", { class: "fm-clip-msg" }, msg),
          h(TextButton, { label: t("bar.pasteHere"), icon: "paste", cls: "primary sm", onPress: () => { void doPaste(cwdAbs()); } }),
        ]);
      }
      return null;
    };
  },
});

// ---------- New FAB ----------
export const Fab = defineComponent({
  name: "Fab",
  setup() {
    injectCss("fm-fab", `
.fm-fab {
  position: absolute; z-index: 14; right: 12px; bottom: calc(var(--fm-foot) + 10px); height: 40px; padding: 0 14px 0 12px; border-radius: 10px;
  background: var(--fm-accent); color: var(--fm-on-accent); font-weight: 650; display: inline-flex; align-items: center; gap: 6px;
  box-shadow: 0 6px 16px color-mix(in srgb, var(--fm-accent) 36%, transparent), 0 2px 5px rgb(0 0 0 / .2);
  transition: transform .12s;
}
.fm-fab:active { transform: scale(.96); }
.fm-fab .fm-i { width: 15px; height: 15px; stroke-width: 2; }
@media (pointer: coarse) { .fm-fab { height: 40px; } }
@container (max-width: 320px) { .fm-fab > span:not(.fm-ic) { display: none; } .fm-fab { padding: 0 12px; gap: 0; } }
/* Narrow columns (<600px of the FAB's nearest container) keep the floating
   button; wider ones use the strip's inline New instead. At app level this
   measures the outer panel, inside .fm-files it measures the files column —
   so split mode (narrow files column, wide outer panel) shows the FAB. */
@container (min-width: 600px) { .fm-fab { display: none; } }
`);
    return () => h("button", {
      class: "fm-fab", title: t("app.newHint"),
      onClick: (e: Event) => { askModal({ kind: "newmenu" }, pressAnchor(e)); },
    }, [h(Icon, { name: "plus" }), h("span", t("app.new"))]);
  },
});

// ---------- footer ----------
export const FooterBar = defineComponent({
  name: "FooterBar",
  setup() {
    injectCss("fm-foot", `
.fm-foot {
  flex: none; height: var(--fm-foot); display: flex; align-items: center; gap: 8px; padding: 0 10px; border-top: 1px solid var(--fm-border);
  font-size: 11px; color: var(--fm-muted); white-space: nowrap; overflow: hidden; font-variant-numeric: tabular-nums;
}
.fm-foot .grow { flex: 1; }
.fm-foot .sep { opacity: .45; }
.fm-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--fm-ok); box-shadow: 0 0 0 3px color-mix(in srgb, var(--fm-ok) 22%, transparent); flex: none; }
.fm-dot.warn { background: var(--fm-warn); box-shadow: 0 0 0 3px color-mix(in srgb, var(--fm-warn) 22%, transparent); }
.fm-foot .fm-chip { height: 18px; font-size: 10.5px; padding: 0 6px; }
.fm-foot .fm-chip .unsaved { width: 6px; height: 6px; border-radius: 50%; background: var(--fm-warn); }
`);
    return () => {
      const parts: VNodeChild[] = [];
      if (S.disk && !S.globalResults) parts.push(h("span", { title: t("bar.folderSizeHint") }, fmtSize(S.disk.used)));
      if (S.wide && S.sessionTitle) {
        if (parts.length) parts.push(h("span", { class: "sep" }, "·"));
        parts.push(h("span", { style: { overflow: "hidden", textOverflow: "ellipsis" } }, S.sessionTitle.slice(0, 40)));
      }
      if (S.tabs.size && !S.editorOpen) {
        const d = dirtyCount();
        parts.push(h("button", {
          class: "fm-chip accent",
          title: t("app.backToEditor"),
          onClick: () => { S.editorOpen = true; },
        }, [
          d ? h("span", { class: "unsaved" }) : h(Icon, { name: "edit", cls: "sm" }),
          h("span", t("app.filesOpen", { n: S.tabs.size })),
        ]));
      }
      parts.push(h("span", { class: "grow" }));
      return h("footer", { class: "fm-foot" }, parts);
    };
  },
});

// ---------- top load bar ----------
export const Loadbar = defineComponent({
  name: "Loadbar",
  setup() {
    injectCss("fm-loadbar", `
#fm-loadbar { display: none; height: 3px; overflow: hidden; background: color-mix(in srgb, var(--fm-accent) 18%, transparent); border-radius: 0 0 6px 6px; flex: none; }
#fm-loadbar i { display: block; height: 100%; width: 32%; border-radius: 99px; background: var(--fm-accent); animation: fm-loadslide 1.1s ease-in-out infinite; }
#fm-loadbar[data-on="1"] { display: block; }
`);
    const on = computed(() => busyCount() > 0);
    return () => h("div", { id: "fm-loadbar", "data-on": on.value ? "1" : "0" }, [h("i")]);
  },
});
