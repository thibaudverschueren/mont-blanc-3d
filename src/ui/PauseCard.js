import { html, setHtml } from '../core/dom.js';
import { fmtDuration, fmtElev, fmtInt, fmtKm } from '../core/format.js';
import { icon } from './icons.js';

/** Kaartje bij een overnachting, de top of de finish, met aftelbalk. */
export function mountPauseCard(el, { store, actions }) {
  let bar = null;

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn?.dataset.action === 'resume') actions.resume();
    if (btn?.dataset.action === 'hold') actions.hold();
  });

  const render = () => {
    const s = store.get();
    const p = s.pause;
    if (!p) {
      setHtml(el, '');
      bar = null;
      return;
    }
    const ev = p.event;
    const lm = ev.landmark;
    const totals = s.route?.totals;
    const finish = ev.type === 'finish';
    const title = finish ? 'Expeditie voltooid!' : ev.type === 'summit' ? `Top! ${lm?.name ?? ''}` : (lm?.name ?? 'Overnachting');
    const times = finish && totals
      ? [
          ['Wandeltijd heen', fmtDuration(totals.ascentWalkMin)],
          ['Wandeltijd terug', fmtDuration(totals.descentWalkMin)],
          ['Hoogtemeters', `+${fmtInt(totals.gainM)} m`],
          ['Afstand', fmtKm(totals.totalKm)],
        ]
      : ev.times || [];

    setHtml(
      el,
      html`<div class="card pause pause--${ev.type}" role="dialog" aria-label="${title}">
        <div class="pause__head">
          <div class="pause__icon">${icon(ev.type === 'sleep' ? 'bed' : ev.type === 'summit' ? 'flag' : 'home')}</div>
          <div>
            <div class="pause__badge">${ev.badge || ''}${lm && !finish ? ` · ${fmtElev(lm.elev)}` : ''}</div>
            <div class="pause__title">${title}</div>
          </div>
        </div>
        ${times.length ? html`<div class="pause__times">${times.map(([k, v]) => html`<div class="pause__time"><span>${k}</span><b>${v}</b></div>`)}</div>` : ''}
        ${ev.note ? html`<p class="pause__note">${ev.note}</p>` : ''}
        <div class="pause__bar"><div data-bar style="width:0%"></div></div>
        <div class="pause__actions">
          <button class="btn btn--soft" data-action="hold">${finish ? 'Sluiten' : 'Hier blijven'}</button>
          <button class="btn btn--primary" data-action="resume">${finish ? html`${icon('refresh')} Opnieuw` : html`${icon('play')} Verder`}</button>
        </div>
      </div>`
    );
    bar = el.querySelector('[data-bar]');
  };

  store.watch((s) => s.pause?.event?.key ?? null, render, { immediate: true });
  store.watch(
    (s) => s.pause?.elapsed,
    () => {
      const p = store.get().pause;
      if (bar && p) bar.style.width = `${Math.min(100, (p.elapsed / p.duration) * 100).toFixed(1)}%`;
    }
  );
}
