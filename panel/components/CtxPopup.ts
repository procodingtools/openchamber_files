// CtxPopup: desktop (wide) context menu positioned at the pointer, plus the
// wide-mode New / options dropdowns (narrow surfaces use sheets instead).
import { defineComponent, h, nextTick, ref, watch, onBeforeUnmount } from "vue";
import { injectCss } from "../css";
import { MenuList, newMenuItems, optionsNodes } from "./Sheet";
import { editorToggles } from "./EditorPane";
import { store as S } from "../state";
import { ctxItems, closeCtx } from "../ctx";
import { closeDrop } from "../tabs";
import type { MI } from "../types";

export const CtxPopup = defineComponent({
  name: "CtxPopup",
  setup() {
    injectCss("fm-pop", `
.fm-pop { position: fixed; z-index: 60; min-width: 220px; max-width: 290px; max-height: 80vh; overflow: auto; padding: 5px; border-radius: 16px; background: var(--fm-raised); box-shadow: var(--fm-shadow); animation: fm-fade .1s ease-out; }
.fm-pop .fm-mi { min-height: 32px; font-size: 12.5px; gap: 10px; padding: 0 10px; border-radius: 6px; }
.fm-pop .fm-mi .fm-i { width: 15px; height: 15px; }
.fm-pop.fm-sub { min-width: 200px; }
`);
    // Dismissal listens in the capture phase so the outside click never reaches
    // whatever is underneath: the first click only closes the menu, it must
    // not also open/select/activate the file that was clicked. Item clicks
    // are owned by MenuList (bubble → onDone closes then runs fn), so the
    // capture phase must not close first and drop the action; ⋯ buttons pass
    // through so jumping straight to another file's menu keeps working.
    // Scrollbar interaction must never dismiss: dragging or clicking the
    // popup's own scrollbar reports a click inside .fm-pop on some platforms,
    // which would otherwise close the menu instead of scrolling it.
    let pop: HTMLElement | null = null;
    const onDocClick = (e: Event) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest(".fm-mi")) return;
      // DropMenu owns its own clicks: a capture swallow here would stop the
      // event before a tools toggle (or menu item) ever receives it.
      if (el?.closest(".fm-drop")) return;
      if (el?.closest(".fm-pop")) {
        if (pop && e instanceof MouseEvent) {
          const r = pop.getBoundingClientRect();
          const vBarW = r.width - pop.clientWidth;
          const hBarH = r.height - pop.clientHeight;
          if (vBarW > 0 && e.clientX >= r.left + pop.clientWidth) return;
          if (hBarH > 0 && e.clientY >= r.top + pop.clientHeight) return;
        }
        closeCtx(); return;
      }
      if (el?.closest(".fm-more-btn")) return;
      e.stopPropagation();
      e.preventDefault();
      closeCtx();
    };
    let ro: ResizeObserver | null = null;
    let subRo: ResizeObserver | null = null;
    // Open flyout submenu state: the parent item renders in the main popup,
    // its children in a second popup anchored to the parent row's right edge.
    const sub = ref<{ index: number; items: MI[]; x: number; y: number; ax: number } | null>(null);
    let subEl: HTMLElement | null = null;
    const disarm = () => {
      document.removeEventListener("click", onDocClick, true);
      window.removeEventListener("resize", onViewportChange);
      try { visualViewport?.removeEventListener("resize", onViewportChange); } catch { /* visualViewport unavailable */ }
      ro?.disconnect(); ro = null;
      subRo?.disconnect(); subRo = null;
    };
    // The popup div persists while jumping straight from one file's menu to
    // another's (patched, not remounted), so placement always reads the live
    // menu — a closure over mount-time coords would teleport it back to where
    // a previous menu was whenever the content size settles.
    const vpSize = () => {
      const vv = typeof visualViewport !== "undefined" ? visualViewport : null;
      return { w: vv?.width ?? innerWidth, h: vv?.height ?? innerHeight };
    };
    const placePop = () => {
      const c = S.ctx;
      if (!c || !pop?.isConnected) return;
      const r = pop.getBoundingClientRect();
      const vp = vpSize();
      const left = Math.max(8, Math.min(c.x, vp.w - r.width - 8));
      const top = Math.max(8, Math.min(c.y, vp.h - r.height - 8));
      // No-op when unchanged: ResizeObserver + resize listeners would
      // otherwise ping-pong style writes into new observations.
      if (pop.style.left === `${left  }px` && pop.style.top === `${top  }px`) return;
      pop.style.left = `${left  }px`;
      pop.style.top = `${top  }px`;
    };
    const onViewportChange = () => { if (S.ctx) { placePop(); placeSub(); } };
    const openSub = (p: { index: number; item: MI; anchor: HTMLElement }) => {
      const r = p.anchor.getBoundingClientRect();
      sub.value = { index: p.index, items: p.item.children ?? [], x: r.right + 6, y: r.top, ax: r.left };
      void nextTick(placeSub);
    };
    const placeSub = () => {
      const s = sub.value;
      if (!s || !subEl?.isConnected) return;
      const r = subEl.getBoundingClientRect();
      const vp = vpSize();
      // Prefer the right side; flip left when it would overflow.
      let left = s.x;
      if (left + r.width > vp.w - 8) left = Math.max(8, s.ax - r.width - 6);
      const top = Math.max(8, Math.min(s.y, vp.h - r.height - 8));
      if (subEl.style.left !== `${left  }px`) subEl.style.left = `${left  }px`;
      if (subEl.style.top !== `${top  }px`) subEl.style.top = `${top  }px`;
    };
    const mountSub = ({ el }: { el: unknown }) => {
      if (!(el instanceof HTMLElement)) return;
      subEl = el;
      placeSub();
      if (typeof ResizeObserver !== "undefined") {
        subRo?.disconnect();
        subRo = new ResizeObserver(placeSub);
        subRo.observe(el);
      }
    };
    const unmountSub = () => { if (subEl && !subEl.isConnected) subEl = null; };
    watch(() => S.ctx, (c) => {
      sub.value = null;
      if (c) {
        setTimeout(() => { if (S.ctx) document.addEventListener("click", onDocClick, true); }, 0);
        window.addEventListener("resize", onViewportChange);
        try { visualViewport?.addEventListener("resize", onViewportChange); } catch { /* visualViewport unavailable */ }
        void nextTick(placePop);
      }
      else disarm();
    });
    onBeforeUnmount(disarm);
    return () => {
      const c = S.ctx;
      if (!c) return null;
      const items = ctxItems(c.paths, c.isTree);
      return [h("div", {
        class: "fm-pop",
        style: { left: `${c.x  }px`, top: `${c.y  }px` },
        onVnodeMounted: ({ el }) => {
          if (!(el instanceof HTMLElement)) return;
          pop = el;
          // Clamp synchronously (pre-paint): no flash at the raw pointer spot,
          // and the ResizeObserver only re-clamps later settle growth.
          placePop();
          if (typeof ResizeObserver !== "undefined") {
            ro?.disconnect();
            ro = new ResizeObserver(placePop);
            ro.observe(el);
          }
        },
        onVnodeUpdated: () => {
          // Patches (⋯-to-⋯ jumps, background refreshes) reset style to the
          // raw anchor; re-clamp so a settled menu never jumps off-screen.
          placePop();
        },
        onVnodeUnmounted: () => { if (pop && !pop.isConnected) pop = null; },
      }, [
        h(MenuList, {
          items, flyout: true, openIndex: sub.value?.index ?? -1,
          onDone: (fn: (() => void) | undefined) => { sub.value = null; closeCtx(); fn?.(); },
          onGroup: openSub,
          onUngroup: () => { sub.value = null; },
        }),
      ]),
      sub.value ? h("div", {
        class: "fm-pop fm-sub",
        key: "sub",
        style: { left: `${sub.value.x  }px`, top: `${sub.value.y  }px` },
        onVnodeMounted: mountSub,
        onVnodeUnmounted: unmountSub,
      }, [
        h(MenuList, { items: sub.value.items, onDone: (fn: (() => void) | undefined) => { sub.value = null; closeCtx(); fn?.(); } }),
      ]) : null,
      ];
    };
  },
});

export const DropMenu = defineComponent({
  name: "DropMenu",
  setup() {
    injectCss("fm-drop", `
.fm-drop { position: fixed; z-index: 60; min-width: 260px; max-width: 330px; max-height: 78vh; overflow: auto; padding: 6px; border-radius: 16px; background: var(--fm-raised); box-shadow: var(--fm-shadow); animation: fm-fade .1s ease-out; }
.fm-drop .fm-goto { margin-top: 0; }
.fm-droptools { display: flex; align-items: center; gap: 2px; padding: 2px; }
.fm-droptools .fm-ib { color: var(--fm-muted); }
`);
    // Same capture-and-swallow dismissal as CtxPopup: the outside click only
    // closes the dropdown, it never activates what was clicked. ⋯ buttons
    // pass through so a file menu can open over a closed dropdown. Item
    // clicks are owned by MenuList (bubble → onDone closes then runs fn),
    // so the capture phase must not close first and drop the action.
    const onDocClick = (e: Event) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest(".fm-mi")) return;
      // CtxPopup owns its own clicks, and tools toggles stay open for
      // repeated use: neither may be swallowed here before press runs.
      if (el?.closest(".fm-pop")) return;
      if (el?.closest(".fm-droptools")) return;
      if (el?.closest(".fm-drop")) { closeDrop(); return; }
      if (el?.closest(".fm-more-btn")) { closeDrop(); return; }
      e.stopPropagation();
      e.preventDefault();
      closeDrop();
    };
    let ro: ResizeObserver | null = null;
    const disarm = () => {
      document.removeEventListener("click", onDocClick, true);
      ro?.disconnect(); ro = null;
    };
    // Same live-read placement as CtxPopup: the dropdown div is patched across
    // menu switches, so a mount-time closure would teleport it on settle.
    let dropEl: HTMLElement | null = null;
    const placeDrop = () => {
      const d = S.drop;
      if (!d || !dropEl?.isConnected) return;
      const r = dropEl.getBoundingClientRect();
      dropEl.style.left = `${Math.max(8, Math.min(d.x, innerWidth - r.width - 8))  }px`;
      dropEl.style.top = `${Math.max(8, Math.min(d.y, innerHeight - r.height - 8))  }px`;
    };
    const mountDrop = ({ el }: { el: unknown }) => {
      if (!(el instanceof HTMLElement)) return;
      dropEl = el;
      placeDrop();
      if (typeof ResizeObserver !== "undefined") {
        ro?.disconnect();
        ro = new ResizeObserver(placeDrop);
        ro.observe(el);
      }
    };
    const unmountDrop = () => { if (dropEl && !dropEl.isConnected) dropEl = null; };
    watch(() => S.drop, (d) => {
      if (d) {
        setTimeout(() => { if (S.drop) document.addEventListener("click", onDocClick, true); }, 0);
        void nextTick(placeDrop);
      }
      else disarm();
    });
    onBeforeUnmount(disarm);
    return () => {
      const d = S.drop;
      if (!d) return null;
      if (d.kind === "tools") {
        const tab = S.activeTab === null ? undefined : S.tabs.get(S.activeTab);
        if (tab?.kind !== "text") return null;
        return h("div", {
          class: "fm-drop",
          style: { left: `${d.x  }px`, top: `${d.y  }px`, minWidth: "0" },
          onVnodeMounted: mountDrop,
          onVnodeUnmounted: unmountDrop,
        }, [h("div", { class: "fm-droptools" }, editorToggles(tab))]);
      }
      const kids = d.kind === "newmenu"
        ? [h(MenuList, { items: newMenuItems(), onDone: (fn: (() => void) | undefined) => { closeDrop(); fn?.(); } })]
        : optionsNodes((fn: (() => void) | undefined) => { closeDrop(); fn?.(); });
      return h("div", {
        class: "fm-drop",
        style: { left: `${d.x  }px`, top: `${d.y  }px` },
        onVnodeMounted: mountDrop,
        onVnodeUnmounted: unmountDrop,
      }, kids);
    };
  },
});
