/** Minimale DOM-helpers: veilige HTML-templates zonder framework. */

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

class RawHtml {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

/** Markeer vertrouwde markup (bv. onze eigen SVG-icoontjes) zodat `html` die niet escapet. */
export const raw = (value) => new RawHtml(value);

function renderValue(v) {
  if (v instanceof RawHtml) return v.value;
  if (Array.isArray(v)) return v.map(renderValue).join('');
  if (v === false || v === null || v === undefined) return '';
  return escapeHtml(v);
}

/** Tagged template: waarden worden ge-escaped, `raw()` en arrays van `html` worden ingevoegd. */
export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += renderValue(values[i]) + strings[i + 1];
  return raw(out);
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function setHtml(el, markup) {
  el.innerHTML = String(markup);
}

/** true wanneer een toetsaanslag bedoeld is voor een tekst/slider-veld. */
export function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.getAttribute('role') === 'slider';
}

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
