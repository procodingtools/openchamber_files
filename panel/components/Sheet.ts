// Sheet: the bottom-sheet modal (all dialog kinds).
import { defineComponent, h, ref, watch, nextTick, type VNode, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { Icon } from "./controls";
import { store as S } from "../state";
import { base, cwdAbs, dirOf, displayPath, join, norm } from "../paths";
import { HUE, visual } from "../icons";
import { esc, fmtSize, fmtTime, errMsg, friendlyErr } from "../util";
import { t } from "../i18n";
import { uStat, copyText, asRecord, asString, storeSet, dirSizeFor, ensureDirSize, type StatInfo } from "../api";
import { closeModal, closeAllTabs, closeTab, askModal, closeDrop, openFile } from "../tabs";
import { doCreate, doRename, doDelete, doMkdirMove, doZip, doDownload, doExtract, attachFile, summarizeFile, askAgent, copyFileText, doPaste, pickFiles, doGitRollback } from "../ops";
import { navTo, applyView, isDirPath } from "../nav";
import { canAttachSync, attachDisabledKey } from "../canAttach";
import { ctxItems } from "../ctx";
import { dirCountsText, selectAll } from "../files";
import type { ModalState, MI } from "../types";

export const MenuList = defineComponent({
  name: "MenuList",
  props: {
    items: { type: Array as () => MI[], required: true },
    keepOpen: { type: Boolean, default: false },
    flyout: { type: Boolean, default: false },
    openIndex: { type: Number, default: -1 },
  },
  emits: {
    done: (fn: (() => void) | undefined) => fn === undefined || typeof fn === "function",
    group: (p: { index: number; item: MI; anchor: HTMLElement }) => !!p?.anchor && !!p?.item,
    ungroup: () => true,
  },
  setup(props, { emit }) {
    injectCss("fm-menu", `
.fm-menu { display: flex; flex-direction: column; margin-top: 2px; }
.fm-mi { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 46px; padding: 0 10px; border-radius: 10px; text-align: left; font-size: 13.6px; }
.fm-mi:hover { background: var(--fm-fill); }
.fm-mi .fm-i { color: var(--fm-muted); width: 16px; height: 16px; }
.fm-mi .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.fm-mi .tx small { font-size: 11px; color: var(--fm-muted); }
.fm-mi.danger, .fm-mi.danger .fm-i { color: var(--fm-danger-text); }
.fm-mi:disabled { opacity: .4; }
.fm-mi .fm-chev { margin-left: auto; transition: transform .12s; }
.fm-mi .fm-chev .fm-i { width: 14px; height: 14px; }
.fm-mi[aria-expanded="true"] .fm-chev { transform: rotate(90deg); }
.fm-mi.sub { padding-left: 36px; }
.fm-mi.open { background: var(--fm-fill); }
.fm-msep { height: 1px; background: var(--fm-border); margin: 6px 6px; }
@media (pointer: coarse) { .fm-mi { min-height: 54px; } }
`);
    const expanded = ref(new Set<number>());
    const leaf = (it: MI, key: string | number, sub: boolean) => h("button", {
      class: `fm-mi${  it.danger ? " danger" : ""}${  sub ? " sub" : ""}`, key,
      disabled: !!it.disabled,
      "aria-disabled": it.disabled ? "true" : undefined,
      onClick: (e: Event) => { e.stopPropagation(); if (it.disabled) return; if (!props.keepOpen) closeModal(); emit("done", it.fn); },
      onMouseenter: () => { if (props.flyout) emit("ungroup"); },
    }, [
      it.icon ? h(Icon, { name: it.icon }) : null,
      h("span", { class: "tx" }, [h("span", it.label), it.sub ? h("small", it.sub) : null]),
    ]);
    return () => h("div", { class: "fm-menu" }, props.items.flatMap((it, i) => {
      if (it.sep) return [h("div", { class: "fm-msep", key: i })];
      if (it.children?.length) {
        if (props.flyout) {
          const open = props.openIndex === i;
          return [h("button", {
            class: `fm-mi${  open ? " open" : ""}`, key: i,
            "aria-haspopup": "true", "aria-expanded": String(open),
            onClick: (e: Event) => { const a = e.currentTarget; if (a instanceof HTMLElement) emit("group", { index: i, item: it, anchor: a }); },
            onMouseenter: (e: Event) => { const a = e.currentTarget; if (a instanceof HTMLElement) emit("group", { index: i, item: it, anchor: a }); },
          }, [
            it.icon ? h(Icon, { name: it.icon }) : null,
            h("span", { class: "tx" }, [h("span", it.label), it.sub ? h("small", it.sub) : null]),
            h(Icon, { name: "chevright", cls: "fm-chev" }),
          ])];
        }
        const open = expanded.value.has(i);
        const head = h("button", {
          class: "fm-mi", key: i,
          "aria-haspopup": "true", "aria-expanded": String(open),
          onClick: (e: Event) => {
            e.stopPropagation();
            const next = new Set(expanded.value);
            if (next.has(i)) next.delete(i); else next.add(i);
            expanded.value = next;
          },
        }, [
          it.icon ? h(Icon, { name: it.icon }) : null,
          h("span", { class: "tx" }, [h("span", it.label), it.sub ? h("small", it.sub) : null]),
          h(Icon, { name: "chevright", cls: "fm-chev" }),
        ]);
        return [head, ...it.children.map((ch, j) => leaf(ch, `${i}-${j}`, true))];
      }
      return [leaf(it, i, false)];
    }));
  },
});

// Shared builders: the narrow bottom sheets and the wide dropdowns render the
// same New / options content from these, so the two surfaces never drift.
const hdr = (title: string, sub?: string) => [h("div", { class: "fm-sheet-title" }, [h("h3", title), sub ? h("div", { class: "fm-sub" }, sub) : null])];

export async function goToPath(raw: string): Promise<void> {
  const path = raw.trim();
  if (!path || S.modalBusy) return;
  const target = norm(join(cwdAbs(), path));
  S.modalBusy = t("dlg.go");
  try {
    const st = await uStat(target);
    if (st.kind === "missing") throw new Error("not found");
    S.modalBusy = null;
    closeModal();
    closeDrop();
    if (st.kind === "directory") await navTo(target);
    else void openFile(target);
  } catch (e: unknown) {
    S.modalBusy = null;
    // The crumb input closes on submit, so its failure belongs to the file
    // list banner (the related view), not a floating toast.
    S.banner = { tone: "error", text: t("dlg.cantGoto", { path: path.slice(0, 120), msg: friendlyErr(e, 140) }) };
  }
}

export function newMenuItems(): MI[] {
  return [
    { icon: "plus", label: t("dlg.newFile"), fn: () => { askModal({ kind: "create", createKind: "file" }); } },
    { icon: "folder", label: t("dlg.newFolder"), sub: S.serviceOk ? undefined : t("dlg.unavailableNow"), fn: () => { askModal({ kind: "create", createKind: "folder" }); } },
    { icon: "upload", label: t("dlg.uploadFiles"), fn: () => { pickFiles(); } },
  ];
}

export function optionsNodes(onMenuDone?: (fn: (() => void) | undefined) => void): VNodeChild[] {
  const done = (fn: (() => void) | undefined) => { if (onMenuDone) onMenuDone(fn); else fn?.(); };
  return [
    switchRow(t("dlg.showHidden"), "", S.showHidden, () => { S.showHidden = !S.showHidden; storeSet("showHidden", S.showHidden); applyView(); }),
    switchRow(t("dlg.gitColors"), "", S.gitColorsOn, () => { S.gitColorsOn = !S.gitColorsOn; storeSet("gitColors", S.gitColorsOn); }),
    h(MenuList, { items: [
      { sep: true, label: "" },
      { icon: "forward", label: t("dlg.gotoPath"), sub: t("dlg.gotoPlaceholder"), fn: () => { S.crumbEdit = true; setTimeout(() => { (document.getElementById("fm-crumb-input") as HTMLInputElement | null)?.focus(); }, 30); } },
      { icon: "selectall", label: t("dlg.selectAll"), fn: selectAll },
      { icon: "paste", label: S.clip ? t("dlg.pasteCount", { n: S.clip.paths.length }) : t("ctx.pasteHere"), disabled: !S.clip, fn: () => { if (S.clip) void doPaste(cwdAbs()); } },
      { icon: "props", label: t("ctx.folderProps"), fn: () => { askModal({ kind: "props", path: cwdAbs(), isDir: true }); } },
      { icon: "chat", label: t("dlg.sessions"), fn: () => { askModal({ kind: "sessions" }); } },
      { icon: "terminal", label: t("dlg.openTerminal"), fn: () => { void import("../api").then(a => a.host.openSurface("terminal")).catch(() => { toastInfo(t("dlg.terminalUnavailable")); }); } },
    ], onDone: done }),
  ];
}

export const Sheet = defineComponent({
  name: "Sheet",
  setup() {
    injectCss("fm-sheet", `
.fm-overlay { position: absolute; inset: 0; z-index: 50; background: rgb(0 0 0 / .35); display: flex; align-items: flex-end; justify-content: center; animation: fm-fade .15s ease-out; }
.fm-sheet {
  width: 100%; max-width: 560px; max-height: 92%; max-height: 92dvh; display: flex; flex-direction: column; overflow: hidden;
  background: var(--fm-raised); color: var(--fm-fg);
  border-radius: 16px 16px 0 0; padding: 0; box-shadow: 0 -8px 40px rgb(0 0 0 / .25); animation: fm-up .2s ease-out; overscroll-behavior: contain;
  transition: transform .2s ease-out; will-change: transform;
}
.fm-sheet.dragging { transition: none; }
.fm-grab-zone { flex: none; padding: 10px 0 8px; cursor: grab; touch-action: none; }
.fm-grab-zone:active { cursor: grabbing; }
.fm-grab { width: 38px; height: 4px; border-radius: 6px; background: var(--fm-border-strong); margin: 0 auto; }
.fm-sheet-scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; overscroll-behavior-y: contain; touch-action: pan-y; -webkit-overflow-scrolling: touch; padding: 0 14px calc(16px + env(safe-area-inset-bottom, 0px)); }
.fm-app[data-mode="wide"] .fm-overlay { align-items: center; padding: 24px; }
.fm-app[data-mode="wide"] .fm-sheet { width: min(460px, 100%); border-radius: 16px; box-shadow: var(--fm-shadow); }
.fm-app[data-mode="wide"] .fm-grab-zone { display: none; }
.fm-app[data-mode="wide"] .fm-sheet-scroll { padding: 16px; }
.fm-sheet-title { position: sticky; top: 0; z-index: 2; background: var(--fm-raised); padding: 4px 0 8px; cursor: grab; touch-action: none; }
.fm-sheet h3 { margin: 2px 0 2px; font-size: 15.5px; font-weight: 680; }
.fm-sub { color: var(--fm-muted); font-size: 11.5px; word-break: break-all; font-family: var(--fm-mono); margin: 2px 0 0; }
.fm-sheet-head { position: sticky; top: 0; z-index: 2; background: var(--fm-raised); display: flex; align-items: center; gap: 12px; padding: 6px 4px 10px; min-width: 0; cursor: grab; touch-action: none; }
.fm-sheet-head .fm-tile { width: 20px; height: 22px; display: grid; place-items: center;
  background: transparent; color: var(--c, var(--fm-muted)); }
.fm-sheet-head .fm-tile .fm-i { width: 16px; height: 16px; }
.fm-sheet-head .tx { min-width: 0; flex: 1; }
.fm-sheet-head b { display: block; font-size: 14px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fm-sheet-head .tx span { display: block; font-size: 11px; color: var(--fm-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fm-field { display: flex; flex-direction: column; gap: 6px; margin: 12px 0 0; }
.fm-field label { font-size: 11.5px; font-weight: 550; color: var(--fm-muted); }
.fm-field input {
  height: 40px; padding: 0 12px; border-radius: 10px; border: 0; outline: 0; background: var(--fm-fill);
  box-shadow: inset 0 0 0 1.5px transparent; transition: box-shadow .12s, background .12s;
}
.fm-field input:focus { background: var(--fm-bg); box-shadow: inset 0 0 0 1.5px var(--fm-accent); }
.fm-actions { display: flex; gap: 8px; margin-top: 16px; }
.fm-actions .fm-btn { flex: 1; height: 42px; }
.fm-list-plain { margin: 8px 0 0; display: flex; flex-direction: column; gap: 2px; max-height: 32vh; overflow: auto; }
.fm-list-plain div { padding: 7px 10px; border-radius: 10px; background: var(--fm-fill); font-size: 12px; word-break: break-all; font-family: var(--fm-mono); }
.fm-warnbox { margin-top: 12px; padding: 10px 12px; border-radius: 10px; font-size: 12px; background: color-mix(in srgb, var(--fm-danger) 11%, transparent); color: var(--fm-danger-text); }
.fm-warnbox.warn { background: color-mix(in srgb, var(--fm-warn) 14%, transparent); color: var(--oc-warning-text, #92400e); }
.fm-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.fm-chips .fm-chip { height: 30px; padding: 0 12px; font-size: 12px; }
.fm-switch { width: 42px; height: 24px; border-radius: 99px; background: var(--fm-border-strong); position: relative; flex: none; transition: background .15s; }
.fm-switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgb(0 0 0 / .3); transition: transform .15s; }
.fm-switch[aria-checked="true"] { background: var(--fm-accent); }
.fm-switch[aria-checked="true"]::after { transform: translateX(18px); }
.fm-kv { display: grid; grid-template-columns: 90px 1fr; gap: 8px 12px; margin: 10px 0 4px; font-size: 12.5px; }
.fm-kv dt { color: var(--fm-muted); } .fm-kv dd { margin: 0; word-break: break-all; font-variant-numeric: tabular-nums; }
.fm-pre { white-space: pre-wrap; line-height: 1.55; margin: 10px 0 0; max-height: 50vh; overflow: auto; }
.fm-proj { padding: 10px 12px; border-radius: 10px; background: var(--fm-fill); margin-top: 6px; }
.fm-proj b { display: block; } .fm-proj span { font-size: 11px; color: var(--fm-muted); font-family: var(--fm-mono); word-break: break-all; }
.fm-group-label { font-size: 11.5px; font-weight: 600; color: var(--fm-muted); padding: 10px 4px 6px; }
.fm-goto { display: flex; gap: 8px; margin-top: 8px; }
.fm-goto input {
  flex: 1; min-width: 0; height: 40px; padding: 0 12px; border-radius: 10px; border: 0; outline: 0; background: var(--fm-fill);
  box-shadow: inset 0 0 0 1.5px transparent; transition: box-shadow .12s, background .12s; font-family: var(--fm-mono); font-size: 12.5px;
}
.fm-goto input:focus { background: var(--fm-bg); box-shadow: inset 0 0 0 1.5px var(--fm-accent); }
.fm-goto .fm-btn { flex: none; height: 40px; padding: 0 18px; }
`);
    const name = ref("");
    const kv = ref<VNode[]>([h("dt", t("drawer.loading")), h("dd")]);
    const proj = ref<VNode[]>([h("div", { class: "fm-hint" }, t("drawer.loading"))]);
    let shownFor: ModalState | null = null;
    watch(() => S.modal, async (m) => {
      if (!m) { shownFor = null; S.modalError = null; return; }
      const first = shownFor !== m;
      shownFor = m;
      if (!first) return;
      S.modalError = null;
      name.value = m.kind === "rename" ? base(m.path)
        : m.kind === "move" ? cwdAbs()
          : m.kind === "zip" ? `${m.paths.length === 1 && m.paths[0] !== undefined ? base(m.paths[0]) : base(cwdAbs())  }.zip`
            : m.kind === "ask" ? t("op.reviewPrompt", { path: m.path })
              : "";
      await nextTick();
      const i = document.getElementById("m-name") as HTMLInputElement | null;
      if (!i) return;
      i.focus();
      const k = m.kind;
      if (k === "rename") { const dot = i.value.lastIndexOf("."); i.setSelectionRange(0, dot > 0 ? dot : i.value.length); }
      else i.select();
    });
    const field = (label: string, ph = "") => h("div", { class: "fm-field" }, [
      h("label", { for: "m-name" }, label),
      h("input", {
        id: "m-name", value: name.value, placeholder: ph,
        autocomplete: "off", autocapitalize: "off", spellcheck: "false", enterkeyhint: "done",
        onInput: (e: Event) => { name.value = (e.target as HTMLInputElement).value; if (S.modalError) S.modalError = null; },
        onKeydown: (e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); submit(); } },
      }),
    ]);
    const actions = (items: [string, () => void, ("primary" | "danger")?][]) => h("div", { class: "fm-actions" }, items.map(([label, fn, tone]) =>
      h("button", {
        class: `fm-btn${  tone ? ` ${  tone}` : ""  }${S.modalBusy === label ? " busy spin" : ""}`,
        disabled: !!S.modalBusy,
        onClick: () => { if (!S.modalBusy) fn(); },
      }, [
        S.modalBusy === label ? h(Icon, { name: "refresh", cls: "spin" }) : null,
        h("span", S.modalBusy === label ? `${label.replace(/…$/, "")  }…` : label),
      ])));
    const box = (cls: string, text: string) => h("div", { class: `fm-warnbox ${  cls}`, role: "alert" }, text);
    const errBox = () => S.modalError ? box("", S.modalError) : null;
    const submit = () => {
      const m = S.modal; if (!m) return;
      S.modalError = null;
      if (m.kind === "create") void doCreate(m.createKind, name.value);
      else if (m.kind === "rename") void doRename(m.path, name.value);
      else if (m.kind === "move") void doMkdirMove(m.paths, name.value.trim(), m.mode);
      else if (m.kind === "zip") void doZip(m.paths, name.value);
      else if (m.kind === "ask") void askAgent(m.path, name.value);
    };
    // Bottom-sheet drag: grab + sticky headers are always drag surfaces
    // (touch-action none, pointer events). Content scrolls natively; a touch
    // that starts at scroll-top and pulls down passes through to the sheet:
    // the non-passive touchmove below locks the scroller and drags the sheet
    // instead. Release past the threshold dismisses, otherwise it snaps back.
    let sheetEl: HTMLElement | null = null;
    let scrollEl: HTMLElement | null = null;
    let dragging = false;
    let dragStartY = 0;
    let penActive = false;
    let penStartY = 0;
    let penScrollTop = 0;
    let edgeTracking = false;
    let edgeStartY = 0;
    const getSheet = (t: EventTarget | null): HTMLElement | null => {
      if (t instanceof HTMLElement) {
        const s = t.closest(".fm-sheet");
        if (s instanceof HTMLElement) return s;
      }
      return sheetEl;
    };
    const isDragHandle = (t: EventTarget | null): boolean =>
      t instanceof HTMLElement && !!t.closest(".fm-grab-zone, .fm-sheet-title, .fm-sheet-head, .fm-grab");
    const beginDrag = (sheet: HTMLElement, y: number, pid?: number, capTarget?: Element | null) => {
      sheetEl = sheet;
      const sc = sheet.querySelector(".fm-sheet-scroll");
      scrollEl = sc instanceof HTMLElement ? sc : scrollEl;
      dragging = true;
      penActive = false;
      dragStartY = y;
      sheet.classList.add("dragging");
      sheet.style.transform = "";
      if (pid !== undefined && capTarget instanceof HTMLElement) {
        try { capTarget.setPointerCapture(pid); } catch { /* capture unsupported */ }
      }
    };
    const moveDrag = (y: number) => {
      if (!dragging || !sheetEl) return;
      const dy = y - dragStartY;
      const clamped = dy < 0 ? dy * 0.15 : dy;
      sheetEl.style.transform = clamped === 0 ? "" : `translateY(${clamped}px)`;
    };
    const finishDrag = (y: number) => {
      if (!dragging) { penActive = false; return; }
      dragging = false;
      penActive = false;
      const el = sheetEl;
      sheetEl = null;
      if (!el) return;
      el.classList.remove("dragging");
      const dy = y - dragStartY;
      el.style.transform = "";
      if (dy > 110) closeModal();
    };
    const onSheetDown = (e: PointerEvent) => {
      if (S.wide) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      const sheet = getSheet(e.currentTarget);
      if (!sheet) return;
      if (isDragHandle(t)) {
        e.preventDefault();
        beginDrag(sheet, e.clientY, e.pointerId, e.currentTarget instanceof Element ? e.currentTarget : null);
        return;
      }
      // Touch edge passthrough owns touch; pointer delegation only tracks pen
      // here so a pen pull at scroll-top can hand off to the sheet.
      if (e.pointerType === "pen") {
        const sc = sheet.querySelector(".fm-sheet-scroll");
        scrollEl = sc instanceof HTMLElement ? sc : null;
        sheetEl = sheet;
        penActive = true;
        penStartY = e.clientY;
        penScrollTop = scrollEl?.scrollTop ?? 0;
      }
    };
    const onSheetMove = (e: PointerEvent) => {
      if (dragging && sheetEl) {
        e.preventDefault();
        moveDrag(e.clientY);
        return;
      }
      if (penActive && e.pointerType === "pen" && sheetEl && scrollEl) {
        const dy = e.clientY - penStartY;
        if (dy > 10 && penScrollTop <= 0 && scrollEl.scrollTop <= 0) {
          beginDrag(sheetEl, penStartY, e.pointerId, e.currentTarget instanceof Element ? e.currentTarget : null);
          moveDrag(e.clientY);
          e.preventDefault();
        } else if (scrollEl.scrollTop > 0) {
          penActive = false;
        }
      }
    };
    const onSheetUp = (e: PointerEvent) => {
      if (dragging) { finishDrag(e.clientY); return; }
      penActive = false;
    };
    const canScrollUp = (target: EventTarget | null, root: HTMLElement): boolean => {
      if (target instanceof HTMLElement && !!target.closest("input, textarea, select, [contenteditable]")) return true;
      let n = target instanceof HTMLElement ? target : null;
      while (n && n !== root) {
        if (n.scrollTop > 0) return true;
        n = n.parentElement;
      }
      return root.scrollTop > 0;
    };
    const onEdgeTouchStart = (e: TouchEvent) => {
      if (S.wide || dragging) return;
      if (isDragHandle(e.target)) return;
      const t = e.touches[0];
      if (!t) return;
      const sc = e.currentTarget;
      if (!(sc instanceof HTMLElement)) return;
      scrollEl = sc;
      const sheet = sc.closest(".fm-sheet");
      sheetEl = sheet instanceof HTMLElement ? sheet : null;
      if (!sheetEl) return;
      edgeTracking = true;
      edgeStartY = t.clientY;
    };
    const onEdgeTouchMove = (e: TouchEvent) => {
      if (!edgeTracking || S.wide) return;
      const t = e.touches[0];
      if (!t || !(scrollEl && sheetEl)) return;
      if (dragging) {
        const dy = t.clientY - dragStartY;
        sheetEl.style.transform = dy <= 0 ? "" : `translateY(${dy}px)`;
        scrollEl.scrollTop = 0;
        e.preventDefault();
        return;
      }
      const dy = t.clientY - edgeStartY;
      if (dy <= 8) return;
      if (canScrollUp(e.target, scrollEl)) return;
      dragging = true;
      dragStartY = edgeStartY;
      sheetEl.classList.add("dragging");
      sheetEl.style.transform = `translateY(${dy}px)`;
      scrollEl.scrollTop = 0;
      e.preventDefault();
    };
    const onEdgeTouchEnd = (e: TouchEvent) => {
      if (!edgeTracking) return;
      edgeTracking = false;
      if (!dragging || !sheetEl) return;
      const t = e.changedTouches[0];
      const y = t ? t.clientY : dragStartY;
      const el = sheetEl;
      const dy = y - dragStartY;
      dragging = false;
      sheetEl = null;
      el.classList.remove("dragging");
      el.style.transform = "";
      if (dy > 110) closeModal();
    };
    const mountScroll = (el: unknown) => {
      if (!(el instanceof HTMLElement)) return;
      el.addEventListener("touchstart", onEdgeTouchStart, { passive: true });
      el.addEventListener("touchmove", onEdgeTouchMove, { passive: false });
      el.addEventListener("touchend", onEdgeTouchEnd);
      el.addEventListener("touchcancel", onEdgeTouchEnd);
    };
    const unmountScroll = (el: unknown) => {
      if (!(el instanceof HTMLElement)) return;
      el.removeEventListener("touchstart", onEdgeTouchStart);
      el.removeEventListener("touchmove", onEdgeTouchMove);
      el.removeEventListener("touchend", onEdgeTouchEnd);
      el.removeEventListener("touchcancel", onEdgeTouchEnd);
    };
    // A modal switch while a drag is settling must never leave a stale
    // translate on the reused sheet element.
    watch(() => S.modal, () => {
      if (dragging) return;
      sheetEl = null;
      scrollEl = null;
      penActive = false;
      edgeTracking = false;
      const el = document.querySelector(".fm-sheet");
      if (el instanceof HTMLElement) { el.classList.remove("dragging"); el.style.transform = ""; }
    });
    return () => {
      const m = S.modal;
      if (!m) return null;
      // wide mode uses anchored dropdowns for these, never bottom sheets
      if (S.wide && (m.kind === "newmenu" || m.kind === "options")) return null;
      let body: VNodeChild[];
      if (m.kind === "create") {
        const folder = m.createKind === "folder";
        body = [
          ...hdr(folder ? t("dlg.newFolderTitle") : t("dlg.newFileTitle"), t("dlg.inFolder", { path: displayPath(cwdAbs()) })),
          field(t("dlg.nameLabel"), folder ? t("dlg.folderPlaceholder") : t("dlg.filePlaceholder")),
          folder && !S.serviceOk ? box("warn", t("dlg.foldersUnavailable")) : null,
          errBox(),
          actions([[t("dlg.cancel"), () => { closeModal(); }], [t("dlg.create"), submit, "primary"]]),
        ];
      } else if (m.kind === "rename") {
        body = [
          ...hdr(t("dlg.rename"), displayPath(m.path)),
          field(t("dlg.newName")),
          !S.serviceOk ? box("warn", t("dlg.renameUnavailable")) : null,
          errBox(),
          actions([[t("dlg.cancel"), () => { closeModal(); }], [t("dlg.rename"), submit, "primary"]]),
        ];
      } else if (m.kind === "delete") {
        const ps = m.paths;
        body = [
          ...hdr(ps.length === 1 ? t("dlg.deleteTitleSingle", { n: 1 }) : t("dlg.deleteTitlePlural", { n: ps.length })),
          h("div", { class: "fm-list-plain" }, [
            ...ps.slice(0, 12).map(p => h("div", displayPath(p))),
            ps.length > 12 ? h("div", t("dlg.andMore", { n: ps.length - 12 })) : null,
          ]),
          box("", t("dlg.cannotUndo")),
          !S.serviceOk ? box("warn", t("dlg.deleteUnavailable")) : null,
          errBox(),
          actions([[t("dlg.cancel"), () => { closeModal(); }], [t("dlg.delete"), () => { S.modalError = null; void doDelete(ps); }, "danger"]]),
        ];
      } else if (m.kind === "gitrollback") {
        const ps = m.paths;
        body = [
          ...hdr(t("dlg.gitRollbackTitle")),
          h("div", { class: "fm-list-plain" }, [
            ...ps.slice(0, 12).map(p => h("div", displayPath(p))),
            ps.length > 12 ? h("div", t("dlg.andMore", { n: ps.length - 12 })) : null,
          ]),
          box("", t("dlg.gitRollbackBody", { n: ps.length })),
          !S.serviceOk ? box("warn", t("dlg.gitRollbackUnavailable")) : null,
          errBox(),
          actions([[t("dlg.cancel"), () => { closeModal(); }], [t("dlg.gitRollbackConfirm"), () => { S.modalError = null; closeModal(); void doGitRollback(ps); }, "danger"]]),
        ];
      } else if (m.kind === "move") {
        body = [
          ...hdr(m.mode === "copy" ? t("dlg.copyTitle", { n: m.paths.length }) : t("dlg.moveTitle", { n: m.paths.length })),
          field(t("dlg.destLabel")),
          errBox(),
          actions([[t("dlg.cancel"), () => { closeModal(); }], [m.mode === "copy" ? t("dlg.copy") : t("dlg.move"), submit, "primary"]]),
        ];
      } else if (m.kind === "zip") {
        body = [
          ...hdr(t("dlg.zipTitle", { n: m.paths.length })),
          field(t("dlg.archiveName")),
          !S.serviceOk ? box("warn", t("dlg.zipUnavailable")) : null,
          errBox(),
          actions([[t("dlg.cancel"), () => { closeModal(); }], [t("dlg.zip"), submit, "primary"]]),
        ];
      } else if (m.kind === "download") {
        const single = m.paths.length === 1 ? m.paths[0] ?? null : null;
        const dirLike = !!single && (isDirLike(single) || isDirPath(single));
        const check = single ? canAttachSync(single, { isDir: dirLike }) : null;
        const items: MI[] = [
          { icon: "download", label: t("dlg.tryAgain"), fn: () => { closeModal(); void doDownload(m.paths); } },
        ];
        if (single && !S.tabs.has(single) && !dirLike && check?.ok) {
          items.push(
            { icon: "open", label: t("dlg.openPreview"), fn: () => { closeModal(); void openFile(single); } },
            { icon: "copy", label: t("dlg.copyFullText"), fn: () => { void copyFileText(single); } },
            { icon: "link", label: t("ctx.attach"), fn: () => { void attachFile(single); } },
          );
        } else if (single) {
          const reason = check && !check.ok ? t(attachDisabledKey(check.reason)) : undefined;
          items.push(
            { icon: "link", label: t("ctx.attach"), sub: reason, disabled: !check?.ok, fn: () => { void attachFile(single); } },
          );
          if (!dirLike && !S.tabs.has(single)) {
            items.push(
              { icon: "open", label: t("dlg.openPreview"), fn: () => { closeModal(); void openFile(single); } },
              { icon: "copy", label: t("dlg.copyFullText"), fn: () => { void copyFileText(single); } },
            );
          }
          if (dirLike || S.tabs.has(single)) {
            items.push({ icon: "unarchive", label: t("dlg.extractServer"), fn: () => { closeModal(); if (single) void doExtract(single); else toastInfo(t("dlg.selectArchive")); } });
          }
        } else {
          items.push({ icon: "unarchive", label: t("dlg.extractServer"), fn: () => { closeModal(); if (single) void doExtract(single); else toastInfo(t("dlg.selectArchive")); } });
        }
        body = [
          ...hdr(t("dlg.downloadOptions"), single ? displayPath(single) : t("list.items", { n: m.paths.length })),
          h("div", { class: "fm-hint" }, t("dlg.sandboxHint")),
          h(MenuList, { items, onDone: (fn: (() => void) | undefined) => { fn?.(); } }),
          actions([[t("dlg.close"), () => { closeModal(); }]]),
        ];
      } else if (m.kind === "attachlog") {
        const retryBlocked = m.paths.some((p) => !canAttachSync(p, {}).ok);
        body = [
          ...hdr(t("dlg.attachStatus"), t("dlg.attachSteps")),
          h("div", { class: "fm-pre mono" }, esc(m.log.join("\n")).slice(0, 6000)),
          h(MenuList, { items: [
            { icon: "refresh", label: t("dlg.retryAttach"), sub: retryBlocked ? t("op.attachDisabledBinary") : undefined, disabled: retryBlocked, fn: () => { closeModal(); reattach(m.paths); } },
            { icon: "copy", label: t("dlg.copyLog"), fn: () => { copyText(m.log.join("\n")); } },
          ], onDone: (fn: (() => void) | undefined) => { fn?.(); } }),
          actions([[t("dlg.close"), () => { closeModal(); }]]),
        ];
      } else if (m.kind === "ask") {
        body = [
          ...hdr(t("dlg.askTitle", { name: base(m.path) })),
          field(t("dlg.messageLabel")),
          actions([[t("dlg.cancel"), () => { closeModal(); }], [t("dlg.send"), submit, "primary"]]),
        ];
      } else if (m.kind === "discard") {
        const names = m.all ? [...S.tabs.values()].filter(t => t.dirty).map(t => t.path) : (m.paths ?? []);
        body = [
          ...hdr(t("dlg.discardTitle")),
          h("div", { class: "fm-list-plain" }, names.map(p => h("div", base(p)))),
          actions([
            [t("dlg.keepEditing"), () => { closeModal(); }],
            [t("dlg.discard"), () => { S.modal = null; if (m.all) closeAllTabs(true); else { const dp = m.paths?.[0]; if (dp !== undefined) closeTab(dp, true); else closeModal(); } }, "danger"],
          ]),
        ];
      } else if (m.kind === "props") {
        // File stat and folder size race in parallel on separate calls; the
        // dialog paints each as soon as it lands. The kind hint lets known
        // folders start the size fetch without waiting for stat; unknown
        // paths fall back to stat-then-size. Repaints stop once this dialog
        // is no longer the open one.
        let pst: StatInfo | null = null;
        const paintProps = () => {
          const st = pst;
          if (!st || S.modal !== m) return;
          if (st.kind !== "directory") {
            const dd: VNode[] = [
              h("dt", t("dlg.kind")), h("dd", esc(st.kind)),
              h("dt", t("dlg.size")), h("dd", fmtSize(st.size)),
              h("dt", t("dlg.modified")), h("dd", fmtTime(st.mtime)),
            ];
            if (st.mode !== undefined) dd.push(h("dt", t("dlg.mode")), h("dd", esc(String(st.mode))));
            kv.value = dd;
            return;
          }
          const ds = dirSizeFor(m.path);
          const dd: VNode[] = [
            h("dt", t("dlg.kind")), h("dd", esc(st.kind)),
            h("dt", t("dlg.size")), h("dd", ds && ds.checkedAt > 0 && !ds.error ? fmtSize(ds.size) : "…"),
            h("dt", t("dlg.modified")), h("dd", fmtTime(st.mtime)),
          ];
          if (st.mode !== undefined) dd.push(h("dt", t("dlg.mode")), h("dd", esc(String(st.mode))));
          const counts = ds && ds.checkedAt > 0 && !ds.error ? t("dlg.dirCounts", { counts: dirCountsText(ds) }) : "…";
          dd.push(h("dt", t("dlg.contents")), h("dd", ds !== undefined && ds.truncated && ds.checkedAt > 0 && !ds.error ? `${counts} · ${t("dlg.dirTruncated")}` : counts));
          kv.value = dd;
        };
        if (m.isDir === true) void ensureDirSize(m.path).then(paintProps);
        void uStat(m.path).then((st) => {
          pst = st;
          paintProps();
          if (st.kind === "directory") void ensureDirSize(m.path).then(paintProps);
        });
        body = [
          ...hdr(t("dlg.propsTitle"), displayPath(m.path)),
          h("dl", { class: "fm-kv" }, kv.value),
          h(MenuList, { items: (() => {
            const check = canAttachSync(m.path, { isDir: m.isDir === true });
            return [
              { icon: "link", label: t("ctx.copyPath"), fn: () => { copyText(m.path); } },
              { icon: "link", label: t("ctx.attach"), sub: check.ok ? undefined : t(attachDisabledKey(check.reason)), disabled: !check.ok, fn: () => { void attachFile(m.path); } },
              ...(m.isDir === true ? [] : [
                { icon: "sparkles", label: t("ctx.summarize"), fn: () => { void summarizeFile(m.path); } },
              ]),
            ];
          })(), onDone: (fn: (() => void) | undefined) => { fn?.(); } }),
          actions([[t("dlg.close"), () => { closeModal(); }]]),
        ];
      } else if (m.kind === "info") {
        body = [
          ...hdr(m.title),
          h("div", { class: "fm-pre" }, esc(m.body).slice(0, 6000)),
          actions([[t("dlg.copy"), () => { copyText(m.body); }], [t("dlg.close"), () => { closeModal(); }, "primary"]]),
        ];
      } else if (m.kind === "summary") {
        // Opens immediately with a skeleton; ops fills body/error in place
        // while this same modal object is open. Closing drops the late
        // result, so no summary ever pops up after dismiss.
        const done = m.body !== null && !m.error;
        const text = m.body ?? "";
        const loading: VNode[] = [0, 1, 2].map((i) => h("div", {
          class: "fm-skel", key: `sum${i}`,
          innerHTML: "<i></i><b></b>", style: { "--w": `${34 + ((i * 23) % 40)}%` },
        }));
        body = [
          ...hdr(m.title, displayPath(m.path)),
          m.error ? box("", m.error)
            : done ? h("div", { class: "fm-pre" }, esc(text).slice(0, 6000))
              : [...loading, h("div", { class: "fm-hint" }, t("op.summarizing", { name: base(m.path) }))],
          actions(done
            ? [[t("dlg.copy"), () => { copyText(text); }], [t("dlg.close"), () => { closeModal(); }, "primary"]]
            : [[t("dlg.close"), () => { closeModal(); }]]),
        ];
      } else if (m.kind === "newmenu") {
        body = [
          ...hdr(t("dlg.createOrUpload"), t("dlg.inFolder", { path: displayPath(cwdAbs()) })),
          h(MenuList, { items: newMenuItems(), onDone: (fn: (() => void) | undefined) => { fn?.(); } }),
        ];
      } else if (m.kind === "options") {
        body = [
          ...hdr(t("app.viewOptions"), displayPath(cwdAbs())),
          ...optionsNodes(),
        ];
      } else if (m.kind === "sessions") {
        void (async () => {
          try {
            const host = (await import("../api")).host;
            const projs = await host.listProjects();
            const rawProjects: unknown = projs.projects;
            const list = Array.isArray(rawProjects) ? rawProjects : [];
            proj.value = list.length
              ? list.map((p) => {
                  const rec = asRecord(p);
                  const projName = asString(rec?.name) || asString(rec?.id) || "";
                  const projDir = asString(rec?.directory) || "";
                  return h("div", { class: "fm-proj" }, [h("b", projName), h("span", projDir)]);
                })
              : [h("div", { class: "fm-hint" }, t("dlg.noProjects"))];
          } catch (e: unknown) {
            proj.value = [h("div", { class: "fm-hint" }, t("dlg.sessionsUnavailable", { msg: errMsg(e, 140) }))];
          }
        })();
        body = [
          ...hdr(t("dlg.sessions"), S.sessionTitle ? t("dlg.currentSession", { title: S.sessionTitle }) : undefined),
          h("div", {}, proj.value),
          actions([[t("dlg.close"), () => { closeModal(); }]]),
        ];
      } else {
        // ctx is the only remaining sheet variant once the kinds above match
        const ps = m.paths;
        const single = ps.length === 1 ? ps[0] ?? null : null;
        const isDir = !!single && (m.isTree || isDirLike(single));
        const isBlank = ps.length === 0 && !m.isTree;
        const blankName = isBlank ? (base(cwdAbs()) || displayPath(cwdAbs())) : null;
        const v = single ? visual({ name: base(single), kind: isDir ? "directory" : "file" })
          : isBlank ? visual({ name: blankName ?? "", kind: "directory" })
          : { icon: "selectall", c: HUE.dir };
        body = [
          h("div", { class: "fm-sheet-head" }, [
            h("span", { class: "fm-tile", style: { "--c": v.c } }, [h(Icon, { name: v.icon })]),
            h("div", { class: "tx" }, [
              h("b", single ? base(single) : isBlank && blankName ? blankName : t("dlg.itemsSelected", { n: ps.length })),
              h("span", single ? displayPath(dirOf(single)) : displayPath(cwdAbs())),
            ]),
          ]),
          h(MenuList, { items: ctxItems(ps, !!m.isTree), onDone: (fn: (() => void) | undefined) => { fn?.(); } }),
        ];
      }
      return h("div", {
        class: "fm-overlay",
        onClick: (e: Event) => { if (e.target === e.currentTarget) closeModal(); },
      }, [
        h("div", {
          class: "fm-sheet", role: "dialog", "aria-modal": "true",
          onPointerdown: onSheetDown, onPointermove: onSheetMove, onPointerup: onSheetUp, onPointercancel: onSheetUp,
        }, [
          h("div", { class: "fm-grab-zone", "aria-hidden": "true" }, [h("div", { class: "fm-grab" })]),
          h("div", {
            class: "fm-sheet-scroll",
            onVnodeMounted: ({ el }) => { mountScroll(el); },
            onVnodeUnmounted: ({ el }) => { unmountScroll(el); },
          }, body),
        ]),
      ]);
    };
  },
});
function switchRow(label: string, sub: string, on: boolean, fn: () => void) {
  return h("button", {
    class: "fm-mi", role: "switch", "aria-checked": String(on),
    onClick: fn,
  }, [
    h("span", { class: "tx" }, [h("span", label), sub ? h("small", sub) : null]),
    h("span", { class: "fm-switch", "aria-checked": String(on) }),
  ]);
}
function isDirLike(p: string): boolean { return p.endsWith("/"); }
function toastInfo(m: string): void { void import("../api").then(a => { a.toast("info", m); }).catch(() => undefined); }
function reattach(paths: string[]): void { void import("../ops").then(o => o.attachFiles(paths)).catch(() => undefined); }
