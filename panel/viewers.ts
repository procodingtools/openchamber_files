// Archive and binary tab loaders (ported from main.ts ensureArc/ensureBin).
import { svc, uRead, uStat, asBytes, asNumber, asRecord, asStatInfo, asString } from "./api";
import { store as S, arcLoading, binLoading } from "./state";
import { errMsg, hexDump } from "./util";
import type { ArcState, ArcEntry, BinState, BinInfo } from "./types";
import { t } from "./i18n";

export function ensureArcState(path: string) {
  if (arcLoading.has(path)) return;
  const st = S.arcStates.get(path);
  if (st && (st.entries || st.error)) return;
  arcLoading.add(path);
  const v = arcStateLocal(path);
  void (async () => {
    try {
      if (!S.serviceOk) throw new Error(t("viewer.archiveUnavailable"));
      const r = asRecord(await svc("GET", "/archive-list", { path, max: "2000" }, undefined, undefined, false, 120000));
      const rawEntries = r?.entries;
      const entries: ArcEntry[] = [];
      if (Array.isArray(rawEntries)) {
        for (const item of rawEntries) {
          const rec = asRecord(item);
          const name = asString(rec?.name);
          if (name === undefined) continue;
          entries.push({ name, size: asNumber(rec?.size) ?? 0, dir: rec?.dir === true });
        }
      }
      v.entries = entries;
      v.total = asNumber(r?.total) ?? entries.length;
      v.truncated = r?.truncated === true;
      v.tool = asString(r?.tool) ?? "";
    } catch (e: unknown) { v.error = errMsg(e, 220); }
    finally {
      v.loading = false; arcLoading.delete(path);
    }
  })();
}
function arcStateLocal(path: string): ArcState {
  let st = S.arcStates.get(path);
  if (!st) {
    const fresh: ArcState = { entries: null, loading: true, error: "", filter: "", total: 0, truncated: false, tool: "", inner: null, innerLoading: false };
    S.arcStates.set(path, fresh);
    // Re-read through the reactive map: mutating the fresh object directly would
    // bypass Vue's proxy, leaving the viewer stuck on its loading state.
    st = S.arcStates.get(path) ?? fresh;
  }
  return st;
}
export function ensureBinState(path: string) {
  if (binLoading.has(path) || S.binStates.has(path)) return;
  binLoading.add(path);
  const fresh: BinState = { info: null, hex: "", loading: true, error: "" };
  S.binStates.set(path, fresh);
  // Use the reactive proxy (see arcStateLocal) so the async fill repaints.
  const st = S.binStates.get(path) ?? fresh;
  void (async () => {
    try {
      let info: BinInfo = null;
      if (S.serviceOk) {
        try {
          const raw = await svc("GET", "/file-info", { path });
          const base = asStatInfo(raw);
          info = base ? { ...base, sha256: asString(asRecord(raw)?.sha256) ?? null } : null;
        }
        catch { info = await uStat(path); }
        const bytes = asBytes(await svc("GET", "/download", { path, max: "4096" }, undefined, undefined, true, 60000));
        if (!bytes) throw new Error(t("op.noBytes"));
        st.hex = hexDump(bytes);
      } else {
        info = await uStat(path);
        const content = await uRead(path);
        st.hex = hexDump(new TextEncoder().encode(content.slice(0, 4096)));
      }
      st.info = info;
    } catch (e: unknown) { st.error = errMsg(e, 200); }
    finally {
      st.loading = false; binLoading.delete(path);
    }
  })();
}
