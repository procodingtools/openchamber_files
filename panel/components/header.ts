// Header pieces: root switch, search pill, breadcrumbs, banners.
import { defineComponent, h, computed, ref, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { Icon, IconButton } from "./controls";
import { ICONS } from "../icons";
import { store as S } from "../state";
import { base, cwdAbs, dirOf, join } from "../paths";
import { storeSet } from "../api";
import { applyView, clearSearch, globalSearch, goHist, navTo, onSearchInput, switchRoot, under } from "../nav";
import { goToPath } from "./Sheet";
import { t } from "../i18n";

// ---------- segmented root switch ----------
export const RootSeg = defineComponent({
  name: "RootSeg",
  setup() {
    injectCss("fm-seg", `
.fm-seg { flex: 1; min-width: 0; display: flex; gap: 2px; padding: 2px; border-radius: 99px; background: var(--fm-fill); }
.fm-seg button {
  flex: 1; min-width: 0; height: 22px; padding: 0 6px; border-radius: 99px; color: var(--fm-muted); font-weight: 550;
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; white-space: nowrap;
  transition: background .12s, color .12s; overflow: hidden;
}
.fm-seg button[aria-pressed="true"] { background: var(--fm-bg); color: var(--fm-fg); box-shadow: 0 1px 2px rgb(0 0 0 / .14), 0 0 0 .5px var(--fm-border-strong); }
.fm-seg button .lbl { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
@container (max-width: 320px) {
  .fm-seg { flex: 1 1 auto; }
  .fm-seg button { padding: 0 5px; gap: 0; }
  .fm-seg button .lbl { display: none; }
}
`);
    const mk = (id: "project" | "home", label: string, icon: string) =>
      h("button", {
        title: id === "project" ? t("root.openProjectHint") : t("root.browseHomeHint"),
        "aria-pressed": String(S.rootSel === id),
        onClick: () => switchRoot(id),
      }, [h(Icon, { name: icon }), h("span", { class: "lbl" }, label)]);
    return () => h("div", { class: "fm-seg", role: "group", "aria-label": t("app.rootLabel") }, [
      mk("project", t("root.project"), "folder"),
      mk("home", t("root.home"), "home"),
    ]);
  },
});

// ---------- search pill ----------
export const SearchPill = defineComponent({
  name: "SearchPill",
  props: { picker: { type: Boolean, default: false } },
  setup(props) {
    injectCss("fm-search", `
.fm-search {
  display: flex; align-items: center; gap: 2px; height: 28px; padding: 0 3px 0 9px; border-radius: 10px;
  background: var(--fm-fill); box-shadow: inset 0 0 0 1.5px transparent; transition: background .12s, box-shadow .12s;
}
.fm-search:focus-within { background: var(--fm-bg); box-shadow: inset 0 0 0 1.5px var(--fm-accent); }
.fm-search > .fm-ic { color: var(--fm-muted); margin-right: 4px; }
.fm-search input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; padding: 0; }
.fm-search input::placeholder { color: var(--fm-muted); }
.fm-tog {
  height: 20px; min-width: 22px; padding: 0 5px; border-radius: 6px; color: var(--fm-muted); flex: none;
  display: inline-flex; align-items: center; justify-content: center; font-family: var(--fm-mono); font-size: 11px; font-weight: 600;
}
.fm-tog:hover { background: var(--fm-fill-hover); color: var(--fm-fg); }
.fm-tog[aria-pressed="true"] { background: var(--fm-accent-soft); color: var(--fm-accent-text); box-shadow: inset 0 0 0 1.5px var(--fm-accent-text); }
.fm-tog[aria-pressed="true"] .fm-i { stroke-width: 2.3; }
@media (pointer: coarse) {
  .fm-search { height: 40px; }
  .fm-search input { font-size: 16px; }
  .fm-tog { height: 28px; min-width: 30px; }
}
`);
    return () => {
      const kids: VNodeChild[] = [h(Icon, { name: "search" })];
      kids.push(h("input", {
        id: "fm-search", value: S.search, autocomplete: "off", spellcheck: false,
        autocapitalize: "off", enterkeyhint: "search",
        placeholder: props.picker ? t("search.filterFiles") : t("search.searchFiles"),
        title: t("search.hint"),
        onInput: (e: Event) => { onSearchInput((e.target as HTMLInputElement).value); },
        onKeydown: (e: KeyboardEvent) => {
          if (e.key === "Enter") { e.preventDefault(); void globalSearch(); }
          if (e.key === "Escape") clearSearch();
        },
      }));
      if (S.search) {
        kids.push(h("button", {
          class: "fm-tog", title: t("search.clear"), "aria-label": t("search.clearSearch"),
          onClick: () => { clearSearch(); setTimeout(() => (document.getElementById("fm-search") as HTMLInputElement | null)?.focus(), 0); },
        }, [h(Icon, { name: "x", cls: "sm" })]));
      }
      if (!props.picker) {
        kids.push(h("button", {
          class: "fm-tog",
          textContent: ".*",
          title: t("search.regex"), "aria-pressed": String(S.searchRegex),
          onClick: () => { S.searchRegex = !S.searchRegex; storeSet("searchRegex", S.searchRegex); S.globalResults = null; applyView(); },
        }));
        kids.push(h("button", {
          class: "fm-tog",
          title: t("search.searchInside"), "aria-pressed": String(S.searchContent),
          "aria-label": t("search.searchContents"),
          onClick: () => { S.searchContent = !S.searchContent; storeSet("searchContent", S.searchContent); },
        }, [h(Icon, { name: "filetext", cls: "sm" })]));
      }
      return h("div", { class: `fm-search${  S.searching ? " spin" : ""}` }, kids);
    };
  },
});

// ---------- breadcrumbs ----------
export const NavCrumbs = defineComponent({
  name: "NavCrumbs",
  setup() {
    const crumbVal = ref("");
    injectCss("fm-nav", `
.fm-nav { gap: 0; }
.fm-nav .fm-ib { width: 22px; height: 22px; border-radius: 6px; }
.fm-crumbs { flex: 1; min-width: 0; display: flex; align-items: center; overflow-x: auto; scrollbar-width: none; margin-left: 3px; }
.fm-crumbs::-webkit-scrollbar { display: none; }
.fm-crumb {
  height: 20px; padding: 0 6px; border-radius: 6px; flex: none; white-space: nowrap; color: var(--fm-muted);
  display: inline-flex; align-items: center; gap: 5px; font-weight: 500;
}
.fm-crumb:hover { background: var(--fm-fill-hover); color: var(--fm-fg); }
.fm-crumb.cur { color: var(--fm-fg); font-weight: 650; }
.fm-sep { width: 11px; height: 11px; color: var(--fm-muted); opacity: .55; flex: none; }
@media (pointer: coarse) {
  .fm-nav .fm-ib { width: 34px; height: 34px; }
  .fm-crumb { height: 32px; }
}
`);
    const crumbs = computed(() => {
      const dir = cwdAbs();
      const out: { label: string; path: string; icon?: string }[] = [];
      if (dir.startsWith("~")) {
        out.push({ label: t("nav.homeCrumb"), path: "~", icon: "home" });
        let acc = "~";
        for (const seg of dir.slice(1).split("/").filter(Boolean)) { acc += `/${  seg}`; out.push({ label: seg, path: acc }); }
        return out;
      }
      if (S.projectDir && under(dir, S.projectDir)) {
        out.push({ label: base(S.projectDir) || t("root.project"), path: S.projectDir, icon: "folder" });
        let acc = S.projectDir;
        for (const seg of dir.slice(S.projectDir.length).split("/").filter(Boolean)) { acc = join(acc, seg); out.push({ label: seg, path: acc }); }
        return out;
      }
      out.push({ label: "/", path: "/", icon: "folder" });
      let acc = "";
      for (const seg of dir.split("/").filter(Boolean)) { acc += `/${  seg}`; out.push({ label: seg, path: acc }); }
      return out;
    });
    return () => {
      const kids: VNodeChild[] = [
        h(IconButton, { icon: "back", title: t("nav.back"), disabled: S.hIndex <= 0, onPress: () => { goHist(-1); } }),
        h(IconButton, { icon: "forward", title: t("nav.forward"), disabled: S.hIndex >= S.history.length - 1, onPress: () => { goHist(1); } }),
        h(IconButton, { icon: "up", title: t("nav.up"), onPress: () => { void navTo(dirOf(cwdAbs())); } }),
      ];
      if (S.crumbEdit) {
        kids.push(h("div", { class: "fm-crumbs" }, [
          h("div", { class: "fm-search", style: { flex: "1" } }, [
            h(Icon, { name: "search" }),
            h("input", {
              id: "fm-crumb-input", value: cwdAbs(),
              placeholder: t("dlg.gotoPlaceholder"),
              autocomplete: "off", autocapitalize: "off", spellcheck: "false", enterkeyhint: "go",
              "aria-label": t("dlg.gotoPath"),
              onInput: (e: Event) => { crumbVal.value = (e.target as HTMLInputElement).value; },
              onKeydown: (e: KeyboardEvent) => {
                if (e.key === "Enter") { e.preventDefault(); const v = crumbVal.value; S.crumbEdit = false; void goToPath(v); }
                else if (e.key === "Escape") { e.preventDefault(); S.crumbEdit = false; }
              },
              onBlur: () => { S.crumbEdit = false; },
            }),
          ]),
        ]));
        return h("div", { class: "fm-line fm-nav" }, kids);
      }
      kids.push(h("div", { class: "fm-crumbs" }, crumbs.value.flatMap((p, i) => {
        const items: VNodeChild[] = [];
        const last = i === crumbs.value.length - 1;
        if (i > 0) items.push(h(Icon, { name: "chevright", cls: "fm-sep" }));
        items.push(h("button", {
          class: `fm-crumb${  last ? " cur" : ""}`,
          title: last ? `${t("dlg.gotoPath")  }: ${  p.path}` : p.path,
          onClick: () => {
            if (last) {
              crumbVal.value = cwdAbs();
              S.crumbEdit = true;
              setTimeout(() => { (document.getElementById("fm-crumb-input") as HTMLInputElement | null)?.focus(); }, 30);
            } else void navTo(p.path);
          },
        }, [p.icon ? h(Icon, { name: p.icon, cls: "sm" }) : null, h("span", p.label)]));
        return items;
      })));
      return h("div", { class: "fm-line fm-nav" }, kids);
    };
  },
});

// ---------- banners ----------
export const NoteBar = defineComponent({
  name: "NoteBar",
  props: {
    tone: { type: String, default: "warn" },
    text: { type: String, required: true },
    dismissible: { type: Boolean, default: false },
  },
  emits: ["dismiss"],
  setup(props, { emit }) {
    injectCss("fm-note", `
.fm-note {
  margin: 2px 8px 3px; padding: 7px 8px 7px 10px; border-radius: 10px; font-size: 11.5px; line-height: 1.45;
  display: flex; align-items: flex-start; gap: 7px;
  background: color-mix(in srgb, var(--tone, var(--fm-warn)) 12%, transparent);
  color: var(--tone-text, var(--oc-warning-text, #92400e));
}
.fm-note > .fm-ic { margin-top: 1px; }
.fm-note span { flex: 1; min-width: 0; }
.fm-note.error { --tone: var(--fm-danger); --tone-text: var(--fm-danger-text); }
.fm-note.info { --tone: var(--oc-info, #0284c7); --tone-text: var(--oc-info-text, #075985); }
.fm-note button { width: 16px; height: 16px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; margin: -2px -4px 0 0; opacity: .75; }
.fm-note button:hover { opacity: 1; background: color-mix(in srgb, currentColor 14%, transparent); }
`);
    return () => h("div", { class: `fm-note ${  props.tone}` }, [
      h(Icon, { name: props.tone === "info" ? "info" : "warn" }),
      h("span", props.text),
      props.dismissible ? h("button", {
        title: t("note.dismiss"), "aria-label": t("note.dismiss"),
        innerHTML: `<svg class="fm-i sm" viewBox="0 0 24 24" aria-hidden="true">${ICONS.x}</svg>`,
        onClick: () => { emit("dismiss"); },
      }) : null,
    ]);
  },
});
