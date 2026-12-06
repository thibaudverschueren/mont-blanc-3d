import { createStore } from '../core/store.js';
import { isTypingTarget } from '../core/dom.js';
import { SCENES } from '../data/scenes.js';
import { TRIP_DAYS } from '../data/trip.js';
import { Viewer } from '../scene/Viewer.js';
import { fetchLiveWeather, presetWeather } from '../services/weather.js';
import { moodAt, eventsBetween, pauseSeconds } from './playback.js';

const SPEED = 0.021; // voortgang per seconde (~48 s voor heen + terug)
const LIVE_TTL_MS = 15 * 60 * 1000;
const STYLE_KEY = 'mb3d.mapStyle';

/** Laatst gekozen kaartstijl (cartoon of satelliet), bewaard in de browser. */
function storedMapStyle() {
  try {
    return localStorage.getItem(STYLE_KEY) === 'satellite' ? 'satellite' : 'cartoon';
  } catch {
    return 'cartoon';
  }
}

/**
 * Centrale app: één store met alle toestand, acties die de UI aanroept en
 * watchers die de 3D-viewer bijsturen. UI-modules lezen alleen uit de store.
 */
export class App {
  constructor({ canvasHost, labelHost }) {
    this.store = createStore({
      ready: false,
      busy: false,
      sceneId: 'montblanc',
      profileId: SCENES.montblanc.defaultProfile,
      route: null,
      progress: 0,
      playing: false,
      pause: null,
      clockText: null,
      mood: 'day',
      weatherMode: 'july',
      snowScale: 1,
      weather: null,
      weatherLoading: false,
      follow: true,
      contours: false,
      mapStyle: storedMapStyle(),
      styleLoading: false,
      notice: null,
      panel: null,
      landmarkId: null,
      dayId: null,
      highlightRouteId: null,
    });

    this.followEngaged = false;
    this.triggered = new Set();
    this.liveCache = new Map();

    this.viewer = new Viewer({
      host: canvasHost,
      labelHost,
      scenes: SCENES,
      onSelectLandmark: (id) => this.actions.selectLandmark(id),
      onCameraTakeover: () => {
        this.followEngaged = false;
        this.#syncFollow();
      },
    });
    this.viewer.onFrame = (dt) => this.#tick(dt);
    this.viewer.mapStyle = this.store.get().mapStyle;

    this.actions = this.#createActions();
    this.#bindViewer();
    this.#bindKeys();
  }

  get scene() {
    return SCENES[this.store.get().sceneId];
  }

  async start() {
    await this.viewer.loadData();
    await this.#loadScene(this.store.get().sceneId, this.store.get().profileId, { immediate: true });
    this.store.set({ ready: true });
  }

  // ── scène & route ─────────────────────────────────────────────────────

  async #loadScene(sceneId, profileId, { immediate = false } = {}) {
    const { store, viewer } = this;
    store.set({ busy: true });
    // even wachten zodat de UI de laadstatus kan tonen voor het zware bouwwerk
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    if (viewer.world?.id !== sceneId) await viewer.setScene(sceneId);
    this.#applyProfile(sceneId, profileId, immediate);
    store.set({ busy: false });
    // satellietbeeld van dit massief ontbrak of de stijl wisselde tijdens het laden
    if (viewer.mapStyle !== store.get().mapStyle) await this.actions.setMapStyle(store.get().mapStyle);
    this.#refreshWeather();
  }

  #applyProfile(sceneId, profileId, immediate) {
    const route = this.viewer.setProfile(profileId);
    this.triggered.clear();
    this.followEngaged = false;
    this.store.set({
      sceneId,
      profileId: route.def.id,
      route,
      progress: 0,
      playing: false,
      pause: null,
      clockText: null,
      mood: 'day',
      landmarkId: null,
      highlightRouteId: null,
    });
    this.viewer.setProgress(0);
    this.viewer.overview(immediate);
    this.#syncFollow();
  }

  // ── weer ──────────────────────────────────────────────────────────────

  async #refreshWeather() {
    const { store } = this;
    const { weatherMode, sceneId } = store.get();
    if (weatherMode !== 'live') {
      store.set({ weather: presetWeather(weatherMode, this.scene.stations), weatherLoading: false });
      return;
    }
    const cached = this.liveCache.get(sceneId);
    if (cached && Date.now() - cached.at < LIVE_TTL_MS) {
      store.set({ weather: cached.state, weatherLoading: false });
      return;
    }
    store.set({ weatherLoading: true });
    const state = await fetchLiveWeather(this.scene.stations);
    if (state.mode === 'live') this.liveCache.set(sceneId, { state, at: Date.now() });
    // alleen toepassen als de gebruiker intussen niet van scène/scenario wisselde
    const now = store.get();
    if (now.sceneId === sceneId && now.weatherMode === 'live') store.set({ weather: state, weatherLoading: false });
  }

  // ── afspelen ──────────────────────────────────────────────────────────

  #tick(dt) {
    const { store } = this;
    const s = store.get();
    if (!s.playing || !s.route) return;

    if (s.pause) {
      const elapsed = s.pause.elapsed + dt;
      if (elapsed >= s.pause.duration) this.actions.resume({ auto: true });
      else store.set({ pause: { ...s.pause, elapsed } });
      return;
    }

    let next = Math.min(1, s.progress + dt * SPEED);
    const patch = {};
    for (const ev of eventsBetween(s.route.events, s.progress, next, this.triggered)) {
      this.triggered.add(ev.key);
      if (ev.type === 'mood') {
        patch.mood = ev.mood;
        if (ev.clock) patch.clockText = ev.clock;
        continue;
      }
      next = ev.t;
      if (ev.mood) patch.mood = ev.mood;
      patch.pause = { event: ev, elapsed: 0, duration: pauseSeconds(ev) };
      if (ev.type === 'sleep') this.viewer.startCinema(ev.at);
      break;
    }
    patch.progress = next;
    if (next >= 1 && !patch.pause) patch.playing = false;
    store.set(patch);
  }

  // ── acties ────────────────────────────────────────────────────────────

  #createActions() {
    const app = this;
    const { store, viewer } = this;
    const engageFollow = () => {
      this.followEngaged = true;
      this.#syncFollow();
    };

    const seek = (t, { syncMood = true } = {}) => {
      const s = store.get();
      if (!s.route) return;
      const progress = Math.max(0, Math.min(1, t));
      this.triggered.clear();
      for (const ev of s.route.events) if (ev.t < progress) this.triggered.add(ev.key);
      viewer.stopCinema();
      const patch = { progress, pause: null, clockText: null };
      if (syncMood) patch.mood = moodAt(s.route.events, progress);
      store.set(patch);
    };

    const actions = {
      async selectRoute(sceneId, profileId) {
        const s = store.get();
        store.set({ panel: null });
        if (s.sceneId === sceneId && s.profileId === profileId && s.route) {
          viewer.overview();
          return;
        }
        await app.#loadScene(sceneId, profileId);
      },

      togglePanel(name) {
        store.set((s) => ({ panel: s.panel === name ? null : name }));
      },
      closePanel() {
        store.set({ panel: null });
      },

      setMood(mood) {
        store.set({ mood });
      },
      cycleMood() {
        const order = ['day', 'alpenglow', 'night'];
        store.set((s) => ({ mood: order[(order.indexOf(s.mood) + 1) % order.length] }));
      },

      setWeatherMode(mode) {
        store.set({ weatherMode: mode, snowScale: 1 });
        app.#refreshWeather();
      },
      setSnowScale(v) {
        store.set({ snowScale: v });
      },

      toggleContours() {
        store.set((s) => ({ contours: !s.contours }));
      },

      async setMapStyle(style) {
        const want = style === 'satellite' ? 'satellite' : 'cartoon';
        store.set({ mapStyle: want, styleLoading: want === 'satellite' });
        const applied = await viewer.setMapStyle(want);
        store.set({ mapStyle: applied, styleLoading: false });
        if (applied !== want) store.set({ notice: 'Satellietbeeld kon niet laden' });
        try {
          localStorage.setItem(STYLE_KEY, applied);
        } catch {
          /* privémodus: stijl wordt niet onthouden */
        }
      },
      toggleMapStyle() {
        return actions.setMapStyle(store.get().mapStyle === 'satellite' ? 'cartoon' : 'satellite');
      },

      setFollow(on) {
        store.set({ follow: on });
        if (on) {
          viewer.stopCinema();
          engageFollow();
        }
      },

      resetView() {
        app.followEngaged = false;
        app.#syncFollow();
        store.set({ landmarkId: null, highlightRouteId: null });
        viewer.overview();
      },

      selectLandmark(id) {
        store.set({ landmarkId: id, panel: null });
        if (!id) return;
        app.followEngaged = false;
        app.#syncFollow();
        viewer.stopCinema();
        viewer.focusLandmark(id, 0.9);
      },
      closeLandmark() {
        store.set({ landmarkId: null });
      },
      zoomLandmark(id) {
        viewer.focusLandmark(id, 0.52);
      },
      /** Zet de touwgroep op dit punt van de route (huidige fase eerst). */
      jumpToLandmark(id) {
        const s = store.get();
        const phase = s.progress >= 0.5 ? 'terug' : 'heen';
        const stop = s.route?.stops.find((st) => st.id === id && st.phase === phase) || s.route?.stops.find((st) => st.id === id);
        if (!stop) return;
        seek(stop.t);
        engageFollow();
      },

      play() {
        const s = store.get();
        if (!s.route) return;
        if (s.progress >= 0.999) {
          seek(0);
        }
        store.set({ playing: true, landmarkId: null });
        engageFollow();
      },
      pause() {
        viewer.stopCinema();
        store.set({ playing: false, pause: null });
      },
      togglePlay() {
        if (store.get().playing) actions.pause();
        else actions.play();
      },

      seek(t) {
        seek(t);
        engageFollow();
      },

      /** Naar de vorige/volgende stop op de route. */
      step(dir) {
        const s = store.get();
        const stops = s.route?.stops || [];
        if (!stops.length) return;
        const eps = 0.0015;
        const target = dir > 0 ? stops.find((st) => st.t > s.progress + eps) : [...stops].reverse().find((st) => st.t < s.progress - eps);
        if (!target) return;
        store.set({ playing: false });
        seek(target.t);
        if (s.follow) engageFollow();
        else viewer.focusLandmark(target.id, 0.95);
      },

      /** Heen ↔ terug: spring naar de start of naar de top. */
      togglePhase() {
        const s = store.get();
        seek(s.progress >= 0.49 ? 0 : 0.502);
        engageFollow();
      },

      /** Na een overnachting/top: verder wandelen (of opnieuw na de finish). */
      resume({ auto = false } = {}) {
        const s = store.get();
        const ev = s.pause?.event;
        viewer.stopCinema();
        if (ev?.type === 'finish') {
          if (auto) {
            store.set({ pause: null, playing: false });
          } else {
            seek(0);
            store.set({ playing: true });
            engageFollow();
          }
          return;
        }
        store.set({ pause: null });
        engageFollow();
      },
      /** Pauzekaart sluiten en stoppen met afspelen. */
      hold() {
        viewer.stopCinema();
        store.set({ pause: null, playing: false });
      },

      async selectDay(dayId) {
        const day = TRIP_DAYS.find((d) => d.id === dayId);
        if (!day) return;
        const s = store.get();
        store.set({ dayId, panel: null });
        if (s.sceneId !== day.sceneId || s.profileId !== day.profileId) await app.#loadScene(day.sceneId, day.profileId);
        store.set({ mood: day.mood || 'day', highlightRouteId: day.routeId || null });
        if (day.landmarkId) {
          store.set({ landmarkId: day.landmarkId });
          viewer.focusLandmark(day.landmarkId, 0.9);
        } else {
          viewer.overview();
        }
      },

      escape() {
        const s = store.get();
        if (s.pause) actions.hold();
        else if (s.panel) actions.closePanel();
        else if (s.landmarkId) actions.closeLandmark();
      },
    };
    return actions;
  }

  #syncFollow() {
    this.viewer.setFollow(this.store.get().follow && this.followEngaged);
  }

  #bindViewer() {
    const { store, viewer } = this;
    store.watch((s) => s.progress, (t) => viewer.setProgress(t));
    store.watch((s) => s.mood, (m) => viewer.setMood(m));
    store.watch(
      (s) => `${s.weather?.id}|${s.snowScale}`,
      () => {
        const { weather, snowScale } = store.get();
        if (weather) viewer.setWeather(weather, snowScale);
      }
    );
    store.watch((s) => s.contours, (on) => viewer.setContours(on));
    store.watch((s) => s.landmarkId, (id) => viewer.setActiveLandmark(id));
    store.watch((s) => s.highlightRouteId, (id) => viewer.highlightRoute(id));
    store.watch((s) => s.follow, () => this.#syncFollow());
  }

  #bindKeys() {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.actions.escape();
        return;
      }
      if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        this.actions.togglePlay();
      } else if (e.key === 'ArrowRight') {
        this.actions.step(1);
      } else if (e.key === 'ArrowLeft') {
        this.actions.step(-1);
      } else if (e.key === 's' || e.key === 'S') {
        this.actions.toggleMapStyle();
      }
    });
  }
}
