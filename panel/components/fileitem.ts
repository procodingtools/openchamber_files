// Shared file-item helpers (lead tile + ⋯ menu button + git attrs).
// Called inside render closures so Vue reactivity (S.selection) stays live.
import { h } from "vue";
import { Icon } from "./controls";
import { menuFor } from "../ctx";
import { gitMeta } from "../files";
import { t } from "../i18n";
import type { Row } from "../types";

export function tileNode(sel: boolean, icon: string, color: string, link?: boolean) {
  return h("span", { class: "fm-tile", style: { "--c": color } }, [
    h(Icon, { name: sel ? "check" : icon }),
    // symlink corner badge (hidden when selected: the tile glyph is `check` then)
    link && !sel ? h("span", { class: "fm-linkbadge", "aria-hidden": "true" }, [h(Icon, { name: "link" })]) : null,
  ]);
}

export function gitAttrs(r: Row) {
  return gitMeta(r);
}

export function moreButton(r: Row, cls = "fm-ib fm-more-btn fm-more") {
  return h("button", {
    class: cls,
    title: t("row.actionsFor", { name: r.name }),
    "aria-label": t("row.actionsFor", { name: r.name }),
    innerHTML: `<svg class="fm-i fill" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>`,
    onClick: (e: Event) => {
      e.stopPropagation();
      const rc = (e.currentTarget as HTMLElement).getBoundingClientRect();
      menuFor(r, rc.left, rc.bottom + 4);
    },
  });
}
