// Per-component CSS injection: each component owns its styles, injected once.
const injected = new Set<string>();
export function injectCss(id: string, css: string) {
  if (injected.has(id)) return;
  injected.add(id);
  const s = document.createElement("style");
  s.dataset.fmComp = id;
  s.textContent = css;
  document.head.appendChild(s);
}
