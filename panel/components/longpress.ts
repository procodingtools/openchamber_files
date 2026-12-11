// v-longpress directive: touch long-press (mouse keeps right-click).
import type { Directive } from "vue";

export const longpress: Directive<HTMLElement, (x: number, y: number) => void> = {
  mounted(el, binding) {
    let t: ReturnType<typeof setTimeout> | null = null, sx = 0, sy = 0, fired = false;
    const lpEl = el as HTMLElement & { __lpCancel?: () => void };
    const cancel = () => { if (t !== null) { clearTimeout(t); t = null; } };
    lpEl.__lpCancel = cancel;
    el.addEventListener("pointerdown", (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      fired = false; sx = e.clientX; sy = e.clientY;
      t = setTimeout(() => { fired = true; try { navigator.vibrate(10); } catch { /* vibrate unsupported */ } binding.value(sx, sy); }, 460);
    });
    el.addEventListener("pointermove", (e: PointerEvent) => { if (Math.abs(e.clientX - sx) > 9 || Math.abs(e.clientY - sy) > 9) cancel(); });
    el.addEventListener("pointerup", cancel); el.addEventListener("pointercancel", cancel); el.addEventListener("pointerleave", cancel);
    el.addEventListener("click", (e) => { if (fired) { e.stopImmediatePropagation(); e.preventDefault(); fired = false; } }, true);
    el.addEventListener("contextmenu", (e) => { if (fired) e.preventDefault(); });
  },
  unmounted(el) {
    (el as HTMLElement & { __lpCancel?: () => void }).__lpCancel?.();
  },
};
