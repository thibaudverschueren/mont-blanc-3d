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

function formatHoursMin(totalMin) {
  const m = Math.max(0, Math.round(totalMin));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}u ${String(rem).padStart(2, '0')}m`;
}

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
  document.getElementById('btn-follow-route').innerHTML = ICONS.camera;
  document.getElementById('btn-play-route').innerHTML = ICONS.play;
  document.getElementById('gear-title').innerHTML = `${ICONS.backpack}<span>Uitrusting op deze sectie</span>`;

  const demPromise = fetch('./data/dem-pack.json').then((r) => r.json());
  const routesPromise = fetch('./data/real-routes.json').then((r) => r.json()).catch(() => ({}));
  const liveWeatherPromise = fetchLiveWeather('montblanc');
  const [demPack, realRoutes, initialLiveWeather] = await Promise.all([demPromise, routesPromise, liveWeatherPromise]);

  const appEl = document.getElementById('app');
  const loadingVeil = document.getElementById('loading-veil');
  const labelsLayer = document.getElementById('labels-layer');

  const btnMountain = document.getElementById('btn-mountain');
  const activeMountainLabel = document.getElementById('active-mountain-label');
  const activeRouteChip = document.getElementById('active-route-chip');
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
  const sheetGrade = document.getElementById('sheet-grade');
  const sheetTitle = document.getElementById('sheet-title');
  const sheetLegSub = document.getElementById('sheet-leg-sub');
  const sheetBento = document.getElementById('sheet-bento');
  const sheetTabs = document.getElementById('sheet-tabs');
  const sheetTabOverview = document.getElementById('sheet-tab-overview');
  const sheetTabLogistics = document.getElementById('sheet-tab-logistics');
  const sheetDesc = document.getElementById('sheet-desc');
  const sheetTerrainRow = document.getElementById('sheet-terrain-row');
  const sheetGearChips = document.getElementById('sheet-gear-chips');
  const sheetSafetyBox = document.getElementById('sheet-safety-box');
  const sheetLogisticsList = document.getElementById('sheet-logistics-list');
  const sheetZoomBtn = document.getElementById('sheet-zoom-btn');
  const sheetNextBtn = document.getElementById('sheet-next-btn');

  const dockPhaseBadge = document.getElementById('dock-phase-badge');
  const dockStepTitle = document.getElementById('dock-step-title');
  const dockWalkTime = document.getElementById('dock-walk-time');
  const btnFollowRoute = document.getElementById('btn-follow-route');
  const btnPrevStep = document.getElementById('btn-prev-step');
  const btnNextStep = document.getElementById('btn-next-step');
  const btnPlayRoute = document.getElementById('btn-play-route');
  const routeScrubber = document.getElementById('route-scrubber');
  const scrubberDots = document.getElementById('scrubber-dots');

  const simOverlay = document.getElementById('sim-overlay');
  const simOvIco = document.getElementById('sim-ov-ico');
  const simOvBadge = document.getElementById('sim-ov-badge');
  const simOvTitle = document.getElementById('sim-ov-title');
  const simOvElev = document.getElementById('sim-ov-elev');
  const simOvLeftLbl = document.getElementById('sim-ov-left-lbl');
  const simOvLeftVal = document.getElementById('sim-ov-left-val');
  const simOvRightLbl = document.getElementById('sim-ov-right-lbl');
  const simOvRightVal = document.getElementById('sim-ov-right-val');
  const simOvNote = document.getElementById('sim-ov-note');
  const simOvBarFill = document.getElementById('sim-ov-bar-fill');
  const simOvResume = document.getElementById('sim-ov-resume');
  const simOvHold = document.getElementById('sim-ov-hold');

  let weatherCache = { montblanc: initialLiveWeather };
  let computedStops = {};
  let computedEvents = {};
  let weatherMode = 'live';
  let snowMultiplier = 1.0;
  let currentMood = 'day';
  let followRoute = true;
  let simProgress = 0.0;
  let isPlaying = false;
  let playRaf = null;
  let lastPlayTime = performance.now();
  let activeLandmark = null;
  let activeRouteProfileId = 'gouter';
  let activeSheetTab = 'overview';
  let triggeredEventKeys = new Set();
  let pausedOverlayState = null; // { ev, elapsed, duration }
  let liveSimClockText = null;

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
    const hi = lm.hikerInfo || {};

    sheetBento.innerHTML = `
      <div class="bento-tile">
        <span class="bento-k">${ICONS.arrowUp} Heen</span>
        <span class="bento-v">${hi.ascentTime || '--'}</span>
        <span class="bento-s">${hi.vertChange || `${lm.elev} m`}</span>
      </div>
      <div class="bento-tile">
        <span class="bento-k">${ICONS.arrowDown} Terug</span>
        <span class="bento-v">${hi.descentTime || '--'}</span>
        <span class="bento-s">${hi.distance || '--'}</span>
      </div>
      <div class="bento-tile">
        <span class="bento-k">${ICONS.thermometer} Live Weer</span>
        <span class="bento-v">${localW.temp.toFixed(1)} °C</span>
        <span class="bento-s">Wind ${localW.wind} km/u (${windDegToCompass(localW.dir)})</span>
      </div>
      <div class="bento-tile">
        <span class="bento-k">${ICONS.snowflake} Sneeuw &amp; O₂</span>
        <span class="bento-v">${localW.snowCm} cm</span>
        <span class="bento-s">Hoogte ${lm.elev.toLocaleString('nl-BE')}m · O₂ ${o2Pct}%</span>
      </div>
    `;
  };

  const switchSheetTab = (tabName) => {
    activeSheetTab = tabName;
    sheetTabs.querySelectorAll('.seg-btn').forEach((btn) => {
      const isAct = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    });
    sheetTabOverview.classList.toggle('hidden', tabName !== 'overview');
    sheetTabLogistics.classList.toggle('hidden', tabName !== 'logistics');
  };

  const openHutSheet = (lm) => {
    activeLandmark = lm;
    closeAllPopovers();
    const hi = lm.hikerInfo || {};

    sheetBadge.textContent = lm.badge || 'Waypoint';
    sheetGrade.textContent = hi.grade || `${lm.elev} m`;
    sheetTitle.textContent = lm.name;
    sheetLegSub.textContent = hi.legFrom ? `${hi.legFrom} · ${hi.distance || ''}` : `${lm.elev.toLocaleString('nl-BE')} m`;

    renderHutSheetWeather(lm);
    sheetDesc.textContent = lm.desc;
    sheetTerrainRow.innerHTML = `<strong>Terrein:</strong> ${hi.terrain || 'Alpinistisch bergterrein.'}`;
    sheetGearChips.innerHTML = (hi.gear || []).map((g) => `<span class="gear-chip">${g}</span>`).join('');
    sheetSafetyBox.innerHTML = `<span class="tip-head">${ICONS.alert} Veiligheid:</span>${lm.safetyNote}`;

    sheetLogisticsList.innerHTML = `
      <div class="log-card">
        <div class="log-head">${ICONS.droplet} Water &amp; Hutvoorzieningen</div>
        <div>${hi.provisions || 'Zelfvoorzienend; neem voldoende water mee.'}</div>
      </div>
      <div class="log-card">
        <div class="log-head">${ICONS.clock} Timing &amp; Cut-off</div>
        <div>${hi.timing || 'Plan vroege start bij vrieskou.'}</div>
      </div>
      <div class="log-card">
        <div class="log-head">${ICONS.calendar} Boeking &amp; Logistiek</div>
        <div>${lm.bookingTip || '--'}</div>
      </div>
      <div class="log-card">
        <div class="log-head">${ICONS.phone} Nood &amp; Bereik</div>
        <div>${hi.emergency || 'Noodnummer Europa: 112 (PGHM).'}</div>
      </div>
    `;

    switchSheetTab(activeSheetTab);
    hutSheet.classList.remove('hidden');
    labelsLayer.classList.add('mobile-sheet-open');

    const key = getStopCacheKey();
    const stops = computedStops[key] || [];
    const currentPhase = simProgress >= 0.5 ? 'terug' : 'heen';
    const match = stops.find((s) => s.id === lm.id && s.phase === currentPhase) || stops.find((s) => s.id === lm.id);
    if (match) {
      simProgress = match.t;
      routeScrubber.value = Math.round(simProgress * 1000);
      const res = viewer.setSimulationProgress(simProgress, false);
      updateDockReadout(simProgress, res, match.label);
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

  const getStopCacheKey = (sceneId = viewer.currentSceneId, routeProfileId = activeRouteProfileId) =>
    sceneId === 'montblanc' ? `${sceneId}:${routeProfileId}` : sceneId;

  const buildStopsForCurrent = (sceneId, routeProfileId) => {
    const key = getStopCacheKey(sceneId, routeProfileId);
    if (computedStops[key]) return computedStops[key];

    const cfg = SCENES[sceneId];
    const stopDefs =
      sceneId === 'montblanc' && cfg.routeProfiles?.[routeProfileId]?.stops
        ? cfg.routeProfiles[routeProfileId].stops
        : cfg.stops || [];

    const lms = cfg.landmarks;
    computedStops[key] = stopDefs.map((d) => {
      const lm = lms.find((l) => l.id === d.id);
      const t = lm ? viewer.findProgressForLandmark(lm, d.phase || 'heen') : 0;
      return { ...d, t };
    });
    return computedStops[key];
  };

  const updateDockReadout = (t, sampleRes, explicitLabel = null) => {
    const key = getStopCacheKey();
    const stops = computedStops[key] || [];
    const isReturn = sampleRes ? sampleRes.phase === 'terug' : t >= 0.5;

    dockPhaseBadge.textContent = isReturn ? 'TERUG' : 'HEEN';
    dockPhaseBadge.className = `phase-pill ${isReturn ? 'terug' : 'heen'}`;

    let nearest = stops[0];
    let bestD = Infinity;
    for (const s of stops) {
      const d = Math.abs(s.t - t);
      if (d < bestD) {
        bestD = d;
        nearest = s;
      }
    }

    const liveElev = sampleRes ? `${Math.round(sampleRes.elev).toLocaleString('nl-BE')} m` : '';
    const clk = liveSimClockText ? `${liveSimClockText} · ` : '';
    if (explicitLabel) {
      dockStepTitle.textContent = explicitLabel;
    } else if (nearest && bestD < 0.036) {
      dockStepTitle.textContent = nearest.label;
    } else {
      dockStepTitle.textContent = `${clk}${isReturn ? 'Afdaling' : 'Klim'} · ${liveElev}`;
    }

    if (sampleRes) {
      const cumStr = formatHoursMin(sampleRes.cumWalkMin);
      const transitLabel = sampleRes.kind === 'rail' ? 'Trein' : sampleRes.kind === 'cablecar' ? 'Lift' : 'Etappe';
      const legElapsed = formatHoursMin(sampleRes.stageElapsedMin);
      dockWalkTime.innerHTML = sampleRes.isTransit
        ? `${ICONS.clock}<span>${transitLabel} ${legElapsed} · Loop ${cumStr}</span>`
        : `${ICONS.clock}<span>Loop ${cumStr} · Etappe ${legElapsed}</span>`;
    }
  };

  const buildEventsForCurrent = (sceneId, routeProfileId) => {
    const key = getStopCacheKey(sceneId, routeProfileId);
    if (computedEvents[key]) return computedEvents[key];
    const cfg = SCENES[sceneId];
    const rawEvents =
      sceneId === 'montblanc' && cfg.routeProfiles?.[routeProfileId]?.simEvents
        ? cfg.routeProfiles[routeProfileId].simEvents
        : cfg.simEvents || [];
    const lms = cfg.landmarks;
    computedEvents[key] = rawEvents.map((ev, idx) => {
      const lm = lms.find((l) => l.id === ev.id);
      const t = lm ? viewer.findProgressForLandmark(lm, ev.phase || 'heen') : 0;
      return { ...ev, key: `${key}:${ev.id}:${ev.phase}:${idx}`, lm, t };
    });
    return computedEvents[key];
  };

  const dismissSimOverlay = () => {
    pausedOverlayState = null;
    simOverlay.classList.add('hidden');
    viewer.setCinemaOrbit(null);
  };

  const showSimOverlay = (ev) => {
    pausedOverlayState = { ev, elapsed: 0, duration: ev.pauseSec || 4.8 };
    const isSleep = ev.type === 'sleep';
    const isFinish = ev.type === 'finish';
    simOvIco.innerHTML = isSleep ? ICONS.moon : isFinish ? ICONS.compass : ICONS.mountain;
    simOvBadge.textContent = ev.badge || 'EXPEDITIE PAUZE';
    simOvTitle.textContent = ev.title || '';
    simOvElev.textContent = ev.elevText || '';
    simOvLeftLbl.textContent = ev.leftLabel || 'OPSTAAN';
    simOvLeftVal.textContent = ev.wakeTime || '--';
    simOvRightLbl.textContent = ev.rightLabel || 'VERTREK';
    simOvRightVal.textContent = ev.departTime || '--';
    simOvNote.textContent = ev.note || '';
    simOvBarFill.style.width = '0%';
    simOvResume.textContent = isFinish ? 'Opnieuw starten' : 'Nu vertrekken';
    simOvHold.style.display = isFinish ? 'none' : '';
    simOverlay.classList.remove('hidden');

    if (ev.nextMood) setMood(ev.nextMood);
    if (ev.departTime && isSleep) {
      liveSimClockText = `Vertrek ${ev.departTime}`;
    } else if (ev.clockText) {
      liveSimClockText = ev.clockText;
    } else {
      liveSimClockText = null;
    }
    if (ev.lm && !isFinish) {
      viewer.setCinemaOrbit(ev.lm);
    }
  };

  const renderScrubberDots = (sceneId, routeProfileId) => {
    const stops = buildStopsForCurrent(sceneId, routeProfileId);
    buildEventsForCurrent(sceneId, routeProfileId);
    scrubberDots.innerHTML = stops
      .map((s) => `<span class="scrubber-dot" style="left:${(s.t * 100).toFixed(1)}%"></span>`)
      .join('');
    if (stops.length > 0) {
      const initialRes = viewer.setSimulationProgress(0, false);
      updateDockReadout(0, initialRes, stops[0].label);
    }
  };

  const updateDockAtProgress = (t) => {
    const sampleRes = viewer.setSimulationProgress(t, followRoute);
    updateDockReadout(t, sampleRes, null);
  };

  const switchScene = async (sceneId, immediateCam = false, routeProfileId = null) => {
    const cfg = SCENES[sceneId];
    const resolvedRouteId = sceneId === 'montblanc' ? (routeProfileId || cfg.defaultRouteProfile || 'gouter') : null;
    if (resolvedRouteId) activeRouteProfileId = resolvedRouteId;

    activeMountainLabel.textContent = cfg.name.split(' (')[0].replace(' Massief', '');
    activeMountainElev.textContent = `${cfg.peakElev.toLocaleString('nl-BE')}m`;
    if (sceneId === 'montblanc' && cfg.routeProfiles?.[activeRouteProfileId]) {
      activeRouteChip.textContent = cfg.routeProfiles[activeRouteProfileId].shortName;
      activeRouteChip.classList.remove('hidden');
    } else {
      activeRouteChip.textContent = 'Accl.';
      activeRouteChip.classList.remove('hidden');
    }

    document.querySelectorAll('#mountain-options .pop-row').forEach((r) => {
      const matchesScene = r.dataset.scene === sceneId;
      const matchesRoute = sceneId === 'montblanc' ? r.dataset.route === activeRouteProfileId : true;
      r.classList.toggle('active', matchesScene && matchesRoute);
    });

    viewer.setScene(sceneId, immediateCam, resolvedRouteId);
    viewer.highlightRoute(null);
    hutSheet.classList.add('hidden');
    dismissSimOverlay();
    triggeredEventKeys.clear();
    liveSimClockText = null;
    labelsLayer.classList.remove('mobile-sheet-open');
    activeLandmark = null;
    simProgress = 0;
    routeScrubber.value = 0;
    renderScrubberDots(sceneId, activeRouteProfileId);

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
    switchScene(row.dataset.scene, false, row.dataset.route || null);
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

  sheetTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    switchSheetTab(btn.dataset.tab);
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

      if (viewer.currentSceneId !== day.sceneId || (day.routeProfileId && activeRouteProfileId !== day.routeProfileId)) {
        await switchScene(day.sceneId, false, day.routeProfileId || null);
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
    dismissSimOverlay();
    const stops = computedStops[getStopCacheKey()] || [];
    if (stops.length === 0) return;

    const curIdx = stops.reduce(
      (best, s, i) => (Math.abs(s.t - simProgress) < Math.abs(stops[best].t - simProgress) ? i : best),
      0
    );

    const nextIdx = Math.max(0, Math.min(stops.length - 1, curIdx + dir));
    const targetStop = stops[nextIdx];
    simProgress = targetStop.t;
    routeScrubber.value = Math.round(simProgress * 1000);
    const res = viewer.setSimulationProgress(simProgress, false);
    updateDockReadout(simProgress, res, targetStop.label);
    viewer.selectLandmark(targetStop.id, true, 0.95);
  };

  dockPhaseBadge.addEventListener('click', () => {
    dismissSimOverlay();
    // Clicking HEEN / TERUG badge jumps smoothly to Summit (start of Terug) or Start of Heen
    const jumpT = simProgress >= 0.49 ? 0.0 : 0.502;
    simProgress = jumpT;
    routeScrubber.value = Math.round(jumpT * 1000);
    const res = viewer.setSimulationProgress(jumpT, followRoute);
    updateDockReadout(jumpT, res, null);
  });

  sheetNextBtn.addEventListener('click', () => stepAlongStops(1));
  btnPrevStep.addEventListener('click', () => stepAlongStops(-1));
  btnNextStep.addEventListener('click', () => stepAlongStops(1));

  btnFollowRoute.addEventListener('click', () => {
    followRoute = !followRoute;
    btnFollowRoute.classList.toggle('active', followRoute);
  });

  routeScrubber.addEventListener('input', () => {
    dismissSimOverlay();
    liveSimClockText = null;
    simProgress = Number(routeScrubber.value) / 1000;
    const events = buildEventsForCurrent(viewer.currentSceneId, activeRouteProfileId);
    for (const ev of events) {
      if (ev.t >= simProgress) triggeredEventKeys.delete(ev.key);
      else triggeredEventKeys.add(ev.key);
    }
    updateDockAtProgress(simProgress);
  });

  const stopPlayback = () => {
    isPlaying = false;
    btnPlayRoute.classList.remove('playing');
    btnPlayRoute.innerHTML = ICONS.play;
    if (playRaf) {
      cancelAnimationFrame(playRaf);
      playRaf = null;
    }
  };

  simOvResume.addEventListener('click', () => {
    const wasFinish = pausedOverlayState?.ev?.type === 'finish';
    dismissSimOverlay();
    if (wasFinish) {
      triggeredEventKeys.clear();
      simProgress = 0;
      routeScrubber.value = 0;
      setMood('day');
      if (!isPlaying) btnPlayRoute.click();
    } else {
      viewer.setSimulationProgress(simProgress, followRoute);
      if (!isPlaying) btnPlayRoute.click();
    }
  });

  simOvHold.addEventListener('click', () => {
    pausedOverlayState = null;
    simOverlay.classList.add('hidden');
    stopPlayback();
  });

  const stepPlay = (now) => {
    if (!isPlaying) return;
    const dt = Math.min(0.05, (now - lastPlayTime) / 1000);
    lastPlayTime = now;

    if (pausedOverlayState) {
      pausedOverlayState.elapsed += dt;
      const pct = Math.min(100, (pausedOverlayState.elapsed / pausedOverlayState.duration) * 100);
      simOvBarFill.style.width = `${pct.toFixed(1)}%`;
      if (pausedOverlayState.elapsed >= pausedOverlayState.duration) {
        const wasFinish = pausedOverlayState.ev.type === 'finish';
        dismissSimOverlay();
        if (wasFinish) {
          stopPlayback();
          return;
        }
        // Resume cinema tracking from hut into next stage (night/dawn!)
        viewer.setSimulationProgress(simProgress, followRoute);
      }
      playRaf = requestAnimationFrame(stepPlay);
      return;
    }

    const prevProgress = simProgress;
    simProgress += dt * 0.021;
    if (simProgress >= 1) {
      simProgress = 1;
    }

    // Check realistic mountain sleep/summit/lighting milestones
    const events = buildEventsForCurrent(viewer.currentSceneId, activeRouteProfileId);
    for (const ev of events) {
      if (!triggeredEventKeys.has(ev.key) && prevProgress <= ev.t && simProgress >= ev.t) {
        triggeredEventKeys.add(ev.key);
        if (ev.type === 'mood') {
          if (ev.nextMood) setMood(ev.nextMood);
          if (ev.clockText) liveSimClockText = ev.clockText;
        } else {
          simProgress = ev.t;
          routeScrubber.value = Math.round(simProgress * 1000);
          updateDockAtProgress(simProgress);
          showSimOverlay(ev);
          playRaf = requestAnimationFrame(stepPlay);
          return;
        }
      }
    }

    routeScrubber.value = Math.round(simProgress * 1000);
    updateDockAtProgress(simProgress);

    if (simProgress >= 1) {
      stopPlayback();
      return;
    }
    playRaf = requestAnimationFrame(stepPlay);
  };

  btnPlayRoute.addEventListener('click', () => {
    if (isPlaying) {
      dismissSimOverlay();
      stopPlayback();
      return;
    }
    if (simProgress >= 0.995) {
      simProgress = 0;
      routeScrubber.value = 0;
      triggeredEventKeys.clear();
      setMood('day');
    }
    isPlaying = true;
    btnPlayRoute.classList.add('playing');
    btnPlayRoute.innerHTML = ICONS.pause;
    lastPlayTime = performance.now();
    playRaf = requestAnimationFrame(stepPlay);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      dismissSimOverlay();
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

  await switchScene('montblanc', true, 'gouter');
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
