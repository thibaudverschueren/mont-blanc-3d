import { html, setHtml } from '../core/dom.js';

const STYLES = {
  cartoon: { label: 'Cartoon', title: 'Cartoonkaart', thumb: './data/thumb-cartoon.jpg' },
  satellite: { label: 'Satelliet', title: 'Satellietbeeld', thumb: './data/thumb-satellite.jpg' },
};

/**
 * Kaartstijl-tegel zoals in kaartapps: toont een voorproefje van de ándere stijl en
 * wisselt met één tik (of de toets S). In satellietstijl staat de bronvermelding ernaast.
 */
export function mountStyleSwitch(el, { store, actions }) {
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="toggle-style"]')) actions.toggleMapStyle();
  });

  const render = () => {
    const s = store.get();
    const target = STYLES[s.mapStyle === 'satellite' ? 'cartoon' : 'satellite'];
    setHtml(
      el,
      html`
        <button
          class="style-switch ${s.styleLoading ? 'is-loading' : ''}"
          data-action="toggle-style"
          title="${target.title} (S)"
          aria-label="Wissel naar ${target.title.toLowerCase()}"
        >
          <span class="style-switch__thumb" style="background-image:url(${target.thumb})"></span>
          <span class="style-switch__label">${target.label}</span>
        </button>
        ${s.mapStyle === 'satellite' ? html`<p class="style-credit">Beeld © Esri, Maxar, Earthstar Geographics</p>` : ''}
      `
    );
  };

  store.watch((s) => `${s.mapStyle}|${s.styleLoading}`, render, { immediate: true });
}
