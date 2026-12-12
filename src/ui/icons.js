import { raw } from '../core/dom.js';

/**
 * Eenvoudige lijn-icoontjes (24×24, ronde uiteinden). Grootte volgt de lettergrootte (1em),
 * kleur volgt `currentColor`.
 */

const P = {
  mountain: '<path d="m3 20 6.5-11 3.5 5.5 2.5-3.5L21 20Z"/><path d="m8.2 11.2 1.3 1.3 1.6-1.4"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  home: '<path d="m3 11 9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  bed: '<path d="M3 18V7"/><path d="M3 14h18v4"/><path d="M21 14v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="11" r="1.6"/>',
  alert: '<path d="M10.3 3.9 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16"/>',
  snowflake: '<path d="M12 2v20"/><path d="m4.9 6 14.2 12"/><path d="M19.1 6 4.9 18"/><path d="m9 4 3 2.5L15 4"/><path d="m9 20 3-2.5 3 2.5"/>',
  thermometer: '<path d="M14 14.8V4.5a2 2 0 0 0-4 0v10.3a4 4 0 1 0 4 0Z"/><path d="M12 10v7"/>',
  wind: '<path d="M3 8h10a3 3 0 1 0-3-3"/><path d="M3 12h15a3 3 0 1 1-3 3"/><path d="M3 16h7"/>',
  cloud: '<path d="M7 18h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.2A3.5 3.5 0 0 0 7 18Z"/>',
  cloudSun: '<path d="M8 3v1.5"/><path d="m3.8 5.8 1 1"/><path d="M2.5 10H4"/><path d="M5.6 12.6a4 4 0 0 1 6.9-4.4"/><path d="M9 20h9a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.7 1A3 3 0 0 0 9 20Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2"/><path d="M12 19.5v2"/><path d="m5.3 5.3 1.4 1.4"/><path d="m17.3 17.3 1.4 1.4"/><path d="M2.5 12h2"/><path d="M19.5 12h2"/><path d="m5.3 18.7 1.4-1.4"/><path d="m17.3 6.7 1.4-1.4"/>',
  sunset: '<path d="M12 3v5"/><path d="m8.5 5.5 3.5 2.5 3.5-2.5"/><path d="M4.6 12.6 6 14"/><path d="M19.4 12.6 18 14"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M2.5 18h19"/><path d="M5 21.5h14"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
  fog: '<path d="M7 13h10.5a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 7.2 7.2 3 3 0 0 0 7 13Z"/><path d="M4 17h16"/><path d="M6 20.5h12"/>',
  rain: '<path d="M7 14h10.5a4 4 0 0 0 .4-8A6 6 0 0 0 6.3 7.2 3.5 3.5 0 0 0 7 14Z"/><path d="m9 17-1 3"/><path d="m13 17-1 3"/><path d="m17 17-1 3"/>',
  snow: '<path d="M7 14h10.5a4 4 0 0 0 .4-8A6 6 0 0 0 6.3 7.2 3.5 3.5 0 0 0 7 14Z"/><path d="M8 18h.01"/><path d="M12 19.5h.01"/><path d="M16 18h.01"/><path d="M10 21.5h.01"/><path d="M14 21.5h.01"/>',
  storm: '<path d="M7 14h10.5a4 4 0 0 0 .4-8A6 6 0 0 0 6.3 7.2 3.5 3.5 0 0 0 7 14Z"/><path d="m12.5 14-2.5 4h4l-2.5 4"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10h17"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  play: '<path d="M7 4.8v14.4a1 1 0 0 0 1.5.9l11.3-7.2a1 1 0 0 0 0-1.8L8.5 3.9A1 1 0 0 0 7 4.8Z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.5-4.5"/><path d="M11 8v6"/><path d="M8 11h6"/>',
  arrowUp: '<path d="M12 19V5"/><path d="m5.5 11.5 6.5-6.5 6.5 6.5"/>',
  arrowDown: '<path d="M12 5v14"/><path d="m18.5 12.5-6.5 6.5-6.5-6.5"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m12.5 5.5 6.5 6.5-6.5 6.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  layers: '<path d="m12 3 9 4.5-9 4.5-9-4.5Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
  refresh: '<path d="M3.5 12a8.5 8.5 0 0 1 14.6-5.9L20.5 8.5"/><path d="M20.5 3.5v5h-5"/><path d="M20.5 12a8.5 8.5 0 0 1-14.6 5.9L3.5 15.5"/><path d="M3.5 20.5v-5h5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5Z"/>',
  droplet: '<path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11Z"/>',
  backpack: '<path d="M6 21V10a6 6 0 0 1 12 0v11Z"/><path d="M9 4.5V3h6v1.5"/><path d="M9 14h6v4H9Z"/>',
  phone: '<path d="M21 16.9v2.6a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 1.1 3.7 2 2 0 0 1 3.1 1.5h2.6a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L6.8 9.1a16 16 0 0 0 6 6l1.1-1.1a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v8a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2Z"/><path d="M13 6v2"/><path d="M13 11v2"/><path d="M13 16v2"/>',
  shield: '<path d="M12 21.5s8-3.5 8-9.5V5.5l-8-3-8 3V12c0 6 8 9.5 8 9.5Z"/><path d="m9 12 2 2 4-4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18.5 14a6.5 6.5 0 0 1 3 6"/>',
  locate: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.5"/><path d="M12 1.5v3"/><path d="M12 19.5v3"/><path d="M1.5 12h3"/><path d="M19.5 12h3"/>',
  skipBack: '<path d="M19 19 9 12l10-7Z" fill="currentColor" stroke="none"/><path d="M5.5 5v14"/>',
  skipForward: '<path d="m5 5 10 7-10 7Z" fill="currentColor" stroke="none"/><path d="M18.5 5v14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.5h.01"/>',
  map: '<path d="m3 6.5 6-3 6 3 6-3v14l-6 3-6-3-6 3Z"/><path d="M9 3.5v14"/><path d="M15 6.5v14"/>',
  train: '<rect x="5" y="3" width="14" height="13" rx="3"/><path d="M5 10h14"/><path d="m8 20-1.5 2"/><path d="m16 20 1.5 2"/><path d="M8.5 13h.01"/><path d="M15.5 13h.01"/><path d="M8 16.5 7 20h10l-1-3.5"/>',
  gondola: '<path d="M2 4.5 22 2"/><path d="M12 3.3V8"/><rect x="6" y="8" width="12" height="11" rx="2.5"/><path d="M6 13h12"/>',
  sliders: '<path d="M4 6h10"/><path d="M18 6h2"/><circle cx="16" cy="6" r="2"/><path d="M4 12h4"/><path d="M12 12h8"/><circle cx="10" cy="12" r="2"/><path d="M4 18h12"/><path d="M20 18h0"/><circle cx="18" cy="18" r="2"/>',
  list: '<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  lungs: '<path d="M12 4v7"/><path d="M12 11c-1.5 1-3 1-3 1"/><path d="M12 11c1.5 1 3 1 3 1"/><path d="M8.5 7.5C5 8 3 13 3 17c0 2 1.5 3 3 3s3-1 3-3V9.5"/><path d="M15.5 7.5C19 8 21 13 21 17c0 2-1.5 3-3 3s-3-1-3-3V9.5"/>',
};

/** SVG-icoon als vertrouwde markup voor de `html`-template. */
export function icon(name, extraClass = '') {
  const body = P[name] || P.pin;
  return raw(
    `<svg class="i ${extraClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
  );
}
