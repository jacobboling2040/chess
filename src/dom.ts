/** getElementById that throws instead of returning null; pass the element type you expect. */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error('Missing #' + id);
  return el as T;
}

/** Like $, but for elements that may not be rendered right now (the online panel's inputs). */
export const $maybe = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

/** True once a ui-sdk custom element has been upgraded to its class. */
export const upgraded = (el: Element): boolean => {
  const C = customElements.get(el.localName);
  return !!C && el instanceof C;
};

/* ui-sdk elements may upgrade after this code runs: before that, write default-* attributes; after, the live property. */
export function uiSet<E extends HTMLElement, K extends keyof E & string>(el: E, k: K, v: E[K] & (string | number | boolean)): void {
  if (upgraded(el)) { if (el[k] !== v) el[k] = v; }
  else if (typeof v === 'boolean') el.toggleAttribute('default-' + k, v);
  else el.setAttribute('default-' + k, String(v));
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v: unknown): string => String(v).replace(/[&<>"']/g, c => ESC[c]!);
