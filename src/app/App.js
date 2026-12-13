import { createStore } from '../core/store.js';
import { isTypingTarget } from '../core/dom.js';
import { SCENES } from '../data/scenes.js';
import { TRIP_DAYS, VACATION_CHAPTERS } from '../data/trip.js';
import { Viewer } from '../scene/Viewer.js';
import { fetchLiveForecast, presetWeather, WEATHER_ZONES } from '../services/weather.js';
import { moodAt, eventsBetween, pauseSeconds, stepSpeed } from './playback.js';

const LIVE_TTL_MS = 2 * 60 * 60 * 1000; // elke 2 uur automatisch verversen
const STYLE_KEY = 'mb3d.mapStyle';

/** Laatst gekozen kaartstijl (cartoon of satelliet), bewaard in de browser. */
function storedMapStyle() {
  try {
    return localStorage.getItem(STYLE_KEY) === 'satellite' ? 'satellite' : 'cartoon';
  } catch {
    return 'cartoon';
  }
}

function resolveChapterBound(route, bound, fallbackT) {
  if (!bound || !route) return fallbackT;
  const hit = route.stops.find((st) => st.id === bound.id && (!bound.phase || st.phase === bound.phase));
  return hit ? hit.t : fallbackT;
}

function findVacationChapterFor(sceneId, profileId, route, t, fallbackIndex = 0) {
  const candidates = [];
  for (let i = 0; i < VACATION_CHAPTERS.length; i++) {
    const ch = VACATION_CHAPTERS[i];
    if (ch.kind !== 'route' || ch.sceneId !== sceneId || ch.profileId !== profileId) continue;
    const fromT = ch.fromStop ? resolveChapterBound(route, ch.fromStop, ch.fromT ?? 0) : (ch.fromT ?? 0);
    const toT = ch.toStop ? resolveChapterBound(route, ch.toStop, ch.toT ?? 1) : (ch.toT ?? 1);
    candidates.push({ chapterIndex: i, fromT, toT });
  }
  if (!candidates.length) return { chapterIndex: fallbackIndex, fromT: 0, toT: 1 };
  const exact = candidates.find((c) => t >= c.fromT - 1e-4 && t <= c.toT + 1e-4);
  if (exact) return exact;
  return candidates.reduce((best, c) => {
    const distC = t < c.fromT ? c.fromT - t : t > c.toT ? t - c.toT : 0;
    const distB = t < best.fromT ? best.fromT - t : t > best.toT ? t - best.toT : 0;
    return distC < distB ? c : best;
  });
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
      speed: 1,
      journeyOpen: false,
      vacation: null, // null | { active, chapterIndex, elapsed, duration, loading, targetT }
      pause: null,
      clockText: null,
      mood: 'day',
      weatherMode: 'july',
      snowScale: 1,
      weather: null,
      weatherSlots: [],
      weatherSlot: 0,
      weatherPlaying: false,
      weatherZones: false,
      activeZoneId: null,
      weatherUpdatedAt: null,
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
    this.vacationToken = 0;
    this.weatherTimer = 0;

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
    this.#bindWeatherAutoRefresh();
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

  async #loadScene(sceneId, profileId, { immediate = false, keepVacation = false } = {}) {
    const { store, viewer } = this;
    store.set({ busy: true });
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    if (viewer.world?.id !== sceneId) await viewer.setScene(sceneId);
    this.#applyProfile(sceneId, profileId, immediate, { keepVacation });
    store.set({ busy: false });
    if (viewer.mapStyle !== store.get().mapStyle) await this.actions.setMapStyle(store.get().mapStyle);
    this.#refreshWeather();
  }

  #applyProfile(sceneId, profileId, immediate, { keepVacation = false } = {}) {
    const route = this.viewer.setProfile(profileId);
    this.triggered.clear();
    this.followEngaged = false;
    this.store.set({
      sceneId,
      profileId: route.def.id,
      route,
      progress: 0,
      playing: keepVacation ? this.store.get().playing : false,
      pause: null,
      clockText: null,
      mood: 'day',
      landmarkId: null,
      highlightRouteId: null,
      ...(keepVacation ? {} : { vacation: null }),
    });
    this.viewer.setProgress(0);
    if (!keepVacation) this.viewer.overview(immediate);
    this.#syncFollow();
    return route;
  }

  async #enterVacationChapter(chapterIndex) {
    const token = ++this.vacationToken;
    const ch = VACATION_CHAPTERS[chapterIndex];
    if (!ch) {
      this.store.set({ playing: false, pause: null, vacation: null });
      return;
    }

    const s = this.store.get();
    const speed = s.speed || 1;
    const baseDur = ch.kind === 'focus' || ch.kind === 'overview' ? ch.duration / speed : 0;

    this.store.set({
      playing: true,
      pause: null,
      panel: null,
      landmarkId: null,
      highlightRouteId: null,
      journeyOpen: true,
      vacation: { active: true, chapterIndex, elapsed: 0, duration: baseDur, loading: true, targetT: 1 },
    });

    const cur = this.store.get();
    if (cur.sceneId !== ch.sceneId || cur.profileId !== ch.profileId || !cur.route) {
      await this.#loadScene(ch.sceneId, ch.profileId, { keepVacation: true });
    }
    if (token !== this.vacationToken) return;

    const now = this.store.get();
    const route = now.route;
    this.triggered.clear();

    if (ch.kind === 'focus') {
      this.followEngaged = false;
      this.#syncFollow();
      this.viewer.setProgress(0);
      this.store.set({
        progress: 0,
        mood: ch.startMood || 'day',
        clockText: ch.date,
        vacation: { active: true, chapterIndex, elapsed: 0, duration: ch.duration / (this.store.get().speed || 1), loading: false, targetT: 0 },
      });
      if (ch.landmarkId) this.viewer.startCinema(ch.landmarkId);
      else this.viewer.overview();
      return;
    }

    if (ch.kind === 'overview') {
      this.followEngaged = false;
      this.#syncFollow();
      this.viewer.stopCinema();
      this.store.set({
        progress: 1,
        mood: ch.startMood || 'day',
        clockText: ch.date,
        vacation: { active: true, chapterIndex, elapsed: 0, duration: ch.duration / (this.store.get().speed || 1), loading: false, targetT: 1 },
      });
      this.viewer.overview();
      return;
    }

    // kind === 'route'
    const fromT = ch.fromStop ? resolveChapterBound(route, ch.fromStop, ch.fromT ?? 0) : (ch.fromT ?? 0);
    const toT = ch.toStop ? resolveChapterBound(route, ch.toStop, ch.toT ?? 1) : (ch.toT ?? 1);
    for (const ev of route.events) {
      // Events vóór of op het startpunt van een hoofdstuk zijn in het vorige hoofdstuk al afgehandeld.
      if (ev.t <= fromT + 1e-4) this.triggered.add(ev.key);
    }
    this.viewer.stopCinema();
    this.viewer.setProgress(fromT);
    this.store.set({
      progress: fromT,
      mood: ch.startMood || moodAt(route.events, fromT),
      clockText: ch.times?.[0] ? `${ch.date} · ${ch.times[0][1]}` : ch.date,
      vacation: { active: true, chapterIndex, elapsed: 0, duration: 0, loading: false, targetT: toT },
    });
    this.followEngaged = true;
    this.#syncFollow();
  }

  // ── weer ──────────────────────────────────────────────────────────────

  #bindWeatherAutoRefresh() {
    window.setInterval(() => {
      if (this.store.get().weatherMode === 'live') {
        this.#refreshWeather({ force: true, silent: true });
      }
    }, LIVE_TTL_MS);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      const s = this.store.get();
      if (s.weatherMode !== 'live') return;
      const cached = this.liveCache.get(s.sceneId);
      if (!cached || Date.now() - cached.at >= LIVE_TTL_MS) {
        this.#refreshWeather({ force: true, silent: true });
      }
    });
  }

  async #refreshWeather({ force = false, silent = false } = {}) {
    const { store } = this;
    const { weatherMode, sceneId } = store.get();
    if (weatherMode !== 'live') {
      store.set({
        weather: presetWeather(weatherMode, this.scene.stations),
        weatherSlots: [],
        weatherSlot: 0,
        weatherPlaying: false,
        weatherLoading: false,
      });
      return;
    }
    const cached = this.liveCache.get(sceneId);
    if (!force && cached && Date.now() - cached.at < LIVE_TTL_MS) {
      const slot = Math.min(store.get().weatherSlot, Math.max(0, cached.bundle.slots.length - 1));
      store.set({
        weatherSlots: cached.bundle.slots,
        weatherSlot: slot,
        weather: cached.bundle.slots[slot],
        weatherUpdatedAt: cached.bundle.fetchedAt,
        weatherLoading: false,
      });
      return;
    }
    store.set({ weatherLoading: true });
    const bundle = await fetchLiveForecast(this.scene.stations);
    if (!bundle.offline) this.liveCache.set(sceneId, { bundle, at: Date.now() });
    const now = store.get();
    if (now.sceneId === sceneId && now.weatherMode === 'live') {
      const slot = Math.min(now.weatherSlot, Math.max(0, bundle.slots.length - 1));
      store.set({
        weatherSlots: bundle.slots,
        weatherSlot: slot,
        weather: bundle.slots[slot],
        weatherUpdatedAt: bundle.fetchedAt,
        weatherLoading: false,
        ...(force && !silent
          ? { notice: bundle.offline ? 'Geen live verbinding · offline weer actief' : 'Live weerdata (+48u) bijgewerkt' }
          : {}),
      });
    }
  }

  // ── afspelen ──────────────────────────────────────────────────────────

  #tick(dt) {
    const { store } = this;
    const s = store.get();

    // 48-uurs weertimelapse draait onafhankelijk van route-afspelen
    if (s.weatherPlaying && s.weatherMode === 'live' && s.weatherSlots.length > 1) {
      this.weatherTimer += dt;
      if (this.weatherTimer >= 1.5) {
        this.weatherTimer = 0;
        const nextSlot = (s.weatherSlot + 1) % s.weatherSlots.length;
        this.actions.setWeatherSlot(nextSlot);
      }
    }

    if (!s.playing || !s.route) return;
    const vac = s.vacation;
    if (vac?.loading) return;

    // Focus/overzicht-hoofdstuk van de Hele Vakantie-tour (zonder routebeweging)
    if (vac?.active && vac.duration > 0) {
      const elapsed = vac.elapsed + dt;
      if (elapsed >= vac.duration) {
        if (vac.chapterIndex + 1 < VACATION_CHAPTERS.length) this.#enterVacationChapter(vac.chapterIndex + 1);
        else store.set({ playing: false, vacation: { ...vac, elapsed: vac.duration } });
      } else {
        store.set({ vacation: { ...vac, elapsed } });
      }
      return;
    }

    if (s.pause) {
      const elapsed = s.pause.elapsed + dt;
      if (elapsed >= s.pause.duration) this.actions.resume({ auto: true });
      else store.set({ pause: { ...s.pause, elapsed } });
      return;
    }

    const curSample = s.route.profile.sampleAt(s.progress);
    const maxT = vac?.active ? vac.targetT : 1;
    let next = Math.min(maxT, s.progress + dt * stepSpeed(curSample, s.speed));
    const patch = {};

    for (const ev of eventsBetween(s.route.events, s.progress, next, this.triggered)) {
      if (ev.t > maxT + 1e-4) break;
      this.triggered.add(ev.key);
      if (ev.type === 'mood') {
        patch.mood = ev.mood;
        if (ev.clock) patch.clockText = ev.clock;
        continue;
      }
      next = ev.t;
      if (ev.mood) patch.mood = ev.mood;
      patch.pause = { event: ev, elapsed: 0, duration: pauseSeconds(ev, s.speed) };
      if (ev.type === 'sleep' || ev.type === 'info' || ev.type === 'summit') {
        if (ev.at) this.viewer.startCinema(ev.at);
      }
      break;
    }

    patch.progress = next;
    if (next >= maxT - 1e-5 && !patch.pause) {
      if (vac?.active) {
        if (vac.chapterIndex + 1 < VACATION_CHAPTERS.length) {
          this.#enterVacationChapter(vac.chapterIndex + 1);
          return;
        }
        patch.playing = false;
      } else {
        patch.playing = false;
      }
    }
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
        app.vacationToken++;
        const s = store.get();
        store.set({ panel: null, vacation: null });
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

      toggleJourney() {
        store.set((s) => ({ journeyOpen: !s.journeyOpen, panel: null }));
      },
      closeJourney() {
        store.set({ journeyOpen: false });
      },

      setSpeed(val) {
        const speed = [1, 2, 3].includes(Number(val)) ? Number(val) : 1;
        store.set((s) => {
          const patch = { speed };
          if (s.pause?.event) {
            const nextPauseDur = pauseSeconds(s.pause.event, speed);
            const ratio = s.pause.duration > 0 ? s.pause.elapsed / s.pause.duration : 0;
            patch.pause = { ...s.pause, duration: nextPauseDur, elapsed: ratio * nextPauseDur };
          }
          if (s.vacation?.active && s.vacation.duration > 0) {
            const ratio = s.vacation.elapsed / s.vacation.duration;
            const ch = VACATION_CHAPTERS[s.vacation.chapterIndex];
            const nextDur = ch ? ch.duration / speed : s.vacation.duration;
            patch.vacation = { ...s.vacation, duration: nextDur, elapsed: ratio * nextDur };
          }
          return patch;
        });
      },
      toggleSpeed() {
        const cur = store.get().speed || 1;
        const order = [1, 2, 3];
        actions.setSpeed(order[(order.indexOf(cur) + 1) % order.length]);
      },

      startVacation(startIndex = 0) {
        app.#enterVacationChapter(startIndex);
      },
      jumpVacationChapter(index) {
        app.#enterVacationChapter(index);
      },
      exitVacation() {
        app.vacationToken++;
        viewer.stopCinema();
        store.set({ vacation: null, playing: false, pause: null });
      },

      setMood(mood) {
        store.set({ mood });
      },
      cycleMood() {
        const order = ['day', 'alpenglow', 'night'];
        store.set((s) => ({ mood: order[(order.indexOf(s.mood) + 1) % order.length] }));
      },

      setWeatherMode(mode) {
        app.weatherTimer = 0;
        store.set({ weatherMode: mode, snowScale: 1, weatherSlot: 0, weatherPlaying: false });
        app.#refreshWeather();
      },
      refreshWeather() {
        app.weatherTimer = 0;
        if (store.get().weatherMode !== 'live') {
          store.set({ weatherMode: 'live', snowScale: 1, weatherSlot: 0, weatherPlaying: false });
        }
        app.#refreshWeather({ force: true });
      },
      setWeatherSlot(index) {
        const s = store.get();
        if (!s.weatherSlots.length) return;
        const clamped = Math.max(0, Math.min(s.weatherSlots.length - 1, Math.round(Number(index) || 0)));
        if (clamped === s.weatherSlot && s.weather === s.weatherSlots[clamped]) return;
        store.set({ weatherSlot: clamped, weather: s.weatherSlots[clamped] });
      },
      toggleWeatherPlay() {
        const s = store.get();
        app.weatherTimer = 0;
        if (s.weatherMode !== 'live') {
          store.set({ weatherMode: 'live', snowScale: 1, weatherSlot: 0, weatherPlaying: true });
          app.#refreshWeather();
          return;
        }
        store.set({ weatherPlaying: !s.weatherPlaying });
      },
      toggleWeatherZones() {
        store.set((s) => ({
          weatherZones: !s.weatherZones,
          activeZoneId: s.weatherZones ? null : s.activeZoneId,
        }));
      },
      focusWeatherZone(zoneId) {
        const s = store.get();
        const zone = WEATHER_ZONES.find((z) => z.id === zoneId);
        if (!zone) return;
        if (s.weatherZones && s.activeZoneId === zoneId) {
          store.set({ activeZoneId: null });
          return;
        }
        store.set({ weatherZones: true, activeZoneId: zoneId });
        const lms = app.scene.landmarks || [];
        if (lms.length) {
          const nearest = [...lms].sort((a, b) => Math.abs(a.elev - zone.refElev) - Math.abs(b.elev - zone.refElev))[0];
          if (nearest) {
            app.followEngaged = false;
            app.#syncFollow();
            viewer.stopCinema();
            viewer.focusLandmark(nearest.id, 1.15);
          }
        }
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
          /* privémodus */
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
        if (s.vacation?.active) {
          store.set({ playing: true, landmarkId: null, panel: null, journeyOpen: true });
          const ch = VACATION_CHAPTERS[s.vacation.chapterIndex];
          if (ch?.kind === 'focus' && ch.landmarkId) viewer.startCinema(ch.landmarkId);
          else if (!s.pause) engageFollow();
          return;
        }
        if (s.progress >= 0.999) {
          seek(0);
        }
        store.set({ playing: true, landmarkId: null, panel: null, journeyOpen: true });
        if (!s.pause) engageFollow();
      },
      pause() {
        viewer.stopCinema();
        store.set({ playing: false });
      },
      togglePlay() {
        if (store.get().playing) actions.pause();
        else actions.play();
      },

      seek(t) {
        const s = store.get();
        const progress = Math.max(0, Math.min(1, t));
        seek(progress);
        if (s.vacation?.active && s.route) {
          const match = findVacationChapterFor(s.sceneId, s.profileId, s.route, progress, s.vacation.chapterIndex);
          store.set({
            vacation: {
              ...s.vacation,
              chapterIndex: match.chapterIndex,
              elapsed: 0,
              duration: 0,
              loading: false,
              targetT: match.toT,
            },
          });
        }
        engageFollow();
      },

      /** Naar de vorige/volgende stop op de route (behoudt actieve vakantiemodus). */
      step(dir) {
        const s = store.get();
        const vac = s.vacation;
        const stops = s.route?.stops || [];
        if (vac?.active) {
          const ch = VACATION_CHAPTERS[vac.chapterIndex];
          const nextChapterIdx = vac.chapterIndex + dir;
          if (!ch || ch.kind !== 'route') {
            if (nextChapterIdx >= 0 && nextChapterIdx < VACATION_CHAPTERS.length) app.#enterVacationChapter(nextChapterIdx);
            return;
          }
          const wasPlaying = s.playing;
          const fromT = ch.fromStop ? resolveChapterBound(s.route, ch.fromStop, ch.fromT ?? 0) : (ch.fromT ?? 0);
          const toT = ch.toStop ? resolveChapterBound(s.route, ch.toStop, ch.toT ?? 1) : (ch.toT ?? 1);
          const eps = 0.0015;
          const inChapter = stops.filter((st) => st.t >= fromT - 1e-4 && st.t <= toT + 1e-4);
          const target =
            dir > 0
              ? inChapter.find((st) => st.t > s.progress + eps)
              : [...inChapter].reverse().find((st) => st.t < s.progress - eps);
          if (!target || (dir > 0 && target.t >= toT - 1e-4 && nextChapterIdx < VACATION_CHAPTERS.length)) {
            if (nextChapterIdx >= 0 && nextChapterIdx < VACATION_CHAPTERS.length) app.#enterVacationChapter(nextChapterIdx);
            return;
          }
          seek(target.t);
          store.set({ playing: wasPlaying });
          if (s.follow) engageFollow();
          else viewer.focusLandmark(target.id, 0.95);
          return;
        }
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
        const targetT = s.progress >= 0.49 ? 0 : 0.502;
        if (s.vacation?.active) {
          actions.seek(targetT);
          return;
        }
        seek(targetT);
        engageFollow();
      },

      /** Na een overnachting/top: verder wandelen (of volgende dag in Hele Vakantie). */
      resume({ auto = false } = {}) {
        const s = store.get();
        const vac = s.vacation;
        const ev = s.pause?.event;
        viewer.stopCinema();

        if (vac?.active) {
          if (vac.chapterIndex + 1 < VACATION_CHAPTERS.length && ev && s.progress >= vac.targetT - 1e-4) {
            app.#enterVacationChapter(vac.chapterIndex + 1);
            return;
          }
          if (ev?.type === 'finish' && vac.chapterIndex + 1 >= VACATION_CHAPTERS.length) {
            store.set({ pause: null, playing: false });
            return;
          }
          store.set({ pause: null, playing: true });
          engageFollow();
          return;
        }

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
        store.set({ pause: null, playing: true });
        engageFollow();
      },
      /** Pauzestop handmatig afronden/verbergen. */
      hold() {
        viewer.stopCinema();
        store.set({ pause: null, playing: false });
      },

      async selectDay(dayId) {
        app.vacationToken++;
        const day = TRIP_DAYS.find((d) => d.id === dayId);
        if (!day) return;
        const s = store.get();
        store.set({ dayId, panel: null, vacation: null });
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
        if (s.panel) actions.closePanel();
        else if (s.landmarkId) actions.closeLandmark();
        else if (s.journeyOpen) actions.closeJourney();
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
    store.watch(
      (s) => `${s.weatherZones}|${s.activeZoneId}|${s.weather?.freezingLevel ?? 3450}`,
      () => {
        const s = store.get();
        const idx = WEATHER_ZONES.find((z) => z.id === s.activeZoneId)?.index ?? -1;
        viewer.setWeatherZones({
          show: s.weatherZones,
          freezingLevel: s.weather?.freezingLevel ?? 3450,
          activeZone: idx,
        });
      },
      { immediate: true }
    );
    store.watch((s) => s.contours, (on) => viewer.setContours(on));
    store.watch((s) => s.landmarkId, (id) => viewer.setActiveLandmark(id));
    store.watch((s) => s.highlightRouteId, (id) => viewer.highlightRoute(id));
    store.watch((s) => s.follow, () => this.#syncFollow());
    store.watch((s) => s.playing, (on) => viewer.setPlaying(on), { immediate: true });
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
