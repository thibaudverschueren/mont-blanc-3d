import { html, setHtml } from '../core/dom.js';
import { fmtDuration, fmtElev, fmtTemp, oxygenPct } from '../core/format.js';
import { VACATION_CHAPTERS } from '../data/trip.js';
import { weatherAt } from '../services/weather.js';
import { icon } from './icons.js';

/** "Do 22 jul · Nid d'Aigle → Tête Rousse" → datum + naam. */
function splitStage(name = '') {
  const parts = name.split(' · ');
  return parts.length > 1 ? { date: parts[0], title: parts.slice(1).join(' · ') } : { date: '', title: name };
}

const STEP_KEYS = { ArrowLeft: -0.01, ArrowRight: 0.01, ArrowDown: -0.01, ArrowUp: 0.01, PageDown: -0.05, PageUp: 0.05 };

/**
 * Dock onderaan: waar is de touwgroep (fase, etappe, hoogte, weer, tijd), bediening
 * (vorige/afspelen/volgende, snelheid 1x/2x/3x, tijdlijn-overzicht, camera-volgen) en hoogteprofiel.
 */
export function mountDock(el, { store, actions }) {
  let refs = null;
  let range = { min: 0, max: 1 };
  let lastPlaying = null;
  let lastTerug = null;
  let lastStageKey = null;
  let lastSpeed = null;

  const norm = (elev) => (elev - range.min) / (range.max - range.min);

  const build = () => {
    const s = store.get();
    const route = s.route;
    if (!route) {
      setHtml(el, '');
      refs = null;
      return;
    }
    el.className = 'dock card';
    lastPlaying = null;
    lastTerug = null;
    lastStageKey = null;
    lastSpeed = null;

    const samples = route.profile.samples;
    let min = Infinity;
    let max = -Infinity;
    for (const smp of samples) {
      min = Math.min(min, smp.elev);
      max = Math.max(max, smp.elev);
    }
    const pad = (max - min) * 0.12 || 50;
    range = { min: min - pad * 1.6, max: max + pad };

    const pts = samples.map((smp) => `${(smp.t * 1000).toFixed(1)},${(100 - norm(smp.elev) * 100).toFixed(2)}`);
    const line = `M${pts.join(' L')}`;
    const area = `M0,100 L${pts.join(' L')} L1000,100 Z`;
    const sleepIds = new Set(route.events.filter((ev) => ev.type === 'sleep').map((ev) => `${ev.at}|${ev.phase}`));

    setHtml(
      el,
      html`
        <button class="phase" data-ref="phase" title="Wissel heen/terug"></button>
        <div class="stage"><span class="stage__date" data-ref="date"></span><span class="stage__name" data-ref="stage"></span></div>
        <div class="stats">
          <span class="stat stat--elev" data-ref="elev"></span>
          <span class="stat stat--temp" data-ref="temp"></span>
          <span class="stat stat--o2" data-ref="o2"></span>
          <span class="stat stat--time" data-ref="time"></span>
        </div>
        <div class="controls">
          <button class="btn btn--icon btn--soft" data-action="prev" title="Vorige stop (←)">${icon('skipBack')}<span class="sr-only">Vorige stop</span></button>
          <button class="btn btn--icon play" data-action="play" data-ref="play"></button>
          <button class="btn btn--icon btn--soft" data-action="next" title="Volgende stop (→)">${icon('skipForward')}<span class="sr-only">Volgende stop</span></button>
        </div>
        <div class="scrub" data-ref="scrub" role="slider" tabindex="0" aria-label="Voortgang op de route" aria-valuemin="0" aria-valuemax="100">
          <svg class="scrub__svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <clipPath id="clip-heen"><rect data-ref="clipHeen" x="0" y="-10" width="0" height="120" /></clipPath>
              <clipPath id="clip-terug"><rect data-ref="clipTerug" x="500" y="-10" width="0" height="120" /></clipPath>
            </defs>
            <path class="scrub__area" d="${area}" />
            <path class="scrub__line" d="${line}" />
            <path d="${area}" class="scrub__done-heen" clip-path="url(#clip-heen)" />
            <path d="${line}" class="scrub__done-line" clip-path="url(#clip-heen)" />
            <path d="${area}" class="scrub__done-terug" clip-path="url(#clip-terug)" />
            <path d="${line}" class="scrub__done-line" style="stroke:var(--terug)" clip-path="url(#clip-terug)" />
          </svg>
          <div class="scrub__mid"></div>
          ${route.stops.map((st) => {
            const kind = st.t > 0.499 && st.t < 0.501 ? 'summit' : sleepIds.has(`${st.id}|${st.phase}`) ? 'sleep' : '';
            const elev = route.profile.sampleAt(st.t).elev;
            return html`<button
              class="scrub__stop ${kind ? `scrub__stop--${kind}` : ''}"
              style="left:${(st.t * 100).toFixed(2)}%;bottom:${(norm(elev) * 100).toFixed(1)}%"
              data-stop="${st.t}"
              data-label="${st.landmark.short || st.landmark.name} · ${fmtElev(st.landmark.elev)}"
              aria-label="${st.landmark.name} (${st.phase})"
            ></button>`;
          })}
          <div class="scrub__knob" data-ref="knob"><div class="scrub__dot" data-ref="dot"></div></div>
          <div class="scrub__labels"><span>Start</span><span>Top</span><span>Terug</span></div>
        </div>
        <div class="dock__right">
          <div class="speed-seg" data-ref="speedSeg" role="group" aria-label="Afspeelsnelheid">
            ${[1, 2, 3].map(
              (spd) => html`<button class="speed-seg__btn" data-speed="${spd}" title="${spd}× snelheid">${spd}×</button>`
            )}
          </div>
          <button class="btn btn--soft speed-btn" data-action="speed" data-ref="speed" title="Afspeelsnelheid (1× / 2× / 3×)">1×</button>
          <button class="btn btn--icon btn--soft" data-action="journey" data-ref="journey" title="Route-overzicht &amp; tijden">
            ${icon('list')}<span class="sr-only">Overzicht</span>
          </button>
          <button class="btn btn--soft follow-btn" data-action="follow" data-ref="follow" title="Camera volgt de touwgroep">
            ${icon('locate')}<span class="follow-btn__label">Volgen</span>
          </button>
        </div>
      `
    );
    refs = Object.fromEntries([...el.querySelectorAll('[data-ref]')].map((n) => [n.dataset.ref, n]));
    update();
  };

  // ── dynamische delen (zonder DOM-elementen te slopen waarop geklikt wordt!) ──
  const update = () => {
    if (!refs) return;
    const s = store.get();
    const t = s.progress;
    const smp = s.route.profile.sampleAt(t);
    const terug = t >= 0.5;
    const { date, title } = splitStage(smp.stageName);

    if (terug !== lastTerug) {
      lastTerug = terug;
      refs.phase.className = `phase phase--${terug ? 'terug' : 'heen'}`;
      setHtml(refs.phase, html`${icon(terug ? 'arrowDown' : 'arrowUp')}${terug ? 'Terug' : 'Heen'}`);
    }

    const vacCh = s.vacation?.active ? VACATION_CHAPTERS[s.vacation.chapterIndex] : null;
    refs.date.textContent = vacCh ? `${vacCh.date} · Dag ${vacCh.dayNum}/9` : s.clockText || date;

    const stageTitle = vacCh && (vacCh.kind === 'focus' || vacCh.kind === 'overview') ? vacCh.title : title;
    const stageKey = `${smp.kind}|${stageTitle}`;
    if (stageKey !== lastStageKey) {
      lastStageKey = stageKey;
      const showTransport = !vacCh || vacCh.kind === 'route';
      setHtml(
        refs.stage,
        html`${showTransport && smp.kind === 'rail' ? icon('train', 'inline') : showTransport && smp.kind === 'cablecar' ? icon('gondola', 'inline') : ''} ${stageTitle}`
      );
    }

    refs.elev.textContent = fmtElev(smp.elev);
    const w = s.weather ? weatherAt(s.weather, smp.elev, s.snowScale) : null;
    setHtml(refs.temp, w ? html`${icon('thermometer')}${fmtTemp(w.temp)}<span class="stat__extra">&nbsp;· ${w.wind} km/u</span>` : '');
    setHtml(refs.o2, html`${icon('lungs')}O₂ ${oxygenPct(smp.elev)}%`);
    setHtml(refs.time, html`${icon('clock')}${fmtDuration(smp.walkMin)}<span class="stat__extra">&nbsp;/ ${fmtDuration(s.route.totals.totalWalkMin)}</span>`);

    // Play/Pause-knop alleen bij échte toestandswissel opnieuw opbouwen → klikken op PC werkt altijd!
    if (s.playing !== lastPlaying) {
      lastPlaying = s.playing;
      setHtml(refs.play, s.playing ? html`${icon('pause')}<span class="sr-only">Pauze</span>` : html`${icon('play')}<span class="sr-only">Afspelen</span>`);
      refs.play.title = s.playing ? 'Pauze (spatie)' : 'Afspelen (spatie)';
      refs.play.setAttribute('aria-pressed', String(s.playing));
    }

    if (s.speed !== lastSpeed) {
      lastSpeed = s.speed;
      refs.speed.textContent = `${s.speed}×`;
      refs.speed.classList.toggle('is-on', s.speed > 1);
      refs.speed.setAttribute('aria-pressed', String(s.speed > 1));
      for (const b of refs.speedSeg.querySelectorAll('button[data-speed]')) {
        const active = Number(b.dataset.speed) === s.speed;
        b.classList.toggle('is-on', active);
        b.setAttribute('aria-pressed', String(active));
      }
    }

    refs.journey.classList.toggle('is-on', s.journeyOpen);
    refs.journey.setAttribute('aria-pressed', String(s.journeyOpen));
    refs.follow.classList.toggle('is-on', s.follow);
    refs.follow.setAttribute('aria-pressed', String(s.follow));

    refs.clipHeen.setAttribute('width', String(Math.min(t, 0.5) * 1000));
    refs.clipTerug.setAttribute('width', String(Math.max(0, t - 0.5) * 1000));
    refs.knob.style.left = `${(t * 100).toFixed(3)}%`;
    refs.dot.style.bottom = `${(norm(smp.elev) * 100).toFixed(2)}%`;
    refs.scrub.classList.toggle('is-terug', terug);
    refs.scrub.setAttribute('aria-valuenow', String(Math.round(t * 100)));
    refs.scrub.setAttribute('aria-valuetext', `${terug ? 'Terug' : 'Heen'}, ${fmtElev(smp.elev)}, ${stageTitle}`);
  };

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.stop) {
      actions.seek(Number(btn.dataset.stop));
      return;
    }
    if (btn.dataset.ref === 'phase') actions.togglePhase();
    if (btn.dataset.action === 'play') actions.togglePlay();
    if (btn.dataset.action === 'prev') actions.step(-1);
    if (btn.dataset.action === 'next') actions.step(1);
    if (btn.dataset.speed) {
      actions.setSpeed(Number(btn.dataset.speed));
      return;
    }
    if (btn.dataset.action === 'speed') actions.toggleSpeed();
    if (btn.dataset.action === 'journey') actions.toggleJourney();
    if (btn.dataset.action === 'follow') actions.setFollow(!store.get().follow);
  });

  let dragging = false;
  const seekFromEvent = (e) => {
    const rect = refs.scrub.getBoundingClientRect();
    actions.seek((e.clientX - rect.left) / rect.width);
  };
  el.addEventListener('pointerdown', (e) => {
    if (!refs || !refs.scrub.contains(e.target) || e.target.closest('[data-stop]')) return;
    dragging = true;
    refs.scrub.setPointerCapture(e.pointerId);
    if (store.get().playing) actions.pause();
    seekFromEvent(e);
  });
  el.addEventListener('pointermove', (e) => {
    if (dragging) seekFromEvent(e);
  });
  const stop = () => {
    dragging = false;
  };
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointercancel', stop);
  el.addEventListener('keydown', (e) => {
    if (!refs || e.target !== refs.scrub) return;
    const t = store.get().progress;
    if (e.key in STEP_KEYS) actions.seek(t + STEP_KEYS[e.key]);
    else if (e.key === 'Home') actions.seek(0);
    else if (e.key === 'End') actions.seek(1);
    else return;
    e.preventDefault();
  });

  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--dock-h', `${Math.round(el.offsetHeight)}px`);
  }).observe(el);

  store.watch((s) => s.route, build, { immediate: true });
  store.watch(
    (s) => `${s.progress}|${s.playing}|${s.speed}|${s.journeyOpen}|${s.vacation?.chapterIndex ?? ''}|${s.follow}|${s.clockText}|${s.weather?.id}|${s.snowScale}`,
    update
  );
}
