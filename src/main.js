import './styles/base.css';
import './styles/layout.css';
import './styles/widgets.css';

import { App } from './app/App.js';
import { mountTopBar, mountFabs } from './ui/TopBar.js';
import { mountPanels } from './ui/Panels.js';
import { mountLandmarkSheet } from './ui/LandmarkSheet.js';
import { mountDock } from './ui/Dock.js';
import { mountJourneyRail } from './ui/JourneyRail.js';
import { mountStyleSwitch } from './ui/StyleSwitch.js';

function webglAvailable() {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}

async function main() {
  const $ = (id) => document.getElementById(id);
  const loaderText = $('loader-text');

  if (!webglAvailable()) {
    loaderText.textContent = 'Je browser ondersteunt geen WebGL 2, dus de 3D-kaart kan niet laden.';
    return;
  }

  const app = new App({ canvasHost: $('viewer'), labelHost: $('pins') });
  const ctx = { store: app.store, actions: app.actions };

  mountTopBar($('topbar'), ctx);
  mountFabs($('fabs'), ctx);
  mountPanels($('panel'), ctx);
  mountLandmarkSheet($('sheet'), ctx);
  mountDock($('dock'), ctx);
  mountJourneyRail($('journey'), ctx);
  mountStyleSwitch($('style'), ctx);

  // Sfeer op <html> zodat CSS kan meekleuren; korte melding tijdens het wisselen van massief.
  const root = $('app');
  const toast = $('toast');
  app.store.watch((s) => s.mood, (mood) => (root.dataset.mood = mood), { immediate: true });
  app.store.watch((s) => s.playing, (on) => (root.dataset.playing = on ? 'true' : 'false'), { immediate: true });
  let noticeTimer = 0;
  const statusText = (s) => (s.busy && s.ready ? 'Berg laden…' : s.styleLoading ? 'Satellietbeeld laden…' : '');
  app.store.watch(statusText, (text) => {
    if (text) toast.textContent = text;
    toast.classList.toggle('is-on', Boolean(text));
  });
  app.store.watch(
    (s) => s.notice,
    (notice) => {
      if (!notice) return;
      clearTimeout(noticeTimer);
      toast.textContent = notice;
      toast.classList.add('is-on');
      noticeTimer = setTimeout(() => {
        toast.classList.toggle('is-on', Boolean(statusText(app.store.get())));
        app.store.set({ notice: null });
      }, 2600);
    }
  );

  // Kadrering houdt rekening met bovenbalk, dock en (op mobiel) een compacte tijdlijnbalk.
  app.viewer.getInsets = () => {
    const topbar = $('topbar').getBoundingClientRect();
    const dock = $('dock').getBoundingClientRect();
    const journeyEl = $('journey').firstElementChild;
    const journey = journeyEl && !journeyEl.classList.contains('is-expanded') ? journeyEl.getBoundingClientRect() : null;
    let top = topbar.bottom + 8;
    if (window.innerWidth <= 760 && journey?.height) top = Math.max(top, journey.bottom + 8);
    const bottom = dock.height ? window.innerHeight - dock.top + 8 : 150;
    return { top, bottom };
  };

  try {
    await app.start();
    $('loader').classList.add('is-done');
  } catch (err) {
    console.error(err);
    loaderText.textContent = 'Er ging iets mis bij het laden van de berg. Probeer de pagina te herladen.';
  }

  // handig bij debuggen in de console
  window.__montBlanc = app;
}

main();
