// CodeEditor: gutter + blame gutter + highlighted overlay under a transparent
// textarea, and the find/replace bar. The textarea stays uncontrolled so typing
// never re-renders; external swaps preserve scroll and caret.
import { defineComponent, h, ref, watch, onMounted, onUnmounted, computed, nextTick, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { Icon } from "./controls";
import { ICONS, shortAuthor } from "../icons";
import { store as S } from "../state";
import { base } from "../paths";
import { ensureBlame, toast } from "../api";
import { lineNums, escRe, fmtSize, fmtDate, fmtTime } from "../util";
import { highlight, markedText, HL_MAX } from "../highlight";
import { scheduleAutoSave } from "../tabs";
import type { BlameLine, Tab } from "../types";
import { t as tx } from "../i18n";

export function findAllIn(text: string, q: string, regexOn: boolean): { ranges: [number, number][] } | null {
  if (!q) return { ranges: [] };
  let re: RegExp;
  try { re = new RegExp(regexOn ? q : escRe(q), regexOn ? "gim" : "gi"); }
  catch { return null; }
  const ranges: [number, number][] = [];
  let m: RegExpExecArray | null, guard = 0;
  while ((m = re.exec(text)) && guard++ < 50000) {
    if (!m[0].length) { re.lastIndex++; continue; }
    ranges.push([m.index, m.index + m[0].length]);
  }
  return { ranges };
}

export const CodeEditor = defineComponent({
  name: "CodeEditor",
  props: { tab: { type: Object as () => Tab, required: true } },
  setup(props) {
    injectCss("fm-code", `
.fm-edfoot { flex: none; display: flex; align-items: center; gap: 6px; padding: 4px 10px; border-top: 1px solid var(--fm-border); font-size: 11px; color: var(--fm-muted); white-space: nowrap; overflow: hidden; font-variant-numeric: tabular-nums; }
.fm-find { flex: none; display: flex; flex-direction: column; gap: 4px; padding: 4px 6px; border-bottom: 1px solid var(--fm-border); }
.fm-findrow { display: flex; align-items: center; gap: 4px; min-width: 0; flex-wrap: wrap; }
.fm-findrow .fm-search { flex: 1 1 130px; min-width: 0; height: 28px; }
.fm-findrow .fm-btn { flex: none; }
.fm-find .fm-tog { height: 20px; }
.fm-findcount { flex: none; min-width: 34px; text-align: center; font-size: 11px; color: var(--fm-muted); font-variant-numeric: tabular-nums; }
.fm-findcount.none { color: var(--fm-danger-text); }
mark.fm-hit { background: color-mix(in srgb, var(--fm-accent) 34%, transparent); color: inherit; border-radius: 6px; }
.fm-codehi mark.fm-hit { box-shadow: 0 0 0 1px color-mix(in srgb, var(--fm-accent) 42%, transparent); }
.fm-edwrap { flex: 1; min-height: 0; display: flex; }
.fm-lines {
  flex: none; width: max-content; min-width: calc(2ch + 18px); padding: 8px 6px 8px 4px; text-align: right; overflow: hidden; user-select: none;
  color: var(--fm-muted); font-family: var(--fm-mono); font-size: 12.5px; line-height: 1.5;
  background: var(--fm-fill); font-variant-numeric: tabular-nums; vertical-align: top;
}
.fm-lines .fm-cline { display: block; white-space: nowrap; line-height: inherit; vertical-align: top; }
.fm-blame {
  flex: none; width: 106px; padding: 8px 6px 8px 6px; overflow: hidden; user-select: none;
  color: var(--fm-muted); font-family: var(--fm-mono); font-size: 11px; line-height: 1.5;
  background: color-mix(in srgb, var(--fm-fill) 70%, transparent);
  border-left: 1px solid var(--fm-border);
  font-variant-numeric: tabular-nums;
}
.fm-edwrap.wrapped .fm-blame { display: none; }
.fm-blame-line {
  display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; height: calc(12.5px * 1.5);
  line-height: calc(12.5px * 1.5); vertical-align: top;
}
@media (pointer: coarse) {
  .fm-blame-line { height: calc(14px * 1.5); line-height: calc(14px * 1.5); }
  .fm-code, .fm-codehi, .fm-lines { font-size: 14px; }
}
.fm-blame .fm-hint { padding: 0; font-size: 11px; }
.fm-codepane { position: relative; flex: 1; min-width: 0; display: flex; }
.fm-code, .fm-codehi {
  font-family: var(--fm-mono); font-size: 12.5px; line-height: 1.5; padding: 8px; white-space: pre; tab-size: 2; -moz-tab-size: 2;
}
.fm-codehi {
  position: absolute; inset: 0; margin: 0; overflow: hidden; pointer-events: none; color: var(--fm-fg);
  padding-right: calc(8px + var(--fm-sbw, 0px));
}
.fm-code {
  flex: 1; min-width: 0; position: relative; z-index: 1; border: 0; outline: 0; resize: none; background: transparent;
  color: transparent; -webkit-text-fill-color: transparent; caret-color: var(--fm-fg); overflow: auto;
}
.fm-code.plain { color: var(--fm-fg); -webkit-text-fill-color: currentColor; }
.fm-code.wrap, .fm-codehi.wrap { white-space: pre-wrap; word-break: break-word; }
`);
    const t = props.tab;
    const taRef = ref<HTMLTextAreaElement | null>(null);
    const linesRef = ref<HTMLElement | null>(null);
    const blameRef = ref<HTMLElement | null>(null);
    const hiPreRef = ref<HTMLElement | null>(null);
    const hiRef = ref<HTMLElement | null>(null);
    const paneRef = ref<HTMLElement | null>(null);
    const footRef = ref<HTMLElement | null>(null);
    const meta = ref(editorMetaOf(t));
    let metaT: ReturnType<typeof setTimeout> | null = null;
    const findCount = ref("");
    const findNone = ref(false);

    const colored = () => t.lang !== "text" && t.lang !== "markdown" && t.content.length <= HL_MAX;
    const overlay = () => colored() || (S.findOpen && S.findHiOn && t.content.length <= HL_MAX);
    const blameOn = computed(() => S.gitBlameOn && S.serviceOk && !t.preview);
    if (blameOn.value) ensureBlame(t.path, t.mtime);

    let lastLocal = t.content; // typing snapshots: a mismatch that isn't ours is external
    const syncScroll = () => {
      const ta = taRef.value; if (!ta) return;
      if (linesRef.value) linesRef.value.scrollTop = ta.scrollTop;
      if (blameRef.value) blameRef.value.scrollTop = ta.scrollTop;
      if (hiPreRef.value) { hiPreRef.value.scrollTop = ta.scrollTop; hiPreRef.value.scrollLeft = ta.scrollLeft; }
    };
    // Wrapped mode keeps the gutter visible with real (logical) line numbers.
    // A wrapped logical line is taller than one gutter row, so each gutter
    // row is sized to its line's wrapped height, measured in a hidden mirror
    // that copies the textarea's width, padding, and font. Huge files skip
    // measuring and keep the (unaligned) real numbers rather than janking.
    const WRAP_MEASURE_MAX_LINES = 2500;
    const WRAP_MEASURE_MAX_CHARS = 150_000;
    let mirror: HTMLDivElement | null = null;
    let wrapRaf = 0;
    let wrapRo: ResizeObserver | null = null;
    const syncWrapHeights = (): void => {
      const linesEl = linesRef.value, ta = taRef.value;
      if (!linesEl?.isConnected || !ta?.isConnected) return;
      const rows = linesEl.querySelectorAll<HTMLElement>(".fm-cline");
      if (!t.wrap) {
        rows.forEach((el) => { el.style.height = ""; });
        return;
      }
      const text = ta.value;
      const logical = text.split("\n");
      if (logical.length !== rows.length) return;
      if (logical.length > WRAP_MEASURE_MAX_LINES || text.length > WRAP_MEASURE_MAX_CHARS) {
        rows.forEach((el) => { el.style.height = ""; });
        return;
      }
      if (!mirror?.isConnected) {
        mirror = document.createElement("div");
        document.body.appendChild(mirror);
      }
      const m = mirror;
      const cs = getComputedStyle(ta);
      m.style.cssText = "position:absolute;top:-9999px;left:-9999px;visibility:hidden;pointer-events:none;overflow:hidden;box-sizing:border-box;";
      m.style.width = `${ta.clientWidth}px`;
      m.style.padding = cs.padding;
      m.style.fontFamily = cs.fontFamily;
      m.style.fontSize = cs.fontSize;
      m.style.fontWeight = cs.fontWeight;
      m.style.lineHeight = cs.lineHeight;
      m.style.letterSpacing = cs.letterSpacing;
      m.style.setProperty("tab-size", cs.getPropertyValue("tab-size"));
      m.style.whiteSpace = "pre-wrap";
      m.style.wordBreak = "break-word";
      m.innerHTML = "";
      const frag = document.createDocumentFragment();
      const probes: HTMLElement[] = [];
      for (const ln of logical) {
        const d = document.createElement("div");
        d.style.whiteSpace = "pre-wrap";
        d.style.wordBreak = "break-word";
        d.textContent = ln === "" ? "\u200b" : ln;
        frag.appendChild(d);
        probes.push(d);
      }
      m.appendChild(frag);
      rows.forEach((el, i) => {
        const h = probes[i]?.offsetHeight;
        if (h !== undefined) el.style.height = `${h}px`;
      });
    };
    const scheduleWrapSync = (): void => {
      if (!t.wrap) return;
      cancelAnimationFrame(wrapRaf);
      wrapRaf = requestAnimationFrame(() => { syncWrapHeights(); });
    };
    const hitMarks = (): [number, number][] => {
      if (!S.findOpen || !S.findHiOn || !S.findQ) return [];
      return findAllIn(taRef.value?.value ?? "", S.findQ, S.findRegexOn)?.ranges ?? [];
    };
    const paintHi = (rich: boolean) => {
      const hi = hiRef.value, ta = taRef.value;
      if (!hi || !ta) return;
      if (rich) {
        const marks = hitMarks();
        hi.innerHTML = colored() ? highlight(ta.value, t.lang, marks) : markedText(ta.value, marks);
      } else hi.textContent = ta.value; // instant monochrome text while typing
      syncScroll();
    };
    const updateFindCount = () => {
      const ta = taRef.value;
      if (!S.findQ) { findCount.value = ""; findNone.value = false; return; }
      const found = ta ? findAllIn(ta.value, S.findQ, S.findRegexOn) : null;
      const total = found ? found.ranges.length : 0;
      let idx = 0;
      if (ta && found) {
        const s = ta.selectionStart, e = ta.selectionEnd;
        idx = found.ranges.findIndex(r => r[0] === s && r[1] === e) + 1;
      }
      findCount.value = `${idx  }/${  total}`;
      findNone.value = total === 0;
    };
    const repaintFind = () => { paintHi(true); };

    const syncGutterWidth = (content: string): void => {
      const el = linesRef.value; if (!el) return;
      const digits = String(content.split("\n").length).length;
      el.style.minWidth = `calc(${  digits  }ch + 18px)`;
    };
    const changed = () => {
      const ta = taRef.value; if (!ta || t.readOnly) return;
      lastLocal = ta.value;
      t.content = ta.value; t.dirty = t.content !== t.saved;
      updateBadgeNow();
      if (linesRef.value) { linesRef.value.innerHTML = lineNums(t.content); syncGutterWidth(t.content); }
      scheduleWrapSync();
      syncBlameLines();
      const hi = hiRef.value;
      if (hi) {
        if (ta.value.length <= 20_000) paintHi(true);
        else { paintHi(false); setTimeout(() => { paintHi(true); }, 90); }
      }
      // wrapped text must break at the same width under the textarea's scrollbar
      if (overlay() && t.wrap && paneRef.value) {
        paneRef.value.style.setProperty("--fm-sbw", `${Math.max(0, ta.offsetWidth - ta.clientWidth)  }px`);
      }
      scheduleAutoSave(t);
      if (S.findOpen) updateFindCount();
      if (metaT !== null) clearTimeout(metaT);
      metaT = setTimeout(() => { meta.value = editorMetaOf(t); }, 250);
    };
    function updateBadgeNow(): void {
      void import("../tabs").then(m => { m.updateBadge(); }).catch(() => undefined);
    }
    const syncBlameLines = () => {
      const bl = blameRef.value; if (!bl?.isConnected) return;
      const lines = S.blameByPath.get(t.path)?.lines;
      if (!lines?.length) return;
      const want = t.content.split("\n").length;
      const have = bl.querySelectorAll(".fm-blame-line").length;
      if (want === have) return;
      bl.innerHTML = "";
      for (let i = 0; i < want; i++) bl.append(blameCell(lines[i]));
    };
    const blameCell = (b: BlameLine | undefined) => {
      const cell = document.createElement("div");
      cell.className = "fm-blame-line";
      if (b) {
        cell.textContent = `${shortAuthor(b.author)  } · ${  fmtDate(b.date)}`;
        cell.title = `${b.author || tx("editor.unknown")  } · ${  b.date ? fmtTime(b.date) : tx("editor.uncommitted")  } · ${  b.commit || ""}`;
      } else {
        cell.textContent = "—";
        cell.title = tx("editor.blameNoInfo");
      }
      return cell;
    };
    onMounted(() => {
      const ta = taRef.value; if (!ta) return;
      ta.value = t.content;
      if (linesRef.value) { linesRef.value.innerHTML = lineNums(t.content); syncGutterWidth(t.content); }
      if (blameRef.value) fillBlame(blameRef.value);
      paintHi(true);
      scheduleWrapSync();
      if (typeof ResizeObserver !== "undefined") {
        wrapRo = new ResizeObserver(() => { scheduleWrapSync(); });
        wrapRo.observe(ta);
      }
      if (overlay() && t.wrap) {setTimeout(() => {
        if (ta.isConnected && paneRef.value) paneRef.value.style.setProperty("--fm-sbw", `${Math.max(0, ta.offsetWidth - ta.clientWidth)  }px`);
      }, 0);}
      if (S.findOpen) setTimeout(updateFindCount, 0);
    });
    onUnmounted(() => {
      cancelAnimationFrame(wrapRaf);
      wrapRo?.disconnect();
      wrapRo = null;
      mirror?.remove();
      mirror = null;
    });
    const fillBlame = (bl: HTMLElement) => {
      const st = S.blameByPath.get(t.path);
      bl.innerHTML = "";
      if (st?.loading) bl.append(hHint(tx("editor.blame")));
      else if (st?.noCommits) bl.append(hHint(tx("editor.noCommits")));
      else if (st?.lines) {
        const n = t.content.split("\n").length;
        for (let i = 0; i < n; i++) bl.append(blameCell(st.lines[i]));
      } else if (st?.error && st.error !== "not in a git repo") bl.append(hHint(tx("editor.blameUnavailable")));
    };
    const hHint = (text: string) => {
      const d = document.createElement("div");
      d.className = "fm-hint"; d.textContent = text;
      return d;
    };
    // external content swap: keep scroll + caret exactly where they were
    watch(() => t.content, (c) => {
      const ta = taRef.value;
      if (!ta) return;
      if (c === lastLocal || c === ta.value) return;
      const scTop = ta.scrollTop, scLeft = ta.scrollLeft;
      let ss = 0, se = 0;
      try { ss = ta.selectionStart; se = ta.selectionEnd; } catch { /* detached textarea */ }
      const focused = document.activeElement === ta;
      ta.value = c;
      lastLocal = c;
      if (linesRef.value) { linesRef.value.innerHTML = lineNums(c); syncGutterWidth(c); linesRef.value.scrollTop = scTop; scheduleWrapSync(); }
      const hiPre = hiPreRef.value;
      if (hiPre) {
        const marks: [number, number][] = (S.findOpen && S.findHiOn && S.findQ) ? (findAllIn(c, S.findQ, S.findRegexOn)?.ranges ?? []) : [];
        const hi = hiRef.value;
        if (hi) {
          if (colored()) hi.innerHTML = highlight(c, t.lang, marks);
          else if (marks.length) hi.innerHTML = markedText(c, marks);
          else hi.textContent = c;
        }
        hiPre.scrollTop = scTop; hiPre.scrollLeft = scLeft;
      }
      ta.scrollTop = scTop; ta.scrollLeft = scLeft;
      try { ta.setSelectionRange(ss, se); } catch { /* detached textarea */ }
      if (focused) { try { ta.focus({ preventScroll: true }); } catch { /* detached textarea */ } }
    });
    watch(() => [S.findOpen, S.findHiOn, S.findQ, S.findRegexOn], () => { void nextTick(() => { paintHi(true); updateFindCount(); }); });
    watch(() => overlay(), (on) => { if (on) void nextTick(() => { paintHi(true); }); });
    watch(() => t.wrap, () => { void nextTick(() => { if (t.wrap) scheduleWrapSync(); else syncWrapHeights(); }); });
    watch(blameOn, (on) => { if (on) { ensureBlame(t.path, t.mtime); void nextTick(() => { if (blameRef.value) fillBlame(blameRef.value); }); } });
    watch(() => S.blameByPath.get(t.path)?.lines, () => { if (blameOn.value && blameRef.value) fillBlame(blameRef.value); });

    const doFind = (backwards: boolean) => {
      const ta = taRef.value;
      if (!ta) { toast("info", tx("editor.switchToEdit")); return; }
      const q = S.findQ; if (!q) return;
      const found = findAllIn(ta.value, q, S.findRegexOn);
      if (!found) { toast("error", tx("editor.invalidRegex")); return; }
      const rs = found.ranges;
      if (!rs.length) { toast("info", tx("editor.notFound")); return; }
      let hit: [number, number] | undefined;
      if (backwards) {
        for (let i = rs.length - 1; i >= 0; i--) { const r = rs[i]; if (r && r[1] <= ta.selectionStart) { hit = r; break; } }
      }
      else { for (const r of rs) if (r[0] >= ta.selectionEnd) { hit = r; break; } }
      if (!hit) hit = backwards ? rs[rs.length - 1] : rs[0];
      if (!hit) { updateFindCount(); return; }
      ta.focus({ preventScroll: true }); ta.setSelectionRange(hit[0], hit[1]);
      const lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
      const line = ta.value.slice(0, hit[0]).split("\n").length - 1;
      ta.scrollTop = Math.max(0, line * lh - ta.clientHeight / 3);
      repaintFind(); updateFindCount();
    };
    const doReplace = (all: boolean) => {
      const ta = taRef.value;
      if (!ta) { toast("info", tx("editor.switchToEdit")); return; }
      const q = S.findQ;
      if (!q) { toast("info", tx("editor.typeSomething")); return; }
      const found = findAllIn(ta.value, q, S.findRegexOn);
      if (!found) { toast("error", tx("editor.invalidRegex")); return; }
      if (!found.ranges.length) { toast("info", tx("editor.noMatches", { q: "" })); return; }
      if (all) {
        let out: string;
        if (S.findRegexOn) {
          try { out = ta.value.replace(new RegExp(q, "gim"), S.findReplace); }
          catch { toast("error", tx("editor.invalidRegex")); return; }
        } else out = ta.value.replace(new RegExp(escRe(q), "gi"), () => S.findReplace);
        if (out === ta.value) { toast("info", tx("editor.nothingChanged")); return; }
        const count = found.ranges.length;
        ta.value = out; ta.selectionStart = ta.selectionEnd = 0;
        changed(); updateFindCount();
        toast("success", tx("editor.replaced", { n: count }));
        return;
      }
      const sel: [number, number] = [ta.selectionStart, ta.selectionEnd];
      let hit = found.ranges.find(r => r[0] === sel[0] && r[1] === sel[1]);
      if (!hit) hit = found.ranges.find(r => r[0] >= sel[1]) ?? found.ranges[0];
      if (!hit) return;
      let rep = S.findReplace;
      if (S.findRegexOn) {
        try { rep = ta.value.slice(hit[0], hit[1]).replace(new RegExp(q, "im"), S.findReplace); }
        catch { toast("error", tx("editor.invalidRegex")); return; }
      }
      ta.value = ta.value.slice(0, hit[0]) + rep + ta.value.slice(hit[1]);
      ta.selectionStart = ta.selectionEnd = hit[0] + rep.length;
      changed();
      ta.focus({ preventScroll: true });
      S.findQ = q;
      doFind(false);
    };
    const focusFindInput = () => setTimeout(() => {
      const el = document.getElementById("fm-find") as HTMLInputElement | null;
      if (!el) return;
      el.focus(); el.setSelectionRange(el.value.length, el.value.length);
    }, 30);

    return () => {
      const box: VNodeChild[] = [];
      // ---- find / replace bar ----
      if (S.findOpen) {
        box.push(h("div", { class: "fm-find", key: "find" }, [
          h("div", { class: "fm-findrow" }, [
            h("div", { class: "fm-search" }, [
              h(Icon, { name: "search" }),
              h("input", {
                id: "fm-find", placeholder: tx("editor.findPlaceholder"), value: S.findQ,
                enterkeyhint: "search", autocomplete: "off", spellcheck: false, autocapitalize: "off",
                onInput: (e: Event) => { S.findQ = (e.target as HTMLInputElement).value; },
                onKeydown: (e: KeyboardEvent) => {
                  if (e.key === "Enter") { e.preventDefault(); doFind(e.shiftKey); }
                  if (e.key === "Escape") { e.preventDefault(); S.findOpen = false; }
                },
              }),
              h("button", {
                class: "fm-tog", textContent: ".*", title: tx("editor.regex"), "aria-label": tx("editor.regex"),
                "aria-pressed": String(S.findRegexOn),
                onClick: () => { S.findRegexOn = !S.findRegexOn; focusFindInput(); },
              }),
              h("button", {
                class: "fm-tog", title: tx("editor.highlightAll"), "aria-label": tx("editor.highlightAll"),
                "aria-pressed": String(S.findHiOn),
                onClick: () => { S.findHiOn = !S.findHiOn; focusFindInput(); },
              }, [h(Icon, { name: "hl", cls: "sm" })]),
            ]),
            h("span", {
              class: `fm-findcount${  findNone.value ? " none" : ""}`,
              "aria-live": "polite",
              style: findCount.value ? undefined : { visibility: "hidden" },
            }, findCount.value || "0/0"),
            h("button", { class: "fm-ib sm", title: tx("editor.prevMatch"), "aria-label": tx("editor.prevMatch"), onClick: () => { doFind(true); } }, [iconSvg("chevleft")]),
            h("button", { class: "fm-ib sm", title: tx("editor.nextMatch"), "aria-label": tx("editor.nextMatch"), onClick: () => { doFind(false); } }, [iconSvg("chevright")]),
            h("button", { class: "fm-ib sm", title: tx("editor.closeFind"), "aria-label": tx("editor.closeFind"), onClick: () => { S.findOpen = false; } }, [iconSvg("x")]),
          ]),
          h("div", { class: "fm-findrow" }, [
            h("div", { class: "fm-search" }, [
              h(Icon, { name: "pencil" }),
              h("input", {
                id: "fm-replace", placeholder: tx("editor.replacePlaceholder"), value: S.findReplace,
                enterkeyhint: "done", autocomplete: "off", spellcheck: false, autocapitalize: "off",
                onInput: (e: Event) => { S.findReplace = (e.target as HTMLInputElement).value; },
                onKeydown: (e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); doReplace(e.shiftKey); } },
              }),
            ]),
            h("button", { class: "fm-btn sm", title: tx("editor.replace"), onClick: () => { doReplace(false); } }, [h("span", tx("editor.replace"))]),
            h("button", { class: "fm-btn sm primary", title: tx("editor.replaceAll"), onClick: () => { doReplace(true); } }, [h("span", tx("editor.replaceAll"))]),
          ]),
        ]));
      }
      // ---- editing surface ----
      // Keys are load-bearing: the find bar, blame gutter, and highlight layer
      // all insert/remove siblings around the uncontrolled textarea. Without
      // keys Vue patches by position and can morph the textarea's element into
      // a different node, dropping its value so the file reads as empty (only
      // line numbers left) with a transparent textarea over an empty overlay.
      const wrap = h("div", { class: `fm-edwrap${  t.wrap ? " wrapped" : ""}`, key: "edwrap" }, (() => {
        const kids: VNodeChild[] = [];
        kids.push(h("div", { class: "fm-lines", key: "lines", ref: linesRef, innerHTML: lineNums(t.content) }));
        if (blameOn.value) kids.push(h("div", { class: "fm-blame", key: "blame", ref: blameRef, "aria-hidden": "true" }));
        const pane = h("div", { class: "fm-codepane", key: "pane", ref: paneRef }, (() => {
          const pk: VNodeChild[] = [];
          if (overlay()) {
            pk.push(h("pre", {
              class: `fm-codehi${  t.wrap ? " wrap" : ""}`, key: "hi", ref: hiPreRef, "aria-hidden": "true",
            }, [h("code", { ref: hiRef })]));
          }
          pk.push(h("textarea", {
            class: `fm-code${  t.wrap ? " wrap" : ""  }${overlay() ? "" : " plain"}`,
            key: "ta",
            ref: taRef, spellcheck: false, wrap: t.wrap ? "soft" : "off",
            readonly: t.readOnly === true ? true : undefined,
            autocapitalize: "off", autocorrect: "off", "aria-label": tx("editor.forPath", { path: base(t.path) }),
            onInput: changed,
            onScroll: syncScroll,
            onKeydown: (e: KeyboardEvent) => {
              const ta = e.target as HTMLTextAreaElement;
              if (t.readOnly) { if (e.key === "Tab") e.preventDefault(); return; }
              if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); void import("../tabs").then(m => m.saveTab(t.path)).catch(() => undefined); }
              if (e.key === "Tab") {
                e.preventDefault();
                const s = ta.selectionStart;
                ta.value = `${ta.value.slice(0, s)  }  ${  ta.value.slice(ta.selectionEnd)}`;
                ta.selectionStart = ta.selectionEnd = s + 2;
                changed();
              }
            },
          }));
          return pk;
        })());
        kids.push(pane);
        return kids;
      })());
      box.push(wrap);
      box.push(h("div", { class: "fm-edfoot", key: "edfoot", ref: footRef }, meta.value));
      return h("div", { class: "fm-editor-body" }, box);
    };
  },
});
function editorMetaOf(t: Tab): string {
  const _n = t.content.split("\n").length; const _sz = fmtSize(new TextEncoder().encode(t.content).length); return _n === 1 ? tx("editor.metaSingle", { lang: t.lang, size: _sz }) : tx("editor.meta", { lang: t.lang, n: _n, size: _sz });
}
function iconSvg(name: string) {
  return h("span", { class: "fm-ic", innerHTML: `<svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.file}</svg>` });
}
