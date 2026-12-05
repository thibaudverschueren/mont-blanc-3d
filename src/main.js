import './style.css';
import { SCENES, TRIP_DAYS } from './data/planData.js';
import { ICONS } from './ui/icons.js';
import {
  fetchLiveWeather,
  getWeatherPreset,
  getShaderSnowUniforms,
  interpolateAtElevation,
  weatherCodeToLabel,
  windDegToCompass,
} from './services/weatherService.js';
import { AlpineViewer } from './scene/AlpineViewer.js';

const ROUTE_STOP_DEFS = {
  montblanc: [
    { id: 'saint_gervais', label: 'Saint-Gervais (Start TMB) · 810 m' },
    { id: 'bellevue', label: 'Bellevue (TMB) · 1.794 m' },
    { id: 'nid_daigle', label: "Nid d'Aigle (Start Klim) · 2.372 m" },
    { id: 'baraque_rognes', label: 'Baraque des Rognes · 2.768 m' },
    { id: 'tete_rousse', label: 'Refuge de Tête Rousse · 3.167 m' },
    { id: 'grand_couloir', label: 'Grand Couloir · 3.340 m' },
    { id: 'gouter', label: 'Refuge du Goûter · 3.835 m' },
    { id: 'dome_du_gouter', label: 'Dôme du Goûter · 4.304 m' },
    { id: 'vallot', label: 'Abri Vallot · 4.362 m' },
    { id: 'mont_blanc', label: 'Top Mont Blanc · 4.806 m' },
  ],
  granparadiso: [
    { id: 'pont', label: 'Pont (Valsavarenche) · 1.960 m' },
    { id: 'vittorio', label: 'Rif. Vittorio Emanuele II · 2.735 m' },
    { id: 'glacier_gp', label: 'Gletsjer & Schiena d’Asino · 3.450 m' },
    { id: 'gran_paradiso', label: 'Top Gran Paradiso · 4.061 m' },
  ],
  aiguilledutour: [
    { id: 'le_tour', label: 'Le Tour / Charamillon · 1.460 m' },
    { id: 'albert_1er', label: 'Refuge Albert 1er · 2.707 m' },
    { id: 'glacier_tour', label: 'Glacier du Tour · 3.050 m' },
    { id: 'aiguille_du_tour', label: 'Top Aiguille du Tour · 3.540 m' },
  ],
};

async function bootstrap() {
  document.getElementById('ico-mountain').innerHTML = ICONS.mountain;
  document.getElementById('ico-caret').innerHTML = ICONS.chevronDown;
  document.getElementById('ico-temp').innerHTML = ICONS.thermometer;
  document.getElementById('ico-snow').innerHTML = ICONS.snowflake;
  document.getElementById('ico-wind').innerHTML = ICONS.wind;
  document.getElementById('ico-cloud').innerHTML = ICONS.cloud;
  document.getElementById('ico-calendar').innerHTML = ICONS.calendar;
  document.getElementById('ico-mood').innerHTML = ICONS.sun;

  document.getElementById('btn-toggle-contours').innerHTML = `${ICONS.layers}<span>Hoogtelijnen</span>`;
  document.getElementById('btn-reset-view').innerHTML = `${ICONS.refresh}<span>Reset zicht</span>`;
  document.getElementById('sheet-close').innerHTML = ICONS.close;
  document.getElementById('sheet-zoom-btn').innerHTML = `${ICONS.zoomIn}<span>Zoom dichter</span>`;
  document.getElementById('sheet-next-btn').innerHTML = `<span>Volgende stap</span>${ICONS.arrowRight}`;
  document.getElementById('btn-prev-step').innerHTML = ICONS.chevronLeft;
  document.getElementById('btn-next-step').innerHTML = ICONS.chevronRight;
  document.getElementById('btn-play-route').innerHTML = ICONS.play;

  const demPromise = fetch('./data/dem-pack.json').then((r) => r.json());
  const routesPromise = fetch('./data/real-routes.json').then((r) => r.json()).catch(() => ({}));
  const liveWeatherPromise = fetchLiveWeather('montblanc');
  const [demPack, realRoutes, initialLiveWeather] = await Promise.all([demPromise, routesPromise, liveWeatherPromise]);

  const appEl = document.getElementById('app');
  const loadingVeil = document.getElementById('loading-veil');
  const labelsLayer = document.getElementById('labels-layer');

  const btnMountain = document.getElementById('btn-mountain');
  const activeMountainLabel = document.getElementById('active-mountain-label');
  const activeMountainElev = document.getElementById('active-mountain-elev');

  const btnTemp = document.getElementById('btn-temp');
  const btnSnow = document.getElementById('btn-snow');
  const btnWind = document.getElementById('btn-wind');
  const btnWeather = document.getElementById('btn-weather');
  const btnPlan = document.getElementById('btn-plan');
  const btnMood = document.getElementById('btn-mood');
  const icoMood = document.getElementById('ico-mood');

  const valTemp = document.getElementById('val-temp');
  const valSnow = document.getElementById('val-snow');
  const valWind = document.getElementById('val-wind');
  const valCloud = document.getElementById('val-cloud');

  const popMountain = document.getElementById('pop-mountain');
  const popTemp = document.getElementById('pop-temp');
  const popSnow = document.getElementById('pop-snow');
  const popWind = document.getElementById('pop-wind');
  const popWeather = document.getElementById('pop-weather');
  const popPlan = document.getElementById('pop-plan');
  const allPopovers = [popMountain, popTemp, popSnow, popWind, popWeather, popPlan];

  const tempRowsEl = document.getElementById('temp-rows');
  const snowRowsEl = document.getElementById('snow-rows');
  const windRowsEl = document.getElementById('wind-rows');
  const weatherSummaryRows = document.getElementById('weather-summary-rows');
  const freezingNoteEl = document.getElementById('freezing-note');
  const tempSourceTag = document.getElementById('temp-source-tag');
  const snowSourceTag = document.getElementById('snow-source-tag');
  const windCondTag = document.getElementById('wind-cond-tag');
  const weatherLiveTag = document.getElementById('weather-live-tag');
  const badgeLiveCond = document.getElementById('badge-live-cond');

  const snowSlider = document.getElementById('snow-slider');
  const snowMultLabel = document.getElementById('snow-mult-label');
  const planPopList = document.getElementById('plan-pop-list');
  const btnToggleContours = document.getElementById('btn-toggle-contours');
  const btnResetView = document.getElementById('btn-reset-view');

  const hutSheet = document.getElementById('hut-sheet');
  const sheetClose = document.getElementById('sheet-close');
  const sheetBadge = document.getElementById('sheet-badge');
  const sheetTitle = document.getElementById('sheet-title');
  const sheetLiveStrip = document.getElementById('sheet-live-strip');
  const sheetDesc = document.getElementById('sheet-desc');
  const sheetTips = document.getElementById('sheet-tips');
  const sheetZoomBtn = document.getElementById('sheet-zoom-btn');
  const sheetNextBtn = document.getElementById('sheet-next-btn');

  const dockStepTitle = document.getElementById('dock-step-title');
  const btnFollowRoute = document.getElementById('btn-follow-route');
  const btnPrevStep = document.getElementById('btn-prev-step');
  const btnNextStep = document.getElementById('btn-next-step');
  const btnPlayRoute = document.getElementById('btn-play-route');
  const routeScrubber = document.getElementById('route-scrubber');
  const scrubberDots = document.getElementById('scrubber-dots');

  let weatherCache = { montblanc: initialLiveWeather };
  let computedStops = {};
  let weatherMode = 'live';
  let snowMultiplier = 1.0;
  let currentMood = 'day';
  let followRoute = true;
  let simProgress = 0.0;
  let isPlaying = false;
  let playRaf = null;
  let lastPlayTime = performance.now();
  let activeLandmark = null;

  const getActiveWeatherState = (sceneId) => {
    if (weatherMode !== 'live') return getWeatherPreset(weatherMode);
    return weatherCache[sceneId] || initialLiveWeather;
  };

  const closeAllPopovers = () => {
    allPopovers.forEach((p) => p.classList.add('hidden'));
    [btnMountain, btnTemp, btnSnow, btnWind, btnWeather, btnPlan].forEach((b) => b.classList.remove('open'));
  };

  const togglePopover = (popEl, triggerBtn) => {
    const wasHidden = popEl.classList.contains('hidden');
    closeAllPopovers();
    if (wasHidden) {
      popEl.classList.remove('hidden');
      triggerBtn.classList.add('open');
    }
  };

  const renderWeatherUI = () => {
    const sceneId = viewer.currentSceneId || 'montblanc';
    const wState = getActiveWeatherState(sceneId);
    const liveW = weatherCache[sceneId] || initialLiveWeather;
    const cfg = SCENES[sceneId];
    const peakElev = cfg.peakElev;

    const topData = interpolateAtElevation(wState, peakElev, snowMultiplier);
    valTemp.textContent = `${Math.round(topData.temp)}°`;
    valSnow.innerHTML = `${topData.snowCm}<span class="metric-unit-snow"> cm</span>`;
    valWind.innerHTML = `${Math.round(topData.wind)}<span class="metric-unit-wind"> km/u</span>`;
    valCloud.textContent = `${wState.cloudCover}%`;

    const tagLabel = weatherMode === 'live' ? `Live · ${wState.updatedAt}` : wState.label;
    tempSourceTag.textContent = tagLabel;
    snowSourceTag.textContent = tagLabel;
    windCondTag.textContent = weatherCodeToLabel(wState.weatherCode);
    weatherLiveTag.textContent = weatherCodeToLabel(wState.weatherCode);
    badgeLiveCond.textContent = weatherCodeToLabel(liveW.weatherCode);

    document.querySelectorAll('#weather-presets .pop-row').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.wmode === weatherMode);
    });

    const pts = [...wState.points].sort((a, b) => b.elev - a.elev);
    tempRowsEl.innerHTML = pts
      .map(
        (p) => `
      <div class="stat-row">
        <div><span class="stat-name">${p.name}</span><span class="stat-elev">${p.elev}m</span></div>
        <span class="stat-val">${p.temp.toFixed(1)} °C</span>
      </div>`
      )
      .join('');

    freezingNoteEl.textContent = `Vorstgrens (0°C): ~${wState.freezingLevel.toLocaleString('nl-BE')} m · Doel VO₂max 55 → ~37,5 op top`;

    snowRowsEl.innerHTML = pts
      .map(
        (p) => `
      <div class="stat-row">
        <div><span class="stat-name">${p.name}</span><span class="stat-elev">${p.elev}m</span></div>
        <span class="stat-val">${Math.round(p.snowCm * snowMultiplier)} cm</span>
      </div>`
      )
      .join('');

    windRowsEl.innerHTML = pts
      .slice(0, 3)
      .map(
        (p) => `
      <div class="stat-row">
        <div><span class="stat-name">${p.name}</span><span class="stat-elev">${windDegToCompass(p.dir)}</span></div>
        <span class="stat-val">${p.wind} km/u (stoten ${p.gusts}) · gevoels ${Math.round(p.apparent)}°</span>
      </div>`
      )
      .join('');

    weatherSummaryRows.innerHTML = `
      <div class="stat-row"><span class="stat-name">Bewolking</span><span class="stat-val">${wState.cloudCover}%</span></div>
      <div class="stat-row"><span class="stat-name">Zicht op hoogte</span><span class="stat-val">${(wState.visibilityM / 1000).toFixed(1)} km</span></div>
      <div class="stat-row"><span class="stat-name">Neerslag / Sneeuwval</span><span class="stat-val">${wState.snowfall} cm/u</span></div>
    `;

    viewer.setSnowDepths(getShaderSnowUniforms(wState, snowMultiplier));
    viewer.setWeatherState(wState);

    if (activeLandmark && !hutSheet.classList.contains('hidden')) {
      renderHutSheetWeather(activeLandmark);
    }
  };

  const renderHutSheetWeather = (lm) => {
    const sceneId = viewer.currentSceneId || 'montblanc';
    const wState = getActiveWeatherState(sceneId);
    const localW = interpolateAtElevation(wState, lm.elev, snowMultiplier);
    const o2Pct = Math.round(Math.exp(-lm.elev / 8400) * 100);
    sheetLiveStrip.innerHTML = `
      <span class="live-chip">${ICONS.mountain} ${lm.elev.toLocaleString('nl-BE')} m</span>
      <span class="live-chip">${ICONS.thermometer} ${localW.temp.toFixed(1)} °C</span>
      <span class="live-chip">${ICONS.snowflake} ${localW.snowCm} cm</span>
      <span class="live-chip">${ICONS.wind} ${localW.wind} km/u</span>
      <span class="live-chip">O₂ ${o2Pct}%</span>
    `;
  };

  const openHutSheet = (lm) => {
    activeLandmark = lm;
    closeAllPopovers();
    sheetBadge.textContent = lm.badge || 'Waypoint';
    sheetTitle.textContent = lm.name;
    renderHutSheetWeather(lm);
    sheetDesc.textContent = lm.desc;
    sheetTips.innerHTML = `
      <div class="sheet-tip-box"><span class="tip-head">${ICONS.calendar} Planning:</span>${lm.bookingTip}</div>
      <div class="sheet-tip-box warn"><span class="tip-head">${ICONS.alert} Veiligheid:</span>${lm.safetyNote}</div>
    `;
    hutSheet.classList.remove('hidden');
    labelsLayer.classList.add('mobile-sheet-open');

    const stops = computedStops[viewer.currentSceneId] || [];
    const match = stops.find((s) => s.id === lm.id);
    if (match) {
      simProgress = match.t;
      routeScrubber.value = Math.round(simProgress * 1000);
      dockStepTitle.textContent = match.label;
      viewer.setSimulationProgress(simProgress, false);
    }
  };

  const viewer = new AlpineViewer({
    container: document.getElementById('canvas-container'),
    labelsContainer: labelsLayer,
    demPack,
    realRoutes,
    scenesConfig: SCENES,
    onLandmarkSelect: (lm) => openHutSheet(lm),
    onCanvasTap: () => closeAllPopovers(),
  });

  const buildStopsForScene = (sceneId) => {
    if (computedStops[sceneId]) return computedStops[sceneId];
    const defs = ROUTE_STOP_DEFS[sceneId] || [];
    const lms = SCENES[sceneId].landmarks;
    computedStops[sceneId] = defs.map((d) => {
      const lm = lms.find((l) => l.id === d.id);
      const t = lm ? viewer.findProgressForLandmark(lm) : 0;
      return { ...d, t };
    });
    return computedStops[sceneId];
  };

  const renderScrubberDots = (sceneId) => {
    const stops = buildStopsForScene(sceneId);
    scrubberDots.innerHTML = stops
      .map((s) => `<span class="scrubber-dot" style="left:${(s.t * 100).toFixed(1)}%"></span>`)
      .join('');
    if (stops.length > 0) {
      dockStepTitle.textContent = stops[0].label;
    }
  };

  const updateDockLabelAtProgress = (t) => {
    const stops = computedStops[viewer.currentSceneId] || [];
    if (stops.length === 0) return;
    let nearest = stops[0];
    let bestD = Infinity;
    for (const s of stops) {
      const d = Math.abs(s.t - t);
      if (d < bestD) {
        bestD = d;
        nearest = s;
      }
    }
    const sample = viewer.setSimulationProgress(t, followRoute);
    const liveElev = sample ? `${Math.round(sample.elev).toLocaleString('nl-BE')} m` : '';
    dockStepTitle.textContent = bestD < 0.055 ? nearest.label : `Op route · ${liveElev}`;
  };

  const switchScene = async (sceneId, immediateCam = false) => {
    const cfg = SCENES[sceneId];
    activeMountainLabel.textContent = cfg.name.split(' (')[0].replace(' Massief', '');
    activeMountainElev.textContent = `${cfg.peakElev.toLocaleString('nl-BE')}m`;

    document.querySelectorAll('#mountain-options .pop-row').forEach((r) => {
      r.classList.toggle('active', r.dataset.scene === sceneId);
    });

    viewer.setScene(sceneId, immediateCam);
    viewer.highlightRoute(null);
    hutSheet.classList.add('hidden');
    labelsLayer.classList.remove('mobile-sheet-open');
    simProgress = 0;
    routeScrubber.value = 0;
    renderScrubberDots(sceneId);

    if (!weatherCache[sceneId]) {
      weatherCache[sceneId] = await fetchLiveWeather(sceneId);
    }
    renderWeatherUI();
  };

  const setMood = (mood) => {
    currentMood = mood;
    appEl.dataset.theme = mood;
    viewer.setMood(mood);
    icoMood.innerHTML = mood === 'day' ? ICONS.sun : mood === 'alpenglow' ? ICONS.sunset : ICONS.moon;
  };

  btnMountain.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover(popMountain, btnMountain);
  });
  btnTemp.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover(popTemp, btnTemp);
  });
  btnSnow.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover(popSnow, btnSnow);
  });
  btnWind.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover(popWind, btnWind);
  });
  btnWeather.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover(popWeather, btnWeather);
  });
  btnPlan.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover(popPlan, btnPlan);
  });

  btnMood.addEventListener('click', () => {
    const order = ['day', 'alpenglow', 'night'];
    const next = order[(order.indexOf(currentMood) + 1) % order.length];
    setMood(next);
  });

  document.getElementById('mountain-options').addEventListener('click', (e) => {
    const row = e.target.closest('.pop-row');
    if (!row) return;
    closeAllPopovers();
    switchScene(row.dataset.scene);
  });

  document.getElementById('weather-presets').addEventListener('click', (e) => {
    const row = e.target.closest('.pop-row');
    if (!row) return;
    weatherMode = row.dataset.wmode;
    snowMultiplier = 1.0;
    snowSlider.value = 100;
    snowMultLabel.textContent = '100%';
    renderWeatherUI();
  });

  btnToggleContours.addEventListener('click', () => {
    const next = !btnToggleContours.classList.contains('active');
    btnToggleContours.classList.toggle('active', next);
    viewer.setShowContours(next);
  });

  btnResetView.addEventListener('click', () => {
    closeAllPopovers();
    viewer.highlightRoute(null);
    viewer.clearActivePin();
    hutSheet.classList.add('hidden');
    labelsLayer.classList.remove('mobile-sheet-open');
    viewer.resetCamera();
  });

  snowSlider.addEventListener('input', () => {
    snowMultiplier = Number(snowSlider.value) / 100;
    snowMultLabel.textContent = `${snowSlider.value}%`;
    renderWeatherUI();
  });

  for (const day of TRIP_DAYS) {
    const item = document.createElement('button');
    item.className = 'plan-pop-item';
    item.dataset.dayId = day.id;
    item.innerHTML = `<span class="plan-pop-date">${day.dateLabel}</span><span class="plan-pop-title">${day.title}</span>`;
    item.addEventListener('click', async () => {
      planPopList.querySelectorAll('.plan-pop-item').forEach((el) => el.classList.remove('active'));
      item.classList.add('active');
      closeAllPopovers();

      if (viewer.currentSceneId !== day.sceneId) {
        await switchScene(day.sceneId);
      }
      setMood(day.mood || 'day');
      viewer.highlightRoute(day.routeId);
      if (day.landmarkId) {
        viewer.selectLandmark(day.landmarkId, true, 0.9);
      } else {
        viewer.resetCamera();
      }
    });
    planPopList.appendChild(item);
  }

  sheetClose.addEventListener('click', () => {
    hutSheet.classList.add('hidden');
    labelsLayer.classList.remove('mobile-sheet-open');
    viewer.clearActivePin();
  });

  sheetZoomBtn.addEventListener('click', () => {
    if (activeLandmark) {
      viewer.selectLandmark(activeLandmark.id, true, 0.52);
    }
  });

  const stepAlongStops = (dir) => {
    const stops = computedStops[viewer.currentSceneId] || [];
    if (stops.length === 0) return;

    let curIdx = 0;
    if (activeLandmark) {
      const idx = stops.findIndex((s) => s.id === activeLandmark.id);
      if (idx !== -1) curIdx = idx;
      else {
        curIdx = stops.reduce((best, s, i) => (Math.abs(s.t - simProgress) < Math.abs(stops[best].t - simProgress) ? i : best), 0);
      }
    } else {
      curIdx = stops.reduce((best, s, i) => (Math.abs(s.t - simProgress) < Math.abs(stops[best].t - simProgress) ? i : best), 0);
    }

    const nextIdx = Math.max(0, Math.min(stops.length - 1, curIdx + dir));
    const targetStop = stops[nextIdx];
    simProgress = targetStop.t;
    routeScrubber.value = Math.round(simProgress * 1000);
    dockStepTitle.textContent = targetStop.label;
    viewer.setSimulationProgress(simProgress, false);
    viewer.selectLandmark(targetStop.id, true, 0.95);
  };

  sheetNextBtn.addEventListener('click', () => stepAlongStops(1));
  btnPrevStep.addEventListener('click', () => stepAlongStops(-1));
  btnNextStep.addEventListener('click', () => stepAlongStops(1));

  btnFollowRoute.addEventListener('click', () => {
    followRoute = !followRoute;
    btnFollowRoute.classList.toggle('active', followRoute);
  });

  routeScrubber.addEventListener('input', () => {
    simProgress = Number(routeScrubber.value) / 1000;
    updateDockLabelAtProgress(simProgress);
  });

  const stepPlay = (now) => {
    if (!isPlaying) return;
    const dt = Math.min(0.05, (now - lastPlayTime) / 1000);
    lastPlayTime = now;
    simProgress += dt * 0.045;
    if (simProgress >= 1) simProgress = 0;
    routeScrubber.value = Math.round(simProgress * 1000);
    updateDockLabelAtProgress(simProgress);
    playRaf = requestAnimationFrame(stepPlay);
  };

  btnPlayRoute.addEventListener('click', () => {
    isPlaying = !isPlaying;
    btnPlayRoute.classList.toggle('playing', isPlaying);
    btnPlayRoute.innerHTML = isPlaying ? ICONS.pause : ICONS.play;
    if (isPlaying) {
      lastPlayTime = performance.now();
      playRaf = requestAnimationFrame(stepPlay);
    } else if (playRaf) {
      cancelAnimationFrame(playRaf);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllPopovers();
      hutSheet.classList.add('hidden');
      labelsLayer.classList.remove('mobile-sheet-open');
      viewer.clearActivePin();
    } else if (e.key === 'ArrowRight') {
      stepAlongStops(1);
    } else if (e.key === 'ArrowLeft') {
      stepAlongStops(-1);
    } else if (e.key === ' ') {
      e.preventDefault();
      btnPlayRoute.click();
    }
  });

  await switchScene('montblanc', true);
  setMood('day');

  loadingVeil.classList.add('fade-out');
  setTimeout(() => loadingVeil.remove(), 350);
}

bootstrap().catch((err) => {
  console.error('Boot error:', err);
  const veil = document.getElementById('loading-veil');
  if (veil) {
    veil.innerHTML = `<div class="loading-pill glass-card">Fout bij laden: ${err.message}</div>`;
  }
});
