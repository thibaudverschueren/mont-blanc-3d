/** Kleine formatteerhulpjes (nl-BE notatie: 4.806 m, 3u 15m, -7,3°). */

const intFmt = new Intl.NumberFormat('nl-BE', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('nl-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function fmtInt(n) {
  return intFmt.format(Math.round(n));
}

export function fmtElev(m) {
  return `${fmtInt(m)} m`;
}

export function fmtTemp(c, decimals = 0) {
  const v = decimals ? oneDecimal.format(c) : intFmt.format(Math.round(c));
  return `${v === '-0' ? '0' : v}°`;
}

export function fmtDuration(totalMin) {
  const m = Math.max(0, Math.round(totalMin));
  const h = Math.floor(m / 60);
  return `${h}u ${String(m % 60).padStart(2, '0')}m`;
}

export function fmtKm(km) {
  return `${oneDecimal.format(km)} km`;
}

/** Fractie zuurstof t.o.v. zeeniveau (barometrische benadering). */
export function oxygenPct(elevM) {
  return Math.round(Math.exp(-elevM / 8400) * 100);
}
