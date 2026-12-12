import { html, setHtml } from '../core/dom.js';
import { fmtDuration, fmtElev, fmtInt, fmtTemp } from '../core/format.js';
import { ROUTE_MENU, SCENES } from '../data/scenes.js';
import { TRIP_DAYS } from '../data/trip.js';
import { WEATHER_MODES, compass, weatherIcon, weatherLabel } from '../services/weather.js';
import { icon } from './icons.js';

/** Geplande wandeltijd (zonder trein/kabelbaan) van een profiel, rechtstreeks uit de data. */
export function walkTotals(scene, profile) {
  let up = 0;
  let down = 0;
  for (const id of profile.routeIds) {
    const r = scene.routes.find((x) => x.id === id);
    if (!r || r.kind === 'rail' || r.kind === 'cablecar') continue;
    up += r.ascentMin ?? 120;
    down += r.descentMin ?? 90;
  }
  return { up, down, total: up + down };
}

function panelFrame(side, title, body, extraClass = '') {
  return html`<div class="scrim" data-close></div>
    <section class="card panel panel--${side} ${extraClass}" role="dialog" aria-label="${title}">
      <header class="panel__head">
        <h2 class="panel__title">${title}</h2>
        <button class="btn btn--icon panel__close" data-close title="Sluiten">${icon('close')}<span class="sr-only">Sluiten</span></button>
      </header>
      <div class="panel__body">${body}</div>
    </section>`;
}

// ── Routes ────────────────────────────────────────────────────────────────

function vacationPromo(s) {
  const on = Boolean(s.vacation?.active);
  return html`<button class="vac-banner ${on ? 'is-on' : ''}" data-action="play-vacation">
    <span class="vac-banner__icon">${icon('play')}</span>
    <span class="vac-banner__text">
      <b>Speel hele vakantie (17–25 jul)</b>
      <small>9 dagen · École de Glace · Gran Paradiso · Mont Blanc</small>
    </span>
  </button>`;
}

function routesBody(s) {
  return html`${vacationPromo(s)}${ROUTE_MENU.map(
    (group) => html`<h3 class="panel__group">${group.title}</h3>
      ${group.items.map(({ sceneId, profileId }) => {
        const scene = SCENES[sceneId];
        const p = scene.profiles[profileId];
        const t = walkTotals(scene, p);
        const on = s.sceneId === sceneId && s.profileId === profileId && !s.vacation?.active;
        return html`<button class="route-card ${on ? 'is-on' : ''}" data-scene="${sceneId}" data-profile="${profileId}" aria-current="${on}">
          <div class="route-card__top">
            <span class="route-card__name">${p.name}</span>
            ${p.isPlan ? html`<span class="chip chip--accent">${icon('flag')} Ons plan</span>` : ''}
          </div>
          <div class="route-card__sub">${p.subtitle} · ${scene.name} ${fmtElev(scene.peakElev)}</div>
          <div class="route-card__meta">
            <span class="chip">${p.grade}</span>
            <span class="chip">${icon('calendar')} ${p.days}</span>
            <span class="chip chip--accent">${icon('arrowUp')} ${fmtDuration(t.up)}</span>
            <span class="chip chip--blue">${icon('arrowDown')} ${fmtDuration(t.down)}</span>
            <span class="chip">${icon('home')} ${p.access}</span>
          </div>
        </button>`;
      })}`
  )}`;
}

// ── Weer ──────────────────────────────────────────────────────────────────

function windCallout(w) {
  const top = w.points[w.points.length - 1];
  if (!top) return '';
  if (w.summitWind >= 40 || top.gusts >= 65) {
    return html`<div class="callout callout--danger">${icon('wind')}<div><b>Stormwind op de top: ${w.summitWind} km/u</b> uit het ${compass(w.summitWindDir)}, stoten tot ${top.gusts} km/u. Gevoelstemperatuur ${fmtTemp(top.apparent)}. Geen topdag.</div></div>`;
  }
  if (w.summitWind >= 25) {
    return html`<div class="callout callout--warn">${icon('wind')}<div><b>Stevige wind op de top: ${w.summitWind} km/u</b> uit het ${compass(w.summitWindDir)}. Reken op een gevoelstemperatuur van ${fmtTemp(top.apparent)}.</div></div>`;
  }
  return '';
}

function weatherBody(s) {
  const w = s.weather;
  const seg = html`<div class="seg" role="group" aria-label="Weerscenario">
    ${WEATHER_MODES.map((m) => html`<button class="seg__btn ${s.weatherMode === m.id ? 'is-on' : ''}" data-mode="${m.id}" aria-pressed="${s.weatherMode === m.id}">${m.label}</button>`)}
  </div>`;
  if (!w) return html`${seg}<p class="muted" style="margin-top:14px">Weer laden…</p>`;

  const rows = [...w.points].sort((a, b) => b.elev - a.elev);
  const scene = SCENES[s.sceneId];
  const nameFor = (pt, i) => pt.name || scene.stations.find((st) => Math.abs(st.elev - pt.elev) < 60)?.name || `Punt ${i + 1}`;
  return html`${seg}
    <div class="wx-hero">
      <div class="wx-hero__icon">${icon(weatherIcon(w.weatherCode))}</div>
      <div>
        <div class="wx-hero__label">${weatherLabel(w.weatherCode)}</div>
        <div class="wx-hero__source">${s.weatherLoading ? 'Live data laden…' : w.source}</div>
      </div>
    </div>
    <div class="wx-facts">
      <div class="fact"><span class="fact__k">Vriesgrens</span><span class="fact__v">${fmtInt(w.freezingLevel)} m</span></div>
      <div class="fact"><span class="fact__k">Bewolking</span><span class="fact__v">${w.cloudCover}%</span></div>
      <div class="fact"><span class="fact__k">Zicht</span><span class="fact__v">${w.visibilityM >= 10000 ? '10+' : (w.visibilityM / 1000).toFixed(1).replace('.', ',')} km</span></div>
      <div class="fact"><span class="fact__k">Sneeuwval</span><span class="fact__v">${String(w.snowfall).replace('.', ',')} cm/u</span></div>
    </div>
    ${windCallout(w)}
    ${w.visibilityM < 1200 ? html`<div class="callout callout--info">${icon('fog')}<div><b>Zicht onder 1,2 km.</b> Navigeren op GPS-track en touwgroepen dicht bij elkaar houden.</div></div>` : ''}
    <table class="stations">
      <thead><tr><th>Station</th><th>Temp</th><th>Wind</th><th>Sneeuw</th></tr></thead>
      <tbody>
        ${rows.map(
          (pt, i) => html`<tr>
            <td>${nameFor(pt, i)}<small>${fmtElev(pt.elev)}</small></td>
            <td>${fmtTemp(pt.temp, 1)}<small>voelt ${fmtTemp(pt.apparent)}</small></td>
            <td><span class="wind-dir" style="transform:rotate(${pt.dir + 180}deg)">${icon('arrowUp')}</span>${pt.wind}<small>stoten ${pt.gusts}</small></td>
            <td data-snow="${pt.snowCm}">${Math.round(pt.snowCm * s.snowScale)} cm</td>
          </tr>`
        )}
      </tbody>
    </table>
    <div class="slider-row">
      <div class="slider-row__head"><span>Sneeuwdek op de berg</span><b data-snow-label>${Math.round(s.snowScale * 100)}%</b></div>
      <input class="range" type="range" min="0" max="200" step="5" value="${Math.round(s.snowScale * 100)}" data-snow-slider aria-label="Sneeuwdek in procent" />
    </div>`;
}

// ── Planning ──────────────────────────────────────────────────────────────

function planBody(s) {
  return html`${vacationPromo(s)}${TRIP_DAYS.map((d) => {
    const [dow, num] = d.date.split(' ');
    const on = s.dayId === d.id;
    return html`<button class="day ${on ? 'is-on' : ''}" data-day="${d.id}" aria-expanded="${on}">
      <span class="day__date"><span class="day__dow">${dow}</span><span class="day__num">${num}</span></span>
      <span>
        <span class="day__title">${d.title}</span><br />
        <span class="day__stats">${d.stats}</span>
      </span>
      ${on
        ? html`<span class="day__more">
            <p>${d.summary}</p>
            ${d.schedule
              ? html`<div class="day__sched">
                  ${d.schedule.map(([time, name, desc]) => html`<div class="day__sched-row"><b>${time}</b><span><strong>${name}:</strong> ${desc}</span></div>`)}
                </div>`
              : ''}
            <p>${icon('bed', 'inline')} ${d.sleep}</p>
            ${d.tips ? html`<p class="day__tip">${icon('info')} <span>${d.tips}</span></p>` : ''}
          </span>`
        : ''}
    </button>`;
  })}`;
}

// ── Montage ───────────────────────────────────────────────────────────────

export function mountPanels(host, { store, actions }) {
  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) {
      actions.closePanel();
      return;
    }
    if (e.target.closest('[data-action="play-vacation"]')) {
      actions.startVacation(0);
      return;
    }
    const card = e.target.closest('[data-scene]');
    if (card) actions.selectRoute(card.dataset.scene, card.dataset.profile);
    const mode = e.target.closest('[data-mode]');
    if (mode) actions.setWeatherMode(mode.dataset.mode);
    const day = e.target.closest('[data-day]');
    if (day) actions.selectDay(day.dataset.day);
  });
  host.addEventListener('input', (e) => {
    if (e.target.matches('[data-snow-slider]')) actions.setSnowScale(Number(e.target.value) / 100);
  });

  const render = () => {
    const s = store.get();
    if (!s.panel) {
      setHtml(host, '');
      return;
    }
    const scrollTop = host.querySelector('.panel__body')?.scrollTop ?? 0;
    if (s.panel === 'routes') setHtml(host, panelFrame('left', 'Kies je route', routesBody(s)));
    if (s.panel === 'weather') setHtml(host, panelFrame('right', `Bergweer · ${SCENES[s.sceneId].name}`, weatherBody(s)));
    if (s.panel === 'plan') setHtml(host, panelFrame('right', 'Planning 17–25 juli', planBody(s)));
    const body = host.querySelector('.panel__body');
    if (body) body.scrollTop = scrollTop;
  };

  store.watch((s) => s.panel, render, { immediate: true });
  store.watch(
    (s) => `${s.sceneId}|${s.profileId}|${s.dayId}|${s.weatherMode}|${s.weatherLoading}|${s.weather?.id}`,
    () => store.get().panel && render()
  );
  // Sneeuwschuif: alleen de getallen bijwerken, zodat het slepen niet onderbroken wordt.
  store.watch(
    (s) => s.snowScale,
    (scale) => {
      const label = host.querySelector('[data-snow-label]');
      if (label) label.textContent = `${Math.round(scale * 100)}%`;
      for (const td of host.querySelectorAll('[data-snow]')) td.textContent = `${Math.round(Number(td.dataset.snow) * scale)} cm`;
      const slider = host.querySelector('[data-snow-slider]');
      if (slider && document.activeElement !== slider) slider.value = String(Math.round(scale * 100));
    }
  );
}
