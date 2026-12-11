// Browser watcher: live folder listing + git status (the browser half of the
// external-change story — tabs.ts already polls open files the same way).
// Panel-side polling, not service fs.watch + emit: the host stops an idle
// service after ~10 minutes, while this timer lives as long as the frame does
// and also works when the service isn't approved (host listDir fallback).
import { ensureGitDir, ensureGitTick, uList } from "./api";
import { cwdAbs } from "./paths";
import { store as S, cwdReady } from "./state";
import { applyListing } from "./nav";
import type { Entry } from "./types";

const LIST_MS = 4000;
const GIT_FORCE_EVERY_TICKS = 15; // slow safety net (60s): catches whatever the tick misses (e.g. global excludes)

const listSigByDir = new Map<string, string>();
let watchTimer: ReturnType<typeof setInterval> | null = null;
let pollBusy = false;
let tick = 0;

function sigOf(entries: Entry[]): string {
  let s = `${entries.length  }|`;
  for (const e of entries) s += `${e.name  }:${  e.kind  }:${  e.size ?? "-"  }:${  e.mtime ?? "-"  };`;
  return s;
}

export async function pollBrowser(): Promise<void> {
  if (!cwdReady || pollBusy) return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  if (S.loading || S.busy.size > 0) return; // a full reload or an op owns the list right now
  if (S.search.trim() || S.globalResults) return; // never yank the list under a search
  const dir = cwdAbs();
  tick++;
  pollBusy = true;
  try {
    // host-fallback listing stats up to 120 files per poll: halve that rate
    if (S.serviceOk || tick % 2 === 1) {
      if (!listSigByDir.has(dir) && S.raw.length) {
        // seed from what boot painted so the first tick isn't a redundant refresh
        listSigByDir.set(dir, sigOf(S.raw));
      }
      let all: Entry[];
      try { all = await uList(dir); }
      catch { return; } // transient failure: keep the painted list, retry next tick
      if (dir !== cwdAbs()) return; // navigated away meanwhile
      const sig = sigOf(all);
      if (listSigByDir.get(dir) !== sig) {
        listSigByDir.set(dir, sig);
        applyListing(dir, all); // reuse the poll result: no second list
        // the folder changed, so its badges did too — don't wait out git's 30s cache
        ensureGitDir(dir, true);
        return;
      }
    }
    // git moves without the listing moving (commit/stage), so poll its cheap
    // tick every round and fetch full status only when the tick changes.
    // Listing-signature changes above already force full status immediately.
    if (S.serviceOk) {
      if (tick % GIT_FORCE_EVERY_TICKS === 0) ensureGitDir(dir, true);
      else ensureGitTick(dir);
    }
  } finally {
    pollBusy = false;
  }
}

// Immediate re-check for focus/visibility resync (fire-and-forget at the call site).
export function pokeBrowser(): void { void pollBrowser(); }

export function startBrowserWatcher() {
  if (watchTimer) return;
  watchTimer = setInterval(() => { void pollBrowser(); }, LIST_MS);
}
