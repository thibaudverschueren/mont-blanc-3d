import { html, setHtml } from '../core/dom.js';
import { fmtElev, fmtTemp } from '../core/format.js';
import { SCENES } from '../data/scenes.js';
import { weatherIcon, weatherLabel } from '../services/weather.js';
import { icon } from './icons.js';

const MOODS = [
  { id: 'day', icon: 'sun', label: 'Dag' },
  { id: 'alpenglow', icon: 'sunset', label: 'Alpengloed' },
  { id: 'night', icon: 'moon', label: 'Nacht' },
];

const WX_TONE = { sun: '#e69a00', cloudSun: '#e69a00', cloud: '#8a93ab', fog: '#8a93ab', snow: '#1e9bd7', rain: '#1e9bd7', storm: '#e5484d' };

/** Bovenbalk: routekeuze, weer-samenvatting, planning en sfeer. */
export function mountTopBar(el, { store, actions }) {
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.mood) actions.setMood(btn.dataset.mood);
    else if (btn.dataset.panel) actions.togglePanel(btn.dataset.panel);
  });

  const render = () => {
    const s = store.get();
    const scene = SCENES[s.sceneId];
    const def = scene.profiles[s.profileId];
    const w = s.weather;
    const top = w?.points?.[w.points.length - 1];
    const wxIcon = w ? weatherIcon(w.weatherCode) : 'cloud';
    const metaTop =
      s.weatherMode === 'live' && w
        ? w.offsetHours > 0
          ? `${w.slotLabel} (+${w.offsetHours}u)`
          : `Live · Top ${top ? fmtElev(top.elev) : ''}`
        : s.weatherMode === 'thunder'
          ? 'Onweer · illustratie'
          : s.weatherMode === 'storm'
            ? 'Sneeuwstorm · illustratie'
            : s.weatherMode === 'whiteout'
              ? 'Whiteout · illustratie'
              : `Top ${top ? fmtElev(top.elev) : ''}`;

    setHtml(
      el,
      html`
        <button class="route-btn" data-panel="routes" aria-expanded="${s.panel === 'routes'}" aria-haspopup="dialog">
          <span class="route-btn__badge">${icon('mountain')}</span>
          <span class="route-btn__text">
            <span class="route-btn__kicker">${scene.name} · ${fmtElev(scene.peakElev)}</span>
            <span class="route-btn__title">${def?.name || 'Kies een route'}</span>
          </span>
          <span class="route-btn__caret">${icon('chevronDown')}</span>
        </button>
        <div class="topbar__spacer"></div>
        <button
          class="btn wx-btn ${s.weatherZones ? 'is-zones' : ''}"
          data-panel="weather"
          aria-expanded="${s.panel === 'weather'}"
          aria-haspopup="dialog"
          title="${w ? `${weatherLabel(w.weatherCode)} · Weer nu & +48u` : 'Bergweer'}"
        >
          <span class="wx-btn__icon" style="color:${WX_TONE[wxIcon]}">${icon(wxIcon)}</span>
          <span class="wx-btn__temp">${top ? fmtTemp(top.temp) : '–'}</span>
          <span class="wx-btn__meta">
            <span>${metaTop}</span>
            <span>${s.weatherLoading ? 'laden…' : w ? `Wind ${w.summitWind} km/u` : ''}</span>
          </span>
        </button>
        <button class="btn plan-btn" data-panel="plan" aria-expanded="${s.panel === 'plan'}" aria-haspopup="dialog" title="Dagplanning">
          ${icon('calendar')}<span class="plan-btn__label">Planning</span>
        </button>
        <div class="seg mood-seg" role="group" aria-label="Sfeer">
          ${MOODS.map(
            (m) => html`<button class="seg__btn ${s.mood === m.id ? 'is-on' : ''}" data-mood="${m.id}" title="${m.label}" aria-pressed="${s.mood === m.id}">
              ${icon(m.icon)}<span class="sr-only">${m.label}</span>
            </button>`
          )}
        </div>
      `
    );
  };

  store.watch(
    (s) => `${s.sceneId}|${s.profileId}|${s.panel}|${s.mood}|${s.weatherMode}|${s.weatherZones}|${s.weatherLoading}|${s.weather?.id}`,
    render,
    { immediate: true }
  );
}

/** Zwevende knoppen: sfeer (alleen smalle schermen), hoogtelijnen en overzicht. */
export function mountFabs(el, { store, actions }) {
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn?.dataset.action === 'cycle-mood') actions.cycleMood();
    if (btn?.dataset.action === 'contours') actions.toggleContours();
    if (btn?.dataset.action === 'reset') actions.resetView();
  });
  const render = () => {
    const s = store.get();
    const mood = MOODS.find((m) => m.id === s.mood) || MOODS[0];
    setHtml(
      el,
      html`
        <button class="btn btn--icon fab fab--mood" data-action="cycle-mood" data-mood="${mood.id}" title="Sfeer: ${mood.label}">
          ${icon(mood.icon)}<span class="sr-only">Sfeer: ${mood.label}</span>
        </button>
        <button class="btn btn--icon fab ${s.contours ? 'is-on' : ''}" data-action="contours" aria-pressed="${s.contours}" title="Hoogtelijnen">
          ${icon('layers')}<span class="sr-only">Hoogtelijnen</span>
        </button>
        <button class="btn btn--icon fab" data-action="reset" title="Overzicht">${icon('map')}<span class="sr-only">Overzicht</span></button>
      `
    );
  };
  store.watch((s) => `${s.contours}|${s.mood}`, render, { immediate: true });
}
