import { html, setHtml } from '../core/dom.js';
import { fmtElev } from '../core/format.js';
import { activeMilestoneIndex } from '../app/playback.js';
import { ECOLE_TECHNIQUES, VACATION_CHAPTERS } from '../data/trip.js';
import { icon } from './icons.js';

function eventIconName(type) {
  if (type === 'sleep') return 'bed';
  if (type === 'mood') return 'sunset';
  if (type === 'summit') return 'flag';
  if (type === 'finish') return 'home';
  if (type === 'info') return 'train';
  return 'mountain';
}

function buildRouteMilestones(route) {
  if (!route) return [];
  const def = route.def;
  const startLm = route.stops[0]?.landmark;
  const items = [
    {
      key: `${def.id}:start`,
      t: 0,
      type: 'start',
      badge: def.startClock || 'Start',
      title: startLm ? `${startLm.name}` : def.name,
      elev: startLm?.elev ?? null,
      times: def.startClock ? [['Vertrek', def.startClock.split(' · ').pop()]] : [],
      note: def.startNote || def.summary || '',
    },
  ];
  for (const ev of route.events) {
    items.push({
      key: ev.key,
      t: ev.t,
      type: ev.type,
      badge: ev.badge || '',
      title: ev.type === 'finish' && startLm ? `Terug · ${startLm.short || startLm.name}` : ev.landmark?.name || ev.badge || 'Etappe',
      elev: ev.landmark?.elev ?? null,
      times: ev.times || [],
      note: ev.note || '',
    });
  }
  return items;
}

/**
 * Niet-blokkerende zijbalk links (op mobiel compacte bovenstrook) met:
 * - actuele route-mijlpalen, overnachtingsuren (Opstaan / Vertrek) & École de Glace overzicht
 * - of de 9-daagse "Hele vakantie"-tijdlijn (17–25 jul) met automatische markering.
 */
export function mountJourneyRail(el, { store, actions }) {
  let bars = [];
  let mobileExpanded = false;

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const act = btn.dataset.action;
    if (act === 'close-journey') {
      mobileExpanded = false;
      actions.closeJourney();
    } else if (act === 'expand-journey') {
      mobileExpanded = !mobileExpanded;
      render();
    } else if (act === 'speed') {
      actions.toggleSpeed();
    } else if (act === 'resume') {
      actions.resume();
    } else if (act === 'next-chapter') {
      const vac = store.get().vacation;
      if (vac && vac.chapterIndex + 1 < VACATION_CHAPTERS.length) actions.jumpVacationChapter(vac.chapterIndex + 1);
      else actions.exitVacation();
    } else if (act === 'play-vacation') {
      actions.startVacation(0);
    } else if (act === 'open-ecole') {
      actions.selectRoute('montblanc', 'ecole');
      store.set({ journeyOpen: true });
    } else if (btn.dataset.vacIndex !== undefined) {
      mobileExpanded = false;
      actions.jumpVacationChapter(Number(btn.dataset.vacIndex));
    } else if (btn.dataset.seekT !== undefined) {
      mobileExpanded = false;
      actions.seek(Number(btn.dataset.seekT));
    }
  });

  const renderVacation = (s) => {
    const vac = s.vacation;
    const chIdx = vac.chapterIndex;
    const activeCh = VACATION_CHAPTERS[chIdx] || VACATION_CHAPTERS[0];
    const pauseEv = s.pause?.event;
    const isPausing = Boolean(s.pause || vac.duration > 0);
    const tickerTimes = pauseEv?.times?.length ? pauseEv.times : activeCh.times || [];
    const showNote = isPausing || !tickerTimes.length;
    const activeBarPct = s.pause
      ? Math.min(100, (s.pause.elapsed / Math.max(0.1, s.pause.duration)) * 100)
      : vac.duration > 0
      ? Math.min(100, (vac.elapsed / Math.max(0.1, vac.duration)) * 100)
      : 0;

    return html`
      <div class="card journey ${mobileExpanded ? 'is-expanded' : ''} ${isPausing ? 'is-pausing' : ''}" role="region" aria-label="Hele vakantie tijdlijn">
        <header class="journey__head">
          <div class="journey__head-text">
            <span class="journey__kicker">Hele vakantie · Dag ${chIdx + 1}/9</span>
            <h2 class="journey__title">17–25 juli 2027</h2>
          </div>
          <button class="btn btn--soft journey__speed ${s.speed > 1 ? 'is-on' : ''}" data-action="speed" title="Wissel snelheid 1× / 2× / 3×">${s.speed}×</button>
          <button class="btn btn--icon btn--soft journey__expand" data-action="expand-journey" title="Toon alle dagen" aria-expanded="${mobileExpanded}">
            ${icon('chevronDown')}
          </button>
          <button class="btn btn--icon btn--soft journey__close" data-action="close-journey" title="Sluit tijdlijn">${icon('close')}</button>
        </header>

        <div class="journey__ticker">
          <div class="journey__ticker-row">
            <button class="journey__ticker-main" data-action="expand-journey" aria-expanded="${mobileExpanded}">
              <span class="chip ${s.pause ? 'chip--warn' : 'chip--accent'}">${activeCh.date}</span>
              <b class="journey__ticker-title">${pauseEv ? `${activeCh.title} · ${pauseEv.landmark?.short || ''}` : activeCh.title}</b>
              <span class="journey__ticker-chev">${icon('chevronDown')}</span>
            </button>
            <button class="btn btn--icon btn--soft journey__ticker-close" data-action="close-journey" title="Sluit tijdlijn">${icon('close')}</button>
          </div>
          ${tickerTimes.length || s.pause
            ? html`<div class="journey__ticker-sub">
                <div class="journey__times">
                  ${tickerTimes.map(([k, v]) => html`<span class="j-time"><span>${k}</span><b>${v}</b></span>`)}
                </div>
                ${s.pause ? html`<button class="journey__ticker-go" data-action="resume">${icon('play')} Verder</button>` : ''}
              </div>`
            : ''}
          ${showNote ? html`<p class="journey__note">${pauseEv?.note || activeCh.note}</p>` : ''}
          ${isPausing ? html`<div class="journey__bar"><div data-bar style="width:${activeBarPct.toFixed(1)}%"></div></div>` : ''}
        </div>

        <div class="journey__list">
          ${VACATION_CHAPTERS.map((ch, i) => {
            const isCur = i === chIdx;
            const isDone = i < chIdx;
            return html`<button
              class="j-item ${isCur ? 'is-active' : ''} ${isDone ? 'is-done' : ''}"
              data-vac-index="${i}"
              aria-current="${isCur ? 'step' : 'false'}"
            >
              <span class="j-dot">${isDone ? icon('check') : html`<span>${ch.dayNum}</span>`}</span>
              <span class="j-body">
                <span class="j-meta">
                  <span class="j-badge">${ch.date}</span>
                  ${ch.times?.map(([k, v]) => html`<span class="j-chip">${k}: <b>${v}</b></span>`) || ''}
                </span>
                <span class="j-title">${ch.title}</span>
                ${isCur
                  ? html`
                      <span class="j-detail">
                        <p class="j-note">${pauseEv?.note || ch.note}</p>
                        ${pauseEv?.times?.length
                          ? html`<span class="j-times-box">${pauseEv.times.map(([k, v]) => html`<span class="j-time"><span>${k}</span><b>${v}</b></span>`)}</span>`
                          : ''}
                        ${ch.techniques
                          ? html`<span class="j-techs">
                              ${ch.techniques.map(([tm, nm]) => html`<span class="j-tech-row"><b>${tm}</b><span>${nm}</span></span>`)}
                            </span>`
                          : ''}
                        <span class="j-sleep">${icon('bed', 'inline')} ${ch.sleep}</span>
                        ${s.pause || vac.duration > 0
                          ? html`<span class="journey__bar"><div data-bar style="width:${activeBarPct.toFixed(1)}%"></div></span>`
                          : ''}
                      </span>
                    `
                  : ''}
              </span>
            </button>`;
          })}
        </div>

        ${s.pause
          ? html`<footer class="journey__foot">
              <button class="btn btn--primary" data-action="resume">${icon('play')} Verder gaan</button>
            </footer>`
          : chIdx + 1 < VACATION_CHAPTERS.length
          ? html`<footer class="journey__foot">
              <button class="btn btn--soft" data-action="next-chapter">${icon('skipForward')} Volgende dag</button>
            </footer>`
          : ''}
      </div>
    `;
  };

  const renderSingleRoute = (s) => {
    const route = s.route;
    const def = route.def;
    const items = buildRouteMilestones(route);
    const activeIdx = activeMilestoneIndex(items, s.progress, s.pause?.event?.key);
    const activeItem = items[activeIdx] || items[0];
    const isPause = Boolean(s.pause);
    const tickerTimes = activeItem?.times || [];
    const showNote = isPause || !tickerTimes.length;
    const barPct = isPause ? Math.min(100, (s.pause.elapsed / Math.max(0.1, s.pause.duration)) * 100) : 0;

    return html`
      <div class="card journey ${mobileExpanded ? 'is-expanded' : ''} ${isPause ? 'is-pausing' : ''}" role="region" aria-label="Etappe-overzicht">
        <header class="journey__head">
          <div class="journey__head-text">
            <span class="journey__kicker">${def.name} · ${def.grade}</span>
            <h2 class="journey__title">Route &amp; Tijden</h2>
          </div>
          <button class="btn btn--soft journey__speed ${s.speed > 1 ? 'is-on' : ''}" data-action="speed" title="Wissel snelheid 1× / 2× / 3×">${s.speed}×</button>
          <button class="btn btn--icon btn--soft journey__expand" data-action="expand-journey" title="Toon alle etappes" aria-expanded="${mobileExpanded}">
            ${icon('chevronDown')}
          </button>
          <button class="btn btn--icon btn--soft journey__close" data-action="close-journey" title="Sluit overzicht">${icon('close')}</button>
        </header>

        <div class="journey__ticker">
          <div class="journey__ticker-row">
            <button class="journey__ticker-main" data-action="expand-journey" aria-expanded="${mobileExpanded}">
              <span class="chip ${isPause ? 'chip--warn' : 'chip--accent'}">${activeItem?.badge || (s.progress >= 0.5 ? 'Terug' : 'Heen')}</span>
              <b class="journey__ticker-title">${activeItem?.title || def.name}${activeItem?.elev ? ` · ${fmtElev(activeItem.elev)}` : ''}</b>
              <span class="journey__ticker-chev">${icon('chevronDown')}</span>
            </button>
            <button class="btn btn--icon btn--soft journey__ticker-close" data-action="close-journey" title="Sluit overzicht">${icon('close')}</button>
          </div>
          ${tickerTimes.length || isPause
            ? html`<div class="journey__ticker-sub">
                <div class="journey__times">
                  ${tickerTimes.map(([k, v]) => html`<span class="j-time"><span>${k}</span><b>${v}</b></span>`)}
                </div>
                ${isPause ? html`<button class="journey__ticker-go" data-action="resume">${icon('play')} Verder</button>` : ''}
              </div>`
            : ''}
          ${showNote && activeItem?.note ? html`<p class="journey__note">${activeItem.note}</p>` : ''}
          ${isPause ? html`<div class="journey__bar"><div data-bar style="width:${barPct.toFixed(1)}%"></div></div>` : ''}
        </div>

        <div class="journey__list">
          ${def.id === 'gouter'
            ? html`<div class="j-prep">
                <button class="j-prep__btn" data-action="open-ecole">
                  <span class="j-prep__top">${icon('snowflake')} <b>Zo 18 jul · École de Glace</b><span>Bekijken →</span></span>
                  <span class="j-prep__sub">08:00–16:30 op Mer de Glace: ${ECOLE_TECHNIQUES.slice(1, 4).map((x) => x[1]).join(' · ')}</span>
                </button>
              </div>`
            : ''}
          ${items.map((m, i) => {
            const isCur = i === activeIdx;
            const isDone = i < activeIdx;
            return html`<button
              class="j-item ${isCur ? 'is-active' : ''} ${isDone ? 'is-done' : ''}"
              data-seek-t="${m.t}"
              aria-current="${isCur ? 'step' : 'false'}"
            >
              <span class="j-dot">${isDone ? icon('check') : icon(eventIconName(m.type))}</span>
              <span class="j-body">
                <span class="j-meta">
                  ${m.badge ? html`<span class="j-badge">${m.badge}</span>` : ''}
                  ${m.elev ? html`<span class="j-elev">${fmtElev(m.elev)}</span>` : ''}
                </span>
                <span class="j-title">${m.title}</span>
                ${m.times?.length
                  ? html`<span class="j-times-box">${m.times.map(([k, v]) => html`<span class="j-time"><span>${k}</span><b>${v}</b></span>`)}</span>`
                  : ''}
                ${isCur && m.note ? html`<p class="j-note">${m.note}</p>` : ''}
                ${isCur && isPause && s.pause.event.key === m.key
                  ? html`<span class="journey__bar"><div data-bar style="width:${barPct.toFixed(1)}%"></div></span>`
                  : ''}
              </span>
            </button>`;
          })}
        </div>

        <footer class="journey__foot">
          ${isPause
            ? html`<button class="btn btn--primary" data-action="resume">${icon('play')} Verder gaan</button>`
            : html`<button class="btn btn--soft" data-action="play-vacation">${icon('calendar')} Hele vakantie (17–25 jul)</button>`}
        </footer>
      </div>
    `;
  };

  const render = () => {
    const s = store.get();
    if (!s.journeyOpen || !s.route || s.panel === 'routes') {
      setHtml(el, '');
      bars = [];
      return;
    }

    const prevScroll = el.querySelector('.journey__list')?.scrollTop ?? 0;
    setHtml(el, s.vacation?.active ? renderVacation(s) : renderSingleRoute(s));
    bars = [...el.querySelectorAll('[data-bar]')];

    const list = el.querySelector('.journey__list');
    const activeRow = list?.querySelector('.j-item.is-active');
    if (list) {
      list.scrollTop = prevScroll;
      if (activeRow && list.clientHeight > 0) {
        const top = activeRow.offsetTop;
        const bottom = top + activeRow.offsetHeight;
        if (top < list.scrollTop) list.scrollTop = Math.max(0, top - 8);
        else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 8;
      }
    }
  };

  const structuralKey = (s) => {
    const route = s.route;
    if (!s.journeyOpen || !route) return 'closed';
    if (s.vacation?.active) {
      return `vac|${s.vacation.chapterIndex}|${s.pause?.event?.key ?? ''}|${s.speed}|${s.panel}|${mobileExpanded}`;
    }
    const items = buildRouteMilestones(route);
    const activeIdx = activeMilestoneIndex(items, s.progress, s.pause?.event?.key);
    return `route|${route.def.id}|${activeIdx}|${s.pause?.event?.key ?? ''}|${s.speed}|${s.panel}|${mobileExpanded}`;
  };

  store.watch(structuralKey, render, { immediate: true });

  // Alleen voortgangsbalk tijdens het aftellen bijwerken (zonder DOM opnieuw te bouwen).
  store.watch(
    (s) => `${s.pause?.elapsed ?? ''}|${s.vacation?.elapsed ?? ''}`,
    () => {
      if (!bars.length) return;
      const s = store.get();
      let pct = null;
      if (s.pause) pct = Math.min(100, (s.pause.elapsed / Math.max(0.1, s.pause.duration)) * 100);
      else if (s.vacation?.active && s.vacation.duration > 0) pct = Math.min(100, (s.vacation.elapsed / Math.max(0.1, s.vacation.duration)) * 100);
      if (pct === null) return;
      const w = `${pct.toFixed(1)}%`;
      for (const b of bars) b.style.width = w;
    }
  );
}
