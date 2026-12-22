// Shared primitives CSS: injected once at import time so every viewer (rows,
// cards, sheets, archive/binary panes) can rely on these classes being present.
import { injectCss } from "../css";

injectCss("fm-shared", `
.fm-row { display: flex; align-items: center; min-height: 48px; border-radius: 10px; position: relative; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.fm-row:hover { background: var(--fm-fill); }
.fm-lead { width: 42px; height: 48px; display: grid; place-items: center; flex: none; }
span.fm-lead { cursor: default; }
.fm-tile {
  position: relative;
  width: 20px; height: 22px; display: grid; place-items: center; flex: none;
  background: transparent; color: var(--c, var(--fm-muted));
  transition: color .12s, transform .12s;
}
.fm-tile .fm-i { width: 15px; height: 15px; }
.fm-linkbadge {
  position: absolute; right: -3px; bottom: -2px; width: 11px; height: 11px; border-radius: 99px;
  display: grid; place-items: center; background: var(--fm-bg); color: var(--c, var(--fm-muted));
}
.fm-linkbadge .fm-i { width: 8px; height: 8px; }
.fm-open { flex: 1; min-width: 0; align-self: stretch; display: flex; flex-direction: column; justify-content: center; padding: 6px 4px 6px 0; gap: 1px; }
.fm-nm { font-size: 12.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fm-nm.dir { font-weight: 620; }
.fm-mt { font-size: 11px; color: var(--fm-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.fm-more-btn { width: 32px; height: 32px; }
.fm-skel { display: flex; align-items: center; gap: 10px; height: 48px; padding: 0 8px; }
.fm-skel i { width: 30px; height: 30px; border-radius: 10px; background: var(--fm-fill); flex: none; }
.fm-skel b { flex: 1; display: block; height: 10px; border-radius: 6px; background: var(--fm-fill); max-width: var(--w, 60%); }
.fm-skel i, .fm-skel b { animation: fm-pulse 1.2s ease-in-out infinite; }
.fm-empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 5px; padding: 32px 16px; color: var(--fm-muted); }
.fm-empty .ring { width: 42px; height: 42px; border-radius: 16px; display: grid; place-items: center; background: var(--fm-fill); margin-bottom: 5px; }
.fm-empty .ring .fm-i { width: 20px; height: 20px; }
.fm-empty b { color: var(--fm-fg); font-size: 12.5px; font-weight: 600; }
.fm-hint { padding: 6px 12px; color: var(--fm-muted); font-size: 11.5px; }
.fm-center { display: flex; justify-content: center; padding: 8px 0 16px; }
.fm-input { height: var(--fm-ctl); min-height: 32px; border: 1px solid var(--fm-line, var(--fm-border)); border-radius: 10px; background: var(--fm-bg); color: var(--fm-fg); padding: 0 10px; font-size: 12.5px; min-width: 0; flex: 1; }
.fm-inprev { border-top: 1px solid var(--fm-line, var(--fm-border)); padding: 10px 12px 16px; display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.fm-inprev-hd { display: flex; align-items: center; gap: 8px; }
.fm-inprev-hd b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
.fm-pre { white-space: pre-wrap; line-height: 1.55; margin: 10px 0 0; max-height: 50vh; overflow: auto; }
.fm-kv { display: grid; grid-template-columns: 90px 1fr; gap: 8px 12px; margin: 10px 0 4px; font-size: 12.5px; }
.fm-kv dt { color: var(--fm-muted); }
.fm-kv dd { margin: 0; word-break: break-all; font-variant-numeric: tabular-nums; }
.fm-group-label { font-size: 11.5px; font-weight: 600; color: var(--fm-muted); padding: 10px 4px 6px; }
.mono { font-family: var(--fm-mono); }
`);
