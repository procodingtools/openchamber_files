// Folder tree: side rail (wide) and drawer (compact), favorites + recents.
import { defineComponent, h, withDirectives, type VNodeChild } from "vue";
import { injectCss } from "../css";
import { Icon, IconButton } from "./controls";
import { ICONS, visual } from "../icons";
import { store as S } from "../state";
import { base, cwdAbs, join, norm } from "../paths";
import { treeRoot } from "../nav";
import { ensureTreeKids, openFavorite, openRecent, openTreePath, removeFav } from "../tree";
import { openCtx } from "../ctx";
import { longpress } from "./longpress";
import { t } from "../i18n";

export const TreeDrawer = defineComponent({
  name: "TreeDrawer",
  props: { drawer: { type: Boolean, default: false } },
  setup(props) {
    injectCss("fm-tree", `
.fm-tree { width: 220px; min-width: 150px; max-width: 60%; flex: none; overflow: auto; padding: 6px 6px 16px; background: var(--fm-bg); border-right: 1px solid var(--fm-border); overscroll-behavior: contain; }
.fm-splitter { width: 5px; margin-left: -3px; margin-right: -2px; cursor: col-resize; flex: none; position: relative; z-index: 2; }
.fm-splitter:hover, .fm-splitter.drag { background: var(--fm-accent-soft); }
.fm-sh { font-size: 11px; font-weight: 650; letter-spacing: .05em; text-transform: uppercase; color: var(--fm-muted); padding: 10px 10px 4px; }
.fm-trow { display: flex; align-items: center; border-radius: 10px; min-width: 0; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.fm-trow:hover { background: var(--fm-fill); }
.fm-trow.active { background: var(--fm-accent-soft); color: var(--fm-accent-text); }
.fm-caret { width: 26px; height: 32px; display: grid; place-items: center; color: var(--fm-muted); flex: none; border-radius: 6px; }
.fm-caret .fm-i { width: 13px; height: 13px; transition: transform .12s; }
.fm-caret.open .fm-i { transform: rotate(90deg); }
.fm-caret.none { visibility: hidden; }
.fm-ti { flex: 1; min-width: 0; height: 34px; display: flex; align-items: center; gap: 8px; padding-right: 8px; white-space: nowrap; }
.fm-ti .fm-i { color: var(--fm-muted); }
.fm-trow.active .fm-ti .fm-i { color: var(--fm-accent-text); }
.fm-ti span { overflow: hidden; text-overflow: ellipsis; }
.fm-tic { position: relative; display: inline-flex; flex: none; }
.fm-tic .fm-linkbadge { position: absolute; right: -4px; bottom: -3px; width: 10px; height: 10px; border-radius: 99px; display: grid; place-items: center; background: var(--fm-bg); color: var(--fm-muted); }
.fm-tic .fm-linkbadge .fm-i { width: 7px; height: 7px; }
.fm-trow.active .fm-ti span { font-weight: 620; }
.fm-trow .fm-ib { opacity: 0; }
.fm-trow:hover .fm-ib, .fm-trow:focus-within .fm-ib { opacity: 1; }
.fm-hint { padding: 6px 12px; color: var(--fm-muted); font-size: 11.5px; }
.fm-drawer-head { display: flex; align-items: center; padding: 4px 4px 0 10px; }
.fm-drawer-head b { flex: 1; font-size: 15px; font-weight: 650; }
.fm-scrim { position: absolute; inset: 0; z-index: 30; background: rgb(0 0 0 / .35); animation: fm-fade .15s ease-out; }
/* the folders drawer is always a modal layer, on every viewport */
.fm-tree.drawer {
  position: absolute; z-index: 31; left: 0; top: 0; bottom: 0; width: min(320px, 88%); max-width: none; padding-top: 10px;
  border-right: 0; box-shadow: 10px 0 40px rgb(0 0 0 / .3); animation: fm-slide .18s ease-out;
}
@media (pointer: coarse) { .fm-ti, .fm-caret { height: 44px; } }
`);
    const svg = (name: string) => `<svg class="fm-i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.file}</svg>`;
    const level = (box: VNodeChild[], dir: string, depth: number, isRoot = false) => {
      if (isRoot) {
        const row = h("div", { class: `fm-trow${  norm(dir) === norm(cwdAbs()) ? " active" : ""}` }, [
          h("span", { class: "fm-caret none", innerHTML: svg("chevright") }),
          h("button", {
            class: "fm-ti", title: dir,
            onClick: () => { openTreePath(dir); },
          }, [h(Icon, { name: dir === "~" ? "home" : "folderopen" }), h("span", dir === "~" ? t("drawer.home") : (base(dir) || dir))]),
        ]);
        box.push(row);
      }
      const kids = S.treeCache.get(dir);
      if (!kids) {
        void ensureTreeKids(dir);
        box.push(h("div", { class: "fm-hint", style: { paddingLeft: `${28 + (depth + 1) * 14  }px` } }, t("drawer.loading")));
        return;
      }
      for (const k of kids.filter(e => S.showHidden || !e.name.startsWith("."))) {
        const p = join(dir, k.name);
        const open = S.treeOpen.has(p);
        const row = h("div", {
          class: `fm-trow${  norm(p) === norm(cwdAbs()) ? " active" : ""}`,
          style: { paddingLeft: `${(depth + 1) * 14  }px` },
          onContextmenu: (e: MouseEvent) => { e.preventDefault(); openCtx(e.clientX, e.clientY, [p], true); },
        }, [
          h("button", {
            class: `fm-caret${  open ? " open" : ""}`,
            "aria-label": open ? t("drawer.collapse") : t("drawer.expand"), "aria-expanded": String(open),
            innerHTML: svg("chevright"),
            onClick: (e: Event) => { e.stopPropagation(); if (open) S.treeOpen.delete(p); else S.treeOpen.add(p); },
          }),
          h("button", {
            class: "fm-ti", title: p,
            onClick: () => { openTreePath(p); },
          }, [
            h("span", { class: "fm-tic" }, [
              h(Icon, { name: open ? "folderopen" : "folder" }),
              k.link ? h("span", { class: "fm-linkbadge", "aria-hidden": "true" }, [h(Icon, { name: "link" })]) : null,
            ]),
            h("span", k.name),
          ]),
        ]);
        box.push(withDirectives(row, [[longpress, (x: number, y: number) => { openCtx(x, y, [p], true); }]]));
        if (open) level(box, p, depth + 1);
      }
    };
    return () => {
      const box: VNodeChild[] = [];
      if (props.drawer) {
        box.push(h("div", { class: "fm-drawer-head" }, [
          h("b", t("drawer.folders")),
          h(IconButton, { icon: "x", title: t("drawer.close"), onPress: () => { S.drawer = false; } }),
        ]));
      }
      box.push(h("div", { class: "fm-sh" }, t("drawer.favorites")));
      if (!S.favorites.length) box.push(h("div", { class: "fm-hint" }, t("drawer.addFavoriteHint")));
      for (const f of S.favorites) {
        box.push(h("div", { class: "fm-trow", onContextmenu: (e: MouseEvent) => { e.preventDefault(); removeFav(f); } }, [
          h("button", {
            class: "fm-ti", style: { paddingLeft: "12px" }, title: f,
            onClick: () => { openFavorite(f); },
          }, [h(Icon, { name: "star" }), h("span", base(f))]),
          h(IconButton, { icon: "x", title: t("ctx.removeFavorite"), cls: "sm", onPress: () => { removeFav(f); } }),
        ]));
      }
      box.push(h("div", { class: "fm-sh" }, t("drawer.folders")));
      level(box, treeRoot(), 0, true);
      if (S.recent.length) {
        box.push(h("div", { class: "fm-sh" }, t("drawer.recent")));
        for (const r of S.recent.slice(0, 8)) {
          const v = visual({ name: r, kind: "file" });
          box.push(h("div", { class: "fm-trow" }, [
            h("button", {
              class: "fm-ti", style: { paddingLeft: "12px" }, title: r,
              onClick: () => { openRecent(r); },
            }, [
              h("span", { style: { color: v.c, display: "inline-flex" } }, [h(Icon, { name: v.icon })]),
              h("span", base(r)),
            ]),
          ]));
        }
      }
      const tree = h("aside", { class: `fm-tree${  props.drawer ? " drawer" : ""}`, style: !props.drawer && S.treeW ? { width: S.treeW } : undefined }, box);
      return tree;
    };
  },
});
