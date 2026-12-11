import {
  connectHost,
  type HostClient,
  type HostReadyContext,
} from "@openchamber/sdk";
import { applyHostReady } from "@openchamber/sdk/ui";
import { normalizeLocale, isRTL, intlLocaleOf } from "../panel/i18n/runtime";
import { dictEn } from "../panel/i18n/en";
import { dictDe } from "../panel/i18n/de";
import { dictFr } from "../panel/i18n/fr";
import { dictNl } from "../panel/i18n/nl";
import { dictZhCn } from "../panel/i18n/zh-CN";
import { dictZhTw } from "../panel/i18n/zh-TW";
import { dictUk } from "../panel/i18n/uk";
import { dictEs } from "../panel/i18n/es";
import { dictPtBr } from "../panel/i18n/pt-BR";
import { dictKo } from "../panel/i18n/ko";
import { dictPl } from "../panel/i18n/pl";
import { dictJa } from "../panel/i18n/ja";
import { dictTr } from "../panel/i18n/tr";
import { dictAr } from "../panel/i18n/ar";
import { dictHe } from "../panel/i18n/he";

const dicts: Record<string, Record<string, string>> = {
  en: dictEn, de: dictDe, fr: dictFr, nl: dictNl,
  "zh-CN": dictZhCn, "zh-TW": dictZhTw, uk: dictUk, es: dictEs,
  "pt-BR": dictPtBr, ko: dictKo, pl: dictPl, ja: dictJa,
  tr: dictTr, ar: dictAr, he: dictHe,
};

let loc = "en";
function t(key: string): string {
  return dicts[loc]?.[key] ?? dictEn[key] ?? key;
}

const host: HostClient = connectHost();
const s = document.querySelector("#s");
if (!s) throw new Error("status: missing #s mount");
const root: HTMLElement = s as HTMLElement;

let dir: string | null = null;
let sessionTitle = "";
let serviceOk: boolean | null = null;

const FOLDER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const OPEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
function paint() {
  root.innerHTML = "";
  const top = document.createElement("div"); top.className = "top";
  const state = serviceOk === null ? "" : serviceOk ? "ok" : "warn";
  const label = serviceOk === null ? t("status.checking") : serviceOk ? t("status.ready") : t("status.limited");
  top.innerHTML = `<div class="tile">${FOLDER}</div><div class="tx"><b>Files Pro <i class="dot ${state}" title="${label}"></i></b><span>${dir ? escapeHtml(dir) : t("status.noProject")}</span><span>${sessionTitle ? escapeHtml(sessionTitle) : label}</span></div>`;
  root.appendChild(top);
  const b = document.createElement("button"); b.type = "button"; b.innerHTML = `${OPEN  }<span>${t("status.open")}</span>`;
  b.onclick = () => { void host.openSurface("plugin:file-manager-pro").catch(() => undefined); };
  root.appendChild(b);
}
function escapeHtml(x: string) { return x.replace(/&/g, "&amp;").replace(/</g, "&lt;"); }

host.onReady((ctx: HostReadyContext) => {
  try { applyHostReady(ctx, document.documentElement); } catch { /* older host without tokens */ }
  // Older hosts send fewer fields than the current context type.
  const p = ctx as unknown as Partial<HostReadyContext>;
  loc = normalizeLocale(typeof p.locale === "string" ? p.locale : null);
  try {
    document.documentElement.setAttribute("lang", intlLocaleOf(loc));
    document.documentElement.dir = isRTL(loc) ? "rtl" : "ltr";
  } catch { /* headless DOM */ }
  dir = typeof p.directory === "string" ? p.directory : null;
  sessionTitle = ctx.session?.title ?? "";
  paint();
  void check();
});
host.onDirectory((d: string | null) => { dir = d ?? null; paint(); });
async function check(): Promise<void> {
  try {
    const st = await host.serviceStatus();
    if (st.status === "ready") serviceOk = true; else {
      await host.serviceRequest({ method: "GET", path: "/health" });
      serviceOk = true;
    }
  } catch { serviceOk = false; }
  paint();
  try {
    await host.setHeight(120);
  } catch { /* host without resize */ }
}
paint();
