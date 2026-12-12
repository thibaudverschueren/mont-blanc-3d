import { html, setHtml } from '../core/dom.js';
import { fmtElev, fmtTemp, oxygenPct } from '../core/format.js';
import { SCENES } from '../data/scenes.js';
import { compass, weatherAt } from '../services/weather.js';
import { icon } from './icons.js';

const TYPE_LABEL = {
  summit: ['Top', 'chip--accent'],
  hut: ['Hut', 'chip--warn'],
  hazard: ['Gevarenzone', 'chip--danger'],
  shelter: ['Schuilhut', 'chip--warn'],
  transport: ['Vervoer', 'chip--blue'],
  training: ['Training', 'chip--blue'],
  valley: ['Dal', 'chip--good'],
  peak: ['Top', ''],
};

/** "3u 15m (vanaf Tête Rousse)" → { value: '3u 15m', note: 'vanaf Tête Rousse' } */
function splitTime(text = '') {
  const m = /^(\d+u(?:\s*\d+m)?|\d+m)\b\s*(.*)$/.exec(text.trim());
  if (!m) return { value: text || '–', note: '' };
  return { value: m[1], note: m[2].replace(/^\((.*)\)$/, '$1') };
}

const joinNotes = (...parts) => parts.filter(Boolean).join(' · ');

/** Fiche van een hut/top/gevarenzone: kerncijfers, weer ter plaatse, uitrusting en logistiek. */
export function mountLandmarkSheet(el, { store, actions }) {
  let tab = 'overview';

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const id = store.get().landmarkId;
    if (btn.dataset.tab) {
      tab = btn.dataset.tab;
      render();
    } else if (btn.dataset.action === 'close') actions.closeLandmark();
    else if (btn.dataset.action === 'zoom') actions.zoomLandmark(id);
    else if (btn.dataset.action === 'jump') actions.jumpToLandmark(id);
  });

  const render = () => {
    const s = store.get();
    const lm = s.landmarkId && SCENES[s.sceneId].landmarks.find((l) => l.id === s.landmarkId);
    if (!lm) {
      el.className = 'sheet';
      setHtml(el, '');
      return;
    }
    const info = lm.info || {};
    const w = s.weather ? weatherAt(s.weather, lm.elev, s.snowScale) : null;
    const [typeLabel, typeClass] = TYPE_LABEL[lm.type] || ['Punt', ''];
    const onRoute = s.route?.stops.some((st) => st.id === lm.id);
    const up = splitTime(info.up);
    const down = splitTime(info.down);

    el.className = 'sheet card';
    setHtml(
      el,
      html`
        <header class="lm-head">
          <div class="lm-head__chips">
            <span class="chip ${typeClass}">${typeLabel}</span>
            ${lm.badge ? html`<span class="chip">${lm.badge}</span>` : ''}
          </div>
          <h2 class="lm-head__title">${lm.name}</h2>
          <p class="lm-head__sub">${fmtElev(lm.elev)}${info.grade ? ` · ${info.grade}` : ''}</p>
          <button class="btn btn--icon btn--soft lm-head__close" data-action="close" title="Sluiten">${icon('close')}<span class="sr-only">Sluiten</span></button>
        </header>
        <div class="lm-body">
          <div class="tiles">
            <div class="tile">
              <span class="tile__k">${icon('arrowUp')} Heen</span>
              <div class="tile__v">${up.value}</div>
              <div class="tile__s">${joinNotes(up.note, info.vert || info.from)}</div>
            </div>
            <div class="tile">
              <span class="tile__k">${icon('arrowDown')} Terug</span>
              <div class="tile__v">${down.value}</div>
              <div class="tile__s">${joinNotes(down.note, info.distance)}</div>
            </div>
            <div class="tile">
              <span class="tile__k">${icon('thermometer')} Weer hier</span>
              <div class="tile__v">${w ? fmtTemp(w.temp, 1) : '–'}</div>
              <div class="tile__s">${w ? `Wind ${w.wind} km/u ${compass(w.dir)} · voelt ${fmtTemp(w.apparent)}` : ''}</div>
            </div>
            <div class="tile">
              <span class="tile__k">${icon('snowflake')} Sneeuw · O₂</span>
              <div class="tile__v">${w ? `${w.snowCm} cm` : '–'}</div>
              <div class="tile__s">Zuurstof ${oxygenPct(lm.elev)}% van zeeniveau</div>
            </div>
          </div>

          <div class="seg lm-tabs" role="tablist">
            <button class="seg__btn ${tab === 'overview' ? 'is-on' : ''}" data-tab="overview" role="tab" aria-selected="${tab === 'overview'}">Overzicht</button>
            <button class="seg__btn ${tab === 'logistics' ? 'is-on' : ''}" data-tab="logistics" role="tab" aria-selected="${tab === 'logistics'}">Hut &amp; timing</button>
          </div>

          ${tab === 'overview'
            ? html`
                <p class="lm-text">${lm.desc}</p>
                ${lm.techniques?.length
                  ? html`<h3 class="lm-label">Aangeleerde technieken &amp; uren</h3>
                      <div class="tech-list">
                        ${lm.techniques.map(([time, name, desc]) => html`<div class="tech-item"><b>${time}</b><div><strong>${name}</strong><span>${desc}</span></div></div>`)}
                      </div>`
                  : ''}
                ${info.terrain ? html`<h3 class="lm-label">Terrein</h3><p class="lm-text">${info.terrain}</p>` : ''}
                ${info.gear?.length ? html`<h3 class="lm-label">Uitrusting</h3><div class="gear">${info.gear.map((g) => html`<span class="chip">${g}</span>`)}</div>` : ''}
                ${lm.safety ? html`<h3 class="lm-label">Veiligheid</h3><div class="callout callout--warn">${icon('shield')}<div>${lm.safety}</div></div>` : ''}
              `
            : html`<div class="info-list">
                ${[
                  ['droplet', 'Water & voorzieningen', info.provisions || 'Zelfvoorzienend: neem voldoende water mee.'],
                  ['clock', 'Timing', info.timing || 'Vroeg vertrekken zolang de sneeuw bevroren is.'],
                  ['ticket', 'Boeking & logistiek', lm.booking || '–'],
                  ['phone', 'Noodgeval & bereik', info.emergency || 'Europees noodnummer 112 (PGHM in Chamonix).'],
                ].map(
                  ([ic, title, text]) => html`<div class="info-item"><span class="info-item__icon">${icon(ic)}</span><div><b>${title}</b>${text}</div></div>`
                )}
              </div>`}
        </div>
        <footer class="lm-actions">
          <button class="btn btn--soft" data-action="zoom">${icon('zoomIn')} Inzoomen</button>
          ${onRoute ? html`<button class="btn btn--primary" data-action="jump">${icon('route')} Touwgroep hierheen</button>` : ''}
        </footer>
      `
    );
  };

  store.watch(
    (s) => s.landmarkId,
    (id, _s, prev) => {
      if (id !== prev) tab = 'overview';
      render();
    },
    { immediate: true }
  );
  store.watch((s) => `${s.weather?.id}|${s.snowScale}|${s.profileId}`, () => store.get().landmarkId && render());
}
