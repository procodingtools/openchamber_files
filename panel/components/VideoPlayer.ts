// VideoPlayer: custom video player with seek/volume/loop/speed, gestures,
// keyboard shortcuts and a portrait rail.
// Redesign: one floating glass control bar, a single focal play button,
// hover-time scrubber, options menu (speed / loop / PiP), edge scrubber in
// portrait. Loaders (chunked / full-file) still live in media.ts.
import { defineComponent, h, ref, computed, onBeforeUnmount } from "vue";
import { injectCss } from "../css";
import { Icon } from "./controls";
import { store as S } from "../state";
import { base } from "../paths";
import { toast } from "../api";
import { ensureVid, dropVid, vidMime } from "../media";
import { fmtDur, errMsg } from "../util";
import { t as tx } from "../i18n";

export const VideoPlayer = defineComponent({
  name: "VideoPlayer",
  props: { path: { type: String, required: true } },
  setup(props) {
    injectCss("fm-vid", `
.fm-vid { display: flex; flex-direction: column; gap: 8px; padding: 12px 12px 0; }
.fm-preview .fm-vid { padding: 4px 0 0; }

/* ---------- stage ---------- */
.fm-vidstage { --vp-accent: var(--fm-accent, #4f8cff); --vp-glass: rgba(16,17,20,.74);
  position: relative; border-radius: 16px; overflow: hidden; background: #000; color: #fff;
  box-shadow: 0 0 0 1px var(--fm-border); touch-action: manipulation; -webkit-user-select: none; user-select: none; }
.fm-vidstage:not(.orient-v) { container-type: inline-size; }
.fm-vidstage:focus-visible { outline: 2px solid var(--vp-accent); outline-offset: 2px; }
.fm-vidstage video { display: block; width: 100%; max-height: 70vh; background: #000; transition: opacity .16s ease; }
/* standby preload element: stacked over the visible one at opacity 0 until
   promotion crossfades it in (see tryPromote). It keeps loading while
   transparent; the old frame stays painted underneath, so buffered updates
   read as a dissolve, never a cut to black. */
.fm-vidstage video.alt { position: absolute; left: 0; top: 0; width: 100%; height: 100%; opacity: 0; pointer-events: none; }
.fm-vidstage.orient-v { width: fit-content; max-width: 100%; margin: 0 auto; }
.fm-vidstage.orient-v video { width: auto; max-height: 86vh; max-width: 100%; }

/* ---------- top: title ---------- */
.fm-vidtop { position: absolute; top: 0; left: 0; right: 0; z-index: 2; display: flex; align-items: center; gap: 12px;
  padding: 12px 14px 32px; background: linear-gradient(to bottom, rgba(0,0,0,.55), transparent);
  font-size: 12.5px; font-weight: 600; pointer-events: none; }
.fm-vidtitle { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-shadow: 0 1px 3px rgba(0,0,0,.5); }
.fm-vidbuf { font-size: 11.5px; font-weight: 500; color: rgba(255,255,255,.75); white-space: nowrap; font-variant-numeric: tabular-nums; }

/* ---------- centre play / replay ---------- */
.fm-vidcenter { position: absolute; left: 50%; top: 50%; z-index: 3; width: 68px; height: 68px; margin: -34px 0 0 -34px;
  padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; color: #fff; cursor: pointer;
  background: rgba(16,17,20,.62); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
  box-shadow: inset 0 0 0 1px rgba(255,255,255,.14), 0 6px 24px rgba(0,0,0,.4);
  opacity: 0; transform: scale(.86); pointer-events: none; transition: opacity .16s ease, transform .16s ease, background .15s; }
.fm-vidstage.paused .fm-vidcenter { opacity: 1; transform: none; pointer-events: auto; }
.fm-vidcenter:hover { background: rgba(16,17,20,.82); }
.fm-vidcenter:focus-visible { outline: 2px solid var(--vp-accent); outline-offset: 3px; }
.fm-vidcenter .fm-i { width: 28px; height: 28px; }

/* gesture feedback (double-tap seek, hold 2x, swipe seek / volume / brightness) */
.fm-vidbadge { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); z-index: 4; padding: 5px 13px;
  border-radius: 99px; background: rgba(16,17,20,.78); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
  font-size: 12.5px; font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap;
  opacity: 0; transition: opacity .15s; pointer-events: none; }
.fm-vidstage.fast .fm-vidbadge, .fm-vidstage.flash .fm-vidbadge { opacity: 1; }

/* ---------- control bar ---------- */
.fm-vidbar { position: absolute; left: 0; right: 0; bottom: 10px; z-index: 2; width: calc(100% - 20px); max-width: 880px; margin: 0 auto;
  padding: 8px 8px 8px; border-radius: 16px; background: var(--vp-glass);
  -webkit-backdrop-filter: blur(16px) saturate(1.4); backdrop-filter: blur(16px) saturate(1.4);
  box-shadow: 0 10px 30px rgba(0,0,0,.38), inset 0 0 0 1px rgba(255,255,255,.09); }

/* scrubber */
.fm-vidtrack { --th: 18px; position: relative; height: var(--th); margin: 0 6px 2px; }
.fm-viddl, .fm-vidbufline, .fm-vidplayline { position: absolute; left: 0; top: calc(var(--th) / 2 - 2px); height: 6px; border-radius: 99px;
  transition: height .12s ease, top .12s ease; }
.fm-viddl { right: 0; background: rgba(255,255,255,.22); }
.fm-vidbufline { width: 0; background: rgba(255,255,255,.38); }
.fm-vidplayline { width: 0; background: var(--vp-accent); }
.fm-vidtrack:hover :is(.fm-viddl, .fm-vidbufline, .fm-vidplayline),
.fm-vidtrack:focus-within :is(.fm-viddl, .fm-vidbufline, .fm-vidplayline) { height: 6px; top: calc(var(--th) / 2 - 3px); }
.fm-vidseek { position: relative; z-index: 1; display: block; width: 100%; height: var(--th); margin: 0; background: transparent;
  -webkit-appearance: none; appearance: none; cursor: pointer; accent-color: var(--vp-accent); }
.fm-vidseek:focus { outline: none; }
.fm-vidseek:focus-visible { outline: 2px solid var(--vp-accent); outline-offset: 2px; border-radius: 6px; }
.fm-vidseek::-webkit-slider-runnable-track { height: 4px; background: transparent; }
.fm-vidseek::-moz-range-track { height: 4px; background: transparent; }
.fm-vidseek::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; margin-top: -4.6px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 5px rgba(0,0,0,.55); transform: scale(0); transition: transform .12s ease; }
.fm-vidseek::-moz-range-thumb { width: 16px; height: 16px; border: 0; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 5px rgba(0,0,0,.55); transform: scale(0); transition: transform .12s ease; }
.fm-vidtrack:hover .fm-vidseek::-webkit-slider-thumb, .fm-vidseek:focus-visible::-webkit-slider-thumb, .fm-vidseek:active::-webkit-slider-thumb { transform: scale(1); }
.fm-vidtrack:hover .fm-vidseek::-moz-range-thumb, .fm-vidseek:focus-visible::-moz-range-thumb, .fm-vidseek:active::-moz-range-thumb { transform: scale(1); }
.fm-vidtip { position: absolute; bottom: calc(100% + 2px); transform: translateX(-50%); padding: 2px 6px; border-radius: 6px;
  background: rgba(0,0,0,.82); font: 11.5px/1.5 var(--fm-mono, ui-monospace, monospace); font-variant-numeric: tabular-nums;
  white-space: nowrap; opacity: 0; pointer-events: none; transition: opacity .1s; }
.fm-vidtrack.hov .fm-vidtip { opacity: 1; }

/* buttons row */
.fm-vidrow { display: flex; align-items: center; gap: 2px; }
.fm-vb { flex: none; display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 10px;
  background: transparent; color: #fff; cursor: pointer; transition: background .12s, transform .08s; }
.fm-vb:hover { background: rgba(255,255,255,.14); }
.fm-vb:active { transform: scale(.94); }
.fm-vb:focus-visible, .fm-vidskip:focus-visible, .fm-vidchip:focus-visible, .fm-vm-i:focus-visible, .fm-vm-r:focus-visible { outline: 2px solid var(--vp-accent); outline-offset: 1px; }
.fm-vb .fm-i { width: 18px; height: 18px; }
.fm-vb.main { width: 38px; height: 38px; margin-right: 4px; border-radius: 50%; background: #fff; color: #111; }
.fm-vb.main:hover { background: rgba(255,255,255,.86); }
.fm-vb.main .fm-i { width: 19px; height: 19px; }
.fm-vb[aria-expanded="true"] { background: rgba(255,255,255,.2); }
.fm-vidskip { flex: none; height: 30px; padding: 0 7px; border: 0; border-radius: 6px; background: transparent; color: rgba(255,255,255,.9);
  font-size: 12px; font-weight: 650; font-variant-numeric: tabular-nums; cursor: pointer; transition: background .12s; }
.fm-vidskip:hover { background: rgba(255,255,255,.14); }
.fm-time { padding: 0 8px; font-family: var(--fm-mono, ui-monospace, monospace); font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.fm-time .dur { opacity: .55; }
.fm-vidsp { flex: 1; min-width: 8px; }
.fm-vidchip { flex: none; height: 26px; min-width: 46px; padding: 0 10px; margin-right: 2px; border-radius: 99px; color: #fff;
  border: 1px solid rgba(255,255,255,.22); background: transparent; font-size: 12px; font-weight: 650; font-variant-numeric: tabular-nums;
  cursor: pointer; transition: background .12s; }
.fm-vidchip:hover { background: rgba(255,255,255,.14); }
.fm-vidchip.on { background: rgba(255,255,255,.18); border-color: rgba(255,255,255,.4); }
.fm-vidvg { display: flex; align-items: center; }
.fm-vidvol { width: 0; margin: 0; opacity: 0; accent-color: var(--vp-accent); transition: width .18s ease, opacity .18s ease, margin .18s ease; }
.fm-vidvg:hover .fm-vidvol, .fm-vidvg:focus-within .fm-vidvol { width: 64px; margin: 0 6px 0 2px; opacity: 1; }

/* ---------- options menu: speed / loop / picture in picture ---------- */
.fm-vidmenu { position: absolute; right: 10px; bottom: 92px; z-index: 5; width: 232px; padding: 8px; border-radius: 16px;
  background: rgba(20,22,27,.95); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
  box-shadow: 0 12px 34px rgba(0,0,0,.5), inset 0 0 0 1px rgba(255,255,255,.08);
  display: flex; flex-direction: column; gap: 2px;
  opacity: 0; visibility: hidden; transform: translateY(6px) scale(.98); transform-origin: bottom right;
  transition: opacity .15s ease, transform .15s ease, visibility 0s linear .15s; }
.fm-vidmenu.open { opacity: 1; visibility: visible; transform: none; transition-delay: 0s; }
.fm-vm-h { padding: 4px 6px 6px; font-size: 12px; font-weight: 600; color: rgba(255,255,255,.62); }
.fm-vm-rates { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; margin-bottom: 6px; }
.fm-vm-r { height: 30px; border: 0; border-radius: 6px; background: rgba(255,255,255,.08); color: #fff; font-size: 12.5px; font-weight: 600;
  font-variant-numeric: tabular-nums; cursor: pointer; transition: background .12s; }
.fm-vm-r:hover { background: rgba(255,255,255,.16); }
.fm-vm-r.on { background: #fff; color: #111; }
.fm-vm-i { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 34px; padding: 0 8px; border: 0; border-radius: 6px;
  background: none; color: #fff; font-size: 13px; text-align: left; cursor: pointer; transition: background .12s; }
.fm-vm-i:hover { background: rgba(255,255,255,.12); }
.fm-vm-i .fm-i { width: 16px; height: 16px; }
.fm-vm-sw { position: relative; margin-left: auto; width: 30px; height: 18px; border-radius: 99px; background: rgba(255,255,255,.22); transition: background .15s; }
.fm-vm-sw::after { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: transform .15s; }
.fm-vm-i[aria-checked="true"] .fm-vm-sw { background: var(--vp-accent); }
.fm-vm-i[aria-checked="true"] .fm-vm-sw::after { transform: translateX(12px); }
.fm-vm-info { padding: 6px 8px 2px; font-size: 11.5px; color: rgba(255,255,255,.55); font-variant-numeric: tabular-nums; }

/* ---------- narrow players (side panels) ---------- */
@container (max-width: 480px) {
  .fm-vidskip, .fm-vidvol { display: none; }
}
@container (max-width: 360px) {
  .fm-time .dur { display: none; }
}

/* ---------- portrait: action rail on the right + scrubber along the bottom edge ---------- */
.fm-vidstage.orient-v .fm-vidbar { left: auto; right: 8px; bottom: 18px; width: auto; max-width: none; margin: 0; padding: 6px 4px; border-radius: 16px; }
.fm-vidstage.orient-v .fm-vidrow { flex-direction: column; gap: 4px; }
.fm-vidstage.orient-v .fm-vb.main { margin: 0 0 2px; }
.fm-vidstage.orient-v .fm-vidchip { margin: 0; }
.fm-vidstage.orient-v :is(.fm-vidskip, .fm-time, .fm-vidsp, .fm-vidvol) { display: none; }
.fm-vidstage.orient-v .fm-vidmenu { right: 64px; bottom: 18px; }
.fm-vidtrack.edge { --th: 24px; position: absolute; left: 0; right: 0; bottom: 0; z-index: 2; margin: 0; }
.fm-vidtrack.edge :is(.fm-viddl, .fm-vidbufline, .fm-vidplayline) { top: calc(var(--th) - 6px); height: 6px; border-radius: 0; }
.fm-vidtrack.edge:hover :is(.fm-viddl, .fm-vidbufline, .fm-vidplayline),
.fm-vidtrack.edge:focus-within :is(.fm-viddl, .fm-vidbufline, .fm-vidplayline) { top: calc(var(--th) - 6px); height: 6px; }
.fm-vidtrack.edge .fm-vidseek::-webkit-slider-thumb { display: none; }
.fm-vidtrack.edge .fm-vidseek::-moz-range-thumb { display: none; }

/* ---------- touch + motion ---------- */
@media (pointer: coarse) {
  .fm-vb { width: 40px; height: 40px; }
  .fm-vb.main { width: 44px; height: 44px; }
  .fm-vidtrack { --th: 28px; }
  .fm-vidtrack.edge { --th: 30px; }
  .fm-vidvg .fm-vidvol { display: none; }
  .fm-vm-r { height: 36px; }
  .fm-vm-i { min-height: 40px; }
  .fm-vidseek::-webkit-slider-thumb { transform: scale(1); }
  .fm-vidseek::-moz-range-thumb { transform: scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .fm-vidstage, .fm-vidstage * { transition: none !important; }
}
`);
    ensureVid(props.path);
    const st = computed(() => S.vidStates.get(props.path) ?? { url: null, mime: vidMime(props.path), loading: true, error: "", progress: 0, size: 0, stream: false, total: 0, loaded: 0 });
    // ---- player-local reactive state ----
    const playing = ref(false), ended = ref(false), muted = ref(false), volume = ref(1), loop = ref(false), rate = ref(1);
    const time = ref("0:00 / 0:00"), seekVal = ref(0), playPct = ref(0), bufPct = ref(0);
    const menuOpen = ref(false), flashOn = ref(false), flashText = ref(tx("viewer.speedBadge"));
    const fastOn = ref(false), portrait = ref(false);
    const hoverOn = ref(false), hoverPct = ref(0), hoverTxt = ref("0:00");
    let scrub = false, flashT: ReturnType<typeof setTimeout> | null = null;
    let clickTimer: ReturnType<typeof setTimeout> | null = null; // single-click delay: a second click turns it into a double-click seek
    let lpTimer: ReturnType<typeof setTimeout> | null = null, lpActive = false, lpJust = false, lpRate = 1;
    let swipeMode: null | "seek" | "vol" | "bright" = null;
    let sx = 0, sy = 0, sT = -1, sVol = 1, sBright = 1, swipeTo = -1;
    const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]; // menu + , . keys
    const QUICK = [1, 1.25, 1.5, 2];            // the speed chip cycles through these
    const fmtRate = (r: number) => `${r  }×`;
    const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
    let vEl: HTMLVideoElement | null = null; // active (visible) element
    let vPre: HTMLVideoElement | null = null; // standby preload element
    let vA: HTMLVideoElement | null = null, vB: HTMLVideoElement | null = null;
    const showA = ref(true);
    let stageEl: HTMLElement | null = null;
    // Double-buffered swaps: media.ts publishes a new Blob URL as the fill
    // grows; the standby preloads it and is promoted once it can play at the
    // live position, so swaps never blank the frame. Plain locals + one ref.
    let lastPath = "";
    let pinned: string | null = null; // Blob URL on the visible element
    let preDead = ""; // prefix URL whose preload failed (never retried)
    let fading = false; // crossfade in flight (see tryPromote)
    let fadePath = "", fadeUrl = "";
    let fadeTimer: ReturnType<typeof setTimeout> | null = null;
    const syncPointers = () => {
      const next = showA.value ? vA : vB;
      if (next) vEl = next;
      vPre = showA.value ? vB : vA;
    };

    const flash = (text: string) => {
      if (lpActive) return;
      flashText.value = text; flashOn.value = true;
      if (flashT !== null) clearTimeout(flashT);
      flashT = setTimeout(() => { flashOn.value = false; }, 650);
    };
    const toggle = () => {
      const v = vEl; if (!v) return;
      if (v.ended) v.currentTime = 0;
      if (v.paused || v.ended) void v.play().catch(() => { /* autoplay blocked */ }); else v.pause();
    };
    const applyRate = (r: number) => {
      const v = vEl; if (!v) return;
      v.playbackRate = r; rate.value = r;
    };
    const bumpRate = (dir: 1 | -1) => {
      const i = RATES.indexOf(rate.value);
      const from = i < 0 ? RATES.indexOf(1) : i;
      const r = RATES[clamp(from + dir, 0, RATES.length - 1)];
      if (r === undefined) return;
      applyRate(r); flash(fmtRate(r));
    };
    const cycleRate = () => {
      const r = QUICK[(QUICK.indexOf(rate.value) + 1) % QUICK.length]; // unknown rate -> back to 1×
      if (r === undefined) return;
      applyRate(r); flash(fmtRate(r));
    };
    const setLoop = (on: boolean) => { const v = vEl; if (v) v.loop = on; loop.value = on; };
    const setMute = (on: boolean) => { const v = vEl; if (v) v.muted = on; muted.value = on; };
    const setVol = (n: number) => {
      const v = vEl; if (!v) return;
      v.volume = clamp(n, 0, 1); v.muted = v.volume <= 0;
      volume.value = v.volume; muted.value = v.muted;
    };
    const skip = (d: number) => {
      const v = vEl; if (!v || !isFinite(v.duration)) return;
      v.currentTime = clamp(v.currentTime + d, 0, v.duration);
      flash(`${(d > 0 ? "+" : "−") + Math.abs(d)  }s`);
    };
    const lpCancelHold = () => {
      if (lpTimer !== null) { clearTimeout(lpTimer); lpTimer = null; }
      const v = vEl;
      if (lpActive && v) {
        lpActive = false; v.playbackRate = lpRate; fastOn.value = false; lpJust = true;
        setTimeout(() => { lpJust = false; }, 400);
      }
    };
    const onVideoPointerDown = () => {
      const v = vEl; if (!v) return;
      lpJust = false;
      if (lpTimer !== null) { clearTimeout(lpTimer); lpTimer = null; }
      lpTimer = setTimeout(() => {
        lpActive = true; lpRate = v.playbackRate; v.playbackRate = 2;
        flashText.value = tx("viewer.speedBadge"); fastOn.value = true;
      }, 450);
    };
    const paintLines = () => {
      const v = vEl; if (!v) return;
      if (isFinite(v.duration) && v.duration) {
        playPct.value = (v.currentTime / v.duration) * 100;
        try {
          const b = v.buffered;
          if (b.length) bufPct.value = Math.min(100, (b.end(b.length - 1) / v.duration) * 100);
        } catch { /* no buffered ranges yet */ }
      }
    };
    const updatePortrait = () => {
      const v = vEl; if (!v) return;
      const ph = v.videoHeight || 0;
      portrait.value = ph > 0 && v.videoWidth / ph < 0.95;
    };
    const onLoaded = (e: Event) => {
      const el = e.target;
      if (!(el instanceof HTMLVideoElement)) return;
      if (el === vEl) {
        time.value = `0:00 / ${  fmtDur(el.duration)}`;
        updatePortrait();
        paintLines();
        return;
      }
      // Standby has metadata: sync it to the live position; promotion waits
      // for the seek plus enough data (see onPreReady/tryPromote).
      const v = vEl;
      try { el.currentTime = v ? v.currentTime || 0 : 0; } catch { /* seekable once data arrives */ }
    };
    // Promote the standby to visible once it shows the newest prefix at the
    // live position. Promotion is a crossfade: the old frame stays painted
    // under the new one for ~180ms, so buffered updates read as a dissolve
    // and can never cut to black — even if the new element's first frame is
    // still decoding, the worst case is a brief dim, not a flash.
    const tryPromote = () => {
      const s = st.value;
      const pre = vPre;
      if (fading) return;
      if (!s.stream || !s.url || s.url === pinned || s.url === preDead || !pre) return;
      if (!pre.currentSrc || pre.currentSrc !== s.url) return; // not showing this prefix yet
      if (pre.seeking) return;
      const v = vEl;
      const pos = v ? v.currentTime || 0 : 0;
      if (Math.abs(pre.currentTime - pos) > 0.75) {
        try { pre.currentTime = pos; } catch { /* not seekable yet */ }
        return;
      }
      if (pre.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
      const wasPlaying = !!v && !v.paused && !v.ended;
      try { v?.pause(); } catch { /* already stopped */ }
      // Inline opacity beats the .alt class, so both elements animate through
      // the base transition; finalize() hands control back to Vue's classes.
      fading = true; fadePath = props.path; fadeUrl = s.url;
      pre.style.opacity = "1";
      if (v) v.style.opacity = "0";
      if (wasPlaying) { playing.value = true; void pre.play().catch(() => { /* autoplay blocked */ }); }
      fadeTimer = setTimeout(() => {
        fadeTimer = null; fading = false;
        if (props.path !== fadePath) {
          // File changed mid-fade: the path-reset block owns the elements now.
          try { if (vA) vA.style.opacity = ""; if (vB) vB.style.opacity = ""; } catch { /* already reset */ }
          return;
        }
        pinned = fadeUrl;
        showA.value = !showA.value;
        syncPointers();
        pre.style.opacity = "";
        if (v) v.style.opacity = "";
        tryPromote(); // a newer prefix may already wait on the new standby
      }, 180);
    };
    const onPreReady = (e: Event) => { if (e.target !== vEl) tryPromote(); };
    const onErrEvt = (e: Event) => {
      if (e.target !== vEl) {
        // Standby preload failed: abandon this prefix, keep playing the
        // current one (the fill loop ends on the full Blob anyway).
        preDead = st.value.url ?? "";
        return;
      }
      onErr();
    };
    const onPlayEvt = (e: Event) => { if (e.target !== vEl) return; playing.value = true; ended.value = false; };
    const onPauseEvt = (e: Event) => { if (e.target !== vEl) return; playing.value = false; };
    const onEndedEvt = (e: Event) => { if (e.target !== vEl) return; playing.value = false; ended.value = true; };
    const onDurChg = () => { const v = vEl; if (v) time.value = `${fmtDur(v.currentTime)  } / ${  fmtDur(v.duration)}`; };
    const onVolChg = () => { const v = vEl; if (!v) return; muted.value = v.muted; if (!v.muted) volume.value = v.volume; };
    const hookVid = (el: unknown, which: "a" | "b") => {
      if (!(el instanceof HTMLVideoElement)) return;
      if (which === "a") vA = el; else vB = el;
      el.addEventListener("pointerdown", onVideoPointerDown);
      el.addEventListener("pointerup", lpCancelHold);
      el.addEventListener("pointercancel", lpCancelHold);
      el.addEventListener("touchstart", onTouchStart, { passive: true });
      el.addEventListener("touchmove", onTouchMove, { passive: false });
      el.addEventListener("touchend", onTouchEnd);
      el.addEventListener("resize", updatePortrait);
      syncPointers();
    };
    const dropVidEl = (which: "a" | "b") => () => {
      lpCancelHold();
      if (which === "a") vA = null; else vB = null;
      syncPointers();
    };
    const onTimeUpdate = () => {
      const v = vEl; if (!v) return;
      time.value = `${fmtDur(v.currentTime)  } / ${  fmtDur(v.duration)}`;
      if (!scrub && isFinite(v.duration) && v.duration) seekVal.value = Math.round((v.currentTime / v.duration) * 1000);
      paintLines();
    };
    const onErr = () => {
      const p = props.path;
      dropVid(p);
      S.vidStates.set(p, { url: null, mime: vidMime(p), loading: false, error: tx("viewer.couldNotLoadVideo"), progress: 0, size: 0, stream: false, total: 0, loaded: 0 });
    };
    // Single click toggles play/pause. A second click within 280ms is a
    // double-click: edges seek ∓5s, middle toggles once.
    const stageClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t || t.closest("button,input")) return; // controls handle themselves
      const stage = e.currentTarget as HTMLElement | null;
      if (!stage) return;
      if (menuOpen.value && !t.closest(".fm-vidmenu")) { menuOpen.value = false; }
      if (lpJust) { lpJust = false; return; } // a hold or swipe just ended: swallow the click
      const r = stage.getBoundingClientRect();
      const x = (e.clientX - r.left) / Math.max(1, r.width);
      if (clickTimer !== null) {
        clearTimeout(clickTimer); clickTimer = null;
        const v = vEl; if (!v || !isFinite(v.duration) || !v.duration) return;
        if (x < 0.35) skip(-5);
        else if (x > 0.65) skip(5);
        else toggle();
        return;
      }
      clickTimer = setTimeout(() => { clickTimer = null; toggle(); }, 280);
    };
    const stageKeydown = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (!t) return;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
      if (t.tagName === "BUTTON" && (e.key === " " || e.key === "Enter")) return; // native click
      const k = e.key;
      if (k === " " || k === "k" || k === "K") { e.preventDefault(); toggle(); }
      else if (k === "j" || k === "J") { skip(-10); }
      else if (k === "l" || k === "L") { skip(10); }
      else if (k === "ArrowLeft") { skip(-5); }
      else if (k === "ArrowRight") { skip(5); }
      else if (k === "ArrowUp") { e.preventDefault(); setVol((vEl?.volume ?? 1) + 0.05); flash(tx("viewer.volumeBadge", { n: Math.round((vEl?.volume ?? 1) * 100) })); }
      else if (k === "ArrowDown") { e.preventDefault(); setVol((vEl?.volume ?? 1) - 0.05); flash(tx("viewer.volumeBadge", { n: Math.round((vEl?.volume ?? 1) * 100) })); }
      else if (k === "m" || k === "M") { setMute(!muted.value); }
      else if (k === "," || k === "<") { e.preventDefault(); bumpRate(-1); }
      else if (k === "." || k === ">") { e.preventDefault(); bumpRate(1); }
      else if (k.length === 1 && k >= "0" && k <= "9") {
        const v = vEl;
        if (v && isFinite(v.duration) && v.duration) v.currentTime = v.duration * (Number(k) / 10);
      } else if (k === "Escape") { if (menuOpen.value) { menuOpen.value = false; e.stopPropagation(); } }
    };
    const onTouchStart = (e: TouchEvent) => {
      const v = vEl; if (!v) return;
      if (e.touches.length !== 1) { swipeMode = null; return; }
      const t = e.touches[0];
      if (!t) { swipeMode = null; return; }
      sx = t.clientX; sy = t.clientY;
      sT = isFinite(v.duration) ? v.currentTime : -1;
      sVol = v.volume; sBright = parseFloat(v.dataset.bright ?? "1") || 1; swipeTo = -1;
      swipeMode = null; lpJust = false;
    };
    const onTouchMove = (e: TouchEvent) => {
      const v = vEl; if (!v) return;
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (!swipeMode) {
        if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
        lpCancelHold(); // a swipe is not a hold: drop any 2× before it starts
        const r = (stageEl ?? v).getBoundingClientRect();
        const relX = (sx - r.left) / Math.max(1, r.width);
        if (Math.abs(dx) > Math.abs(dy)) swipeMode = "seek";
        else swipeMode = relX > 0.7 ? "vol" : relX < 0.3 ? "bright" : null;
        if (!swipeMode) return;
      }
      e.preventDefault();
      if (swipeMode === "seek" && sT >= 0 && isFinite(v.duration) && v.duration) {
        const nt = clamp(sT + dx * 0.12, 0, v.duration);
        const d = Math.round(nt - sT);
        flash(`${(d >= 0 ? "+" : "−") + fmtDur(Math.abs(d))  } → ${  fmtDur(nt)}`);
        swipeTo = nt;
      } else if (swipeMode === "vol") {
        const nv = clamp(sVol - dy / 220, 0, 1);
        setVol(nv);
        flash(tx("viewer.volumeBadge", { n: Math.round(nv * 100) }));
      } else if (swipeMode === "bright") {
        const nb = clamp(sBright - dy / 220, 0.4, 2);
        v.style.filter = nb === 1 ? "" : `brightness(${  nb.toFixed(2)  })`;
        v.dataset.bright = String(nb);
        flash(tx("viewer.brightBadge", { n: Math.round(nb * 100) }));
      }
    };
    const onTouchEnd = () => {
      const v = vEl; if (!v) return;
      if (lpTimer !== null) { clearTimeout(lpTimer); lpTimer = null; }
      const hadGesture = swipeMode !== null || lpActive;
      if (lpActive) { lpActive = false; v.playbackRate = lpRate; fastOn.value = false; }
      if (swipeMode === "seek" && swipeTo >= 0) v.currentTime = swipeTo;
      swipeTo = -1;
      if (hadGesture) { lpJust = true; setTimeout(() => { lpJust = false; }, 400); }
      swipeMode = null;
      setTimeout(() => { flashOn.value = false; }, 700);
    };
    onBeforeUnmount(() => {
      if (clickTimer !== null) { clearTimeout(clickTimer); clickTimer = null; }
      if (lpTimer !== null) { clearTimeout(lpTimer); lpTimer = null; }
      if (flashT !== null) { clearTimeout(flashT); flashT = null; }
      if (fadeTimer !== null) { clearTimeout(fadeTimer); fadeTimer = null; }
    });

    // scrubber: shared by the in-bar track (landscape) and the edge track (portrait)
    const track = (edge: boolean) => h("div", {
      class: `fm-vidtrack${  edge ? " edge" : ""  }${hoverOn.value ? " hov" : ""}`,
      onPointermove: (e: PointerEvent) => {
        if (e.pointerType !== "mouse") return;
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const p = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
        const v = vEl;
        hoverPct.value = p * 100;
        hoverTxt.value = v && isFinite(v.duration) ? fmtDur(p * v.duration) : "0:00";
        hoverOn.value = true;
      },
      onPointerleave: () => { hoverOn.value = false; },
    }, [
      h("div", { class: "fm-vidtip", style: { left: `clamp(24px, ${  hoverPct.value  }%, calc(100% - 24px))` } }, hoverTxt.value),
      h("div", { class: "fm-viddl" }),
      h("div", { class: "fm-vidbufline", style: { width: `${bufPct.value  }%` } }),
      h("div", { class: "fm-vidplayline", style: { width: `${playPct.value  }%` } }),
      h("input", {
        class: "fm-vidseek", type: "range", min: "0", max: "1000", value: String(seekVal.value),
        "aria-label": tx("viewer.seek"),
        onPointerdown: () => { scrub = true; },
        onPointerup: () => { scrub = false; },
        onPointercancel: () => { scrub = false; },
        onChange: () => { scrub = false; },
        onInput: (e: Event) => {
          const v = vEl;
          if (!v || !isFinite(v.duration) || !v.duration) return;
          const n = Number((e.target as HTMLInputElement).value);
          seekVal.value = n; playPct.value = n / 10; // follow the thumb immediately
          v.currentTime = (n / 1000) * v.duration;
        },
      }),
    ]);

    return () => {
      const s = st.value;
      if (!s.url) pinned = null;
      if (s.url) {
        // New file reuses this instance across tabs: drop pinned state and
        // park both elements back on A so no stale frame survives.
        if (props.path !== lastPath) {
          lastPath = props.path; pinned = null; preDead = ""; fading = false; fadePath = ""; fadeUrl = "";
          if (fadeTimer !== null) { clearTimeout(fadeTimer); fadeTimer = null; }
          try { vA?.pause(); vB?.pause(); } catch { /* already stopped */ }
          try { if (vA) vA.style.opacity = ""; if (vB) vB.style.opacity = ""; } catch { /* already reset */ }
          if (!showA.value) showA.value = true;
          syncPointers();
        }
        // The visible element keeps its (already playable) URL; the standby
        // preloads the newest prefix and promotes itself once ready, so the
        // frame never blanks while buffering advances.
        const visSrc = pinned ?? s.url;
        const preSrc = s.stream && s.url !== pinned && s.url !== preDead ? s.url : null;
        const aSrc = showA.value ? visSrc : preSrc;
        const bSrc = showA.value ? preSrc : visSrc;
        const docPip = document as unknown as { pictureInPictureEnabled?: unknown };
        const pipProto = HTMLVideoElement.prototype as unknown as { requestPictureInPicture?: unknown };
        const pip = typeof document !== "undefined" && docPip.pictureInPictureEnabled === true
          && typeof pipProto.requestPictureInPicture === "function";
        const [cur, dur] = time.value.split(" / ");
        const stage = h("div", {
          class: `fm-vidstage${  portrait.value ? " orient-v" : ""
             }${!playing.value ? " paused" : ""  }${flashOn.value ? " flash" : ""  }${fastOn.value ? " fast" : ""}`,
          tabIndex: 0, role: "region", "aria-label": tx("viewer.videoPlayer", { name: base(props.path) }),
          onClick: stageClick,
          onKeydown: stageKeydown,
          onVnodeMounted: ({ el }) => { if (el instanceof HTMLElement) stageEl = el; },
          onVnodeBeforeUnmount: () => { stageEl = null; },
        }, [
          h("video", {
            src: aSrc ?? undefined, preload: "auto", playsinline: true,
            class: showA.value ? undefined : "alt",
            "aria-hidden": showA.value ? undefined : "true",
            onContextmenu: (e: Event) => { e.preventDefault(); },
            onVnodeMounted: ({ el }) => { hookVid(el, "a"); },
            onVnodeBeforeUnmount: dropVidEl("a"),
            onPlay: onPlayEvt,
            onPause: onPauseEvt,
            onEnded: onEndedEvt,
            onLoadedmetadata: onLoaded,
            onTimeupdate: onTimeUpdate,
            onProgress: paintLines,
            onDurationchange: onDurChg,
            onVolumechange: onVolChg,
            onSeeked: onPreReady,
            onCanplay: onPreReady,
            onError: onErrEvt,
          }),
          h("video", {
            src: bSrc ?? undefined, preload: "auto", playsinline: true,
            class: showA.value ? "alt" : undefined,
            "aria-hidden": showA.value ? "true" : undefined,
            onContextmenu: (e: Event) => { e.preventDefault(); },
            onVnodeMounted: ({ el }) => { hookVid(el, "b"); },
            onVnodeBeforeUnmount: dropVidEl("b"),
            onPlay: onPlayEvt,
            onPause: onPauseEvt,
            onEnded: onEndedEvt,
            onLoadedmetadata: onLoaded,
            onTimeupdate: onTimeUpdate,
            onProgress: paintLines,
            onDurationchange: onDurChg,
            onVolumechange: onVolChg,
            onSeeked: onPreReady,
            onCanplay: onPreReady,
            onError: onErrEvt,
          }),

          // title (+ streaming buffer % once Slice 3 publishes early URLs)
          h("div", { class: "fm-vidtop" }, [
            h("span", { class: "fm-vidtitle" }, base(props.path)),
            s.loading ? h("span", { class: "fm-vidbuf" }, tx("viewer.buffered", { n: Math.round((s.progress || 0) * 100) })) : null,
          ]),

          // the one big affordance: play (or replay once the video has ended)
          h("button", {
            class: "fm-vidcenter", "aria-label": ended.value ? tx("viewer.replay") : tx("viewer.play"), title: ended.value ? tx("viewer.replay") : tx("viewer.playSpace"),
            tabIndex: playing.value ? -1 : 0,
            onClick: (e: Event) => { e.stopPropagation(); toggle(); },
          }, [h(Icon, { name: ended.value ? "refresh" : "play" })]),

          h("div", { class: "fm-vidbadge" }, flashText.value),
          portrait.value ? track(true) : null,

          // options menu
          h("div", {
            class: `fm-vidmenu${  menuOpen.value ? " open" : ""}`,
            onClick: (e: Event) => { e.stopPropagation(); },
          }, [
            h("div", { class: "fm-vm-h" }, tx("viewer.speed")),
            h("div", { class: "fm-vm-rates", role: "group", "aria-label": tx("viewer.speed") }, RATES.map(r => h("button", {
              class: `fm-vm-r${  rate.value === r ? " on" : ""}`, "aria-pressed": String(rate.value === r),
              onClick: (e: Event) => { e.stopPropagation(); applyRate(r); },
            }, fmtRate(r)))),
            h("button", {
              class: "fm-vm-i", role: "switch", "aria-checked": String(loop.value),
              onClick: (e: Event) => { e.stopPropagation(); setLoop(!loop.value); },
            }, [h(Icon, { name: "repeat" }), h("span", tx("viewer.loop")), h("span", { class: "fm-vm-sw" })]),
            pip ? h("button", {
              class: "fm-vm-i",
              onClick: (e: Event) => {
                e.stopPropagation(); menuOpen.value = false;
                try {
                  const vv = vEl as unknown as { requestPictureInPicture?: () => Promise<unknown> } | null;
                  const r = vv?.requestPictureInPicture?.();
                  if (r) void r.catch((err: unknown) => { toast("error", tx("viewer.pipFailed", { msg: errMsg(err, 120) })); });
                } catch (err: unknown) { toast("error", tx("viewer.pipFailed", { msg: errMsg(err, 120) })); }
              },
            }, [h(Icon, { name: "pip" }), h("span", tx("viewer.pip"))]) : null,
          ]),

          // control bar (landscape: full width; portrait: right-hand rail)
          h("div", { class: "fm-vidbar" }, [
            portrait.value ? null : track(false),
            h("div", { class: "fm-vidrow" }, [
              h("button", {
                class: "fm-vb main", title: tx("viewer.playPause"), "aria-label": playing.value ? tx("viewer.pause") : tx("viewer.play"),
                onClick: (e: Event) => { e.stopPropagation(); toggle(); },
              }, [h(Icon, { name: playing.value ? "pause" : "play" })]),
              h("button", {
                class: "fm-vidskip", title: tx("viewer.back10"), "aria-label": tx("viewer.back10"),
                onClick: (e: Event) => { e.stopPropagation(); skip(-10); },
              }, "−10s"),
              h("button", {
                class: "fm-vidskip", title: tx("viewer.fwd10"), "aria-label": tx("viewer.fwd10"),
                onClick: (e: Event) => { e.stopPropagation(); skip(10); },
              }, "+10s"),
              h("span", { class: "fm-time" }, [h("span", cur), h("span", { class: "dur" }, ` / ${  dur ?? "0:00"}`)]),
              h("span", { class: "fm-vidsp" }),
              h("button", {
                class: `fm-vidchip${  rate.value !== 1 ? " on" : ""}`, title: tx("viewer.speedKeys"), "aria-label": `${tx("viewer.speed")  } ${  fmtRate(rate.value)}`,
                onClick: (e: Event) => { e.stopPropagation(); cycleRate(); },
              }, fmtRate(rate.value)),
              h("div", { class: "fm-vidvg" }, [
                h("button", {
                  class: "fm-vb", title: tx("viewer.mute"), "aria-label": tx("viewer.mute"), "aria-pressed": String(muted.value || !volume.value),
                  onClick: (e: Event) => { e.stopPropagation(); setMute(!muted.value); },
                }, [h(Icon, { name: muted.value || !volume.value ? "mute" : "vol" })]),
                h("input", {
                  class: "fm-vidvol", type: "range", min: "0", max: "1", step: "0.05", value: String(muted.value ? 0 : volume.value),
                  "aria-label": tx("viewer.volume"),
                  onInput: (e: Event) => { setVol(Number((e.target as HTMLInputElement).value)); },
                }),
              ]),
              h("button", {
                class: "fm-vb", title: tx("viewer.moreOptions"), "aria-label": tx("viewer.moreOptions"), "aria-haspopup": "true", "aria-expanded": String(menuOpen.value),
                onClick: (e: Event) => { e.stopPropagation(); menuOpen.value = !menuOpen.value; },
              }, [h(Icon, { name: "more" })]),
            ]),
          ]),
        ]);
        return h("div", { class: "fm-vid" }, [stage]);
      }
      if (s.loading) {
        return h("div", { class: "fm-vid" }, [
          h("div", { class: "fm-skel", innerHTML: "<i></i><b></b>" }),
          h("div", { class: "fm-hint fm-vidprog" }, tx("viewer.loadingVideo", { n: Math.round((s.progress || 0) * 100) })),
        ]);
      }
      return h("div", { class: "fm-vid" }, [
        h("div", { class: "fm-empty" }, [
          h("div", { class: "ring" }, [h(Icon, { name: "warn" })]),
          h("b", tx("viewer.previewFailed")),
          h("span", s.error || tx("viewer.couldNotLoadVideo")),
        ]),
        h("div", { class: "fm-center" }, [
          h("button", {
            class: "fm-btn sm", title: tx("dlg.retry"),
            onClick: () => { dropVid(props.path); ensureVid(props.path); },
          }, [h(Icon, { name: "refresh" }), h("span", tx("dlg.retry"))]),
        ]),
      ]);
    };
  },
});
