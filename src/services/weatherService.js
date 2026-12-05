/**
 * Live sneeuwhoogte- & bergweerservice via Open-Meteo (incl. bewolking, zicht,
 * sneeuwval, windvector en vorstgrens), plus simulatie-presets (Juli, Sneeuwstorm, Whiteout).
 */

const SCENE_WEATHER_STATIONS = {
  montblanc: {
    lats: [45.8329, 45.8511, 45.8549, 45.9237],
    lons: [6.86395, 6.8301, 6.8175, 6.8694],
    elevs: [4806, 3835, 3167, 1035],
    names: ['Top Mont Blanc', 'Refuge du Goûter', 'Refuge de Tête Rousse', 'Chamonix Dal'],
  },
  granparadiso: {
    lats: [45.51681, 45.515, 45.5127, 45.5268],
    lons: [7.26815, 7.25, 7.2296, 7.2009],
    elevs: [4061, 3450, 2735, 1960],
    names: ['Top Gran Paradiso', 'Gletsjer', 'Rif. Vittorio Emanuele II', 'Pont Dal'],
  },
  aiguilledutour: {
    lats: [45.99456, 45.9965, 45.9987, 46.0085],
    lons: [7.01151, 7.001, 6.9894, 6.952],
    elevs: [3540, 3050, 2707, 1460],
    names: ['Top Aiguille du Tour', 'Glacier du Tour', 'Refuge Albert 1er', 'Le Tour Dal'],
  },
};

const WEATHER_LABELS = {
  0: 'Helder',
  1: 'Licht bewolkt',
  2: 'Half bewolkt',
  3: 'Zwaar bewolkt',
  45: 'Mist / Whiteout',
  48: 'Rijpmist',
  51: 'Lichte motregen',
  61: 'Lichte regen',
  71: 'Lichte sneeuw',
  73: 'Sneeuwval',
  75: 'Sneeuwstorm',
  77: 'Stuifsneeuw',
  85: 'Sneeuwbuien',
  86: 'Felle sneeuwstorm',
  95: 'Onweer',
};

export function weatherCodeToLabel(code) {
  return WEATHER_LABELS[code] || 'Alpenweer';
}

export function windDegToCompass(deg) {
  const dirs = ['N', 'NO', 'O', 'ZO', 'Z', 'ZW', 'W', 'NW'];
  return dirs[Math.round(((deg % 360) / 45)) % 8];
}

export function getWeatherPreset(mode) {
  if (mode === 'july') {
    return {
      mode: 'july',
      label: 'Juli 2027 · Helder',
      updatedAt: 'Zomerreferentie (17–25 jul)',
      freezingLevel: 3450,
      weatherCode: 1,
      cloudCover: 14,
      cloudLow: 5,
      cloudMid: 10,
      snowfall: 0,
      precipitation: 0,
      visibilityM: 28000,
      windSpeedTop: 22,
      windDirDeg: 265,
      isDay: 1,
      points: [
        { elev: 1035, name: 'Chamonix Dal', temp: 19.5, apparent: 19.5, wind: 8, gusts: 14, dir: 240, snowCm: 0 },
        { elev: 2372, name: "Nid d'Aigle", temp: 9.2, apparent: 7.4, wind: 14, gusts: 24, dir: 250, snowCm: 0 },
        { elev: 3167, name: 'Tête Rousse', temp: 2.1, apparent: -1.8, wind: 18, gusts: 30, dir: 260, snowCm: 35 },
        { elev: 3835, name: 'Goûter', temp: -3.2, apparent: -8.9, wind: 22, gusts: 38, dir: 265, snowCm: 140 },
        { elev: 4806, name: 'Top Mont Blanc', temp: -10.4, apparent: -17.8, wind: 22, gusts: 42, dir: 265, snowCm: 240 },
      ],
    };
  }

  if (mode === 'storm') {
    return {
      mode: 'storm',
      label: 'Sneeuwstorm (Simulatie)',
      updatedAt: 'Stormsimulatie',
      freezingLevel: 1550,
      weatherCode: 75,
      cloudCover: 94,
      cloudLow: 70,
      cloudMid: 92,
      snowfall: 3.8,
      precipitation: 4.0,
      visibilityM: 1600,
      windSpeedTop: 68,
      windDirDeg: 235,
      isDay: 1,
      points: [
        { elev: 1035, name: 'Chamonix Dal', temp: 1.2, apparent: -4.0, wind: 22, gusts: 45, dir: 235, snowCm: 28 },
        { elev: 2372, name: "Nid d'Aigle", temp: -6.8, apparent: -14.5, wind: 36, gusts: 62, dir: 235, snowCm: 115 },
        { elev: 3167, name: 'Tête Rousse', temp: -11.4, apparent: -21.0, wind: 46, gusts: 78, dir: 235, snowCm: 210 },
        { elev: 3835, name: 'Goûter', temp: -15.8, apparent: -27.2, wind: 56, gusts: 92, dir: 235, snowCm: 340 },
        { elev: 4806, name: 'Top Mont Blanc', temp: -21.5, apparent: -35.4, wind: 68, gusts: 110, dir: 235, snowCm: 410 },
      ],
    };
  }

  if (mode === 'whiteout') {
    return {
      mode: 'whiteout',
      label: 'Whiteout / Mist (Simulatie)',
      updatedAt: 'Whiteout-simulatie',
      freezingLevel: 2950,
      weatherCode: 45,
      cloudCover: 98,
      cloudLow: 55,
      cloudMid: 96,
      snowfall: 0.9,
      precipitation: 0.8,
      visibilityM: 650,
      windSpeedTop: 42,
      windDirDeg: 280,
      isDay: 1,
      points: [
        { elev: 1035, name: 'Chamonix Dal', temp: 9.0, apparent: 7.5, wind: 12, gusts: 20, dir: 280, snowCm: 0 },
        { elev: 2372, name: "Nid d'Aigle", temp: 1.8, apparent: -2.0, wind: 20, gusts: 34, dir: 280, snowCm: 18 },
        { elev: 3167, name: 'Tête Rousse', temp: -3.0, apparent: -8.8, wind: 28, gusts: 46, dir: 280, snowCm: 80 },
        { elev: 3835, name: 'Goûter', temp: -7.2, apparent: -14.9, wind: 35, gusts: 58, dir: 280, snowCm: 210 },
        { elev: 4806, name: 'Top Mont Blanc', temp: -13.5, apparent: -23.1, wind: 42, gusts: 68, dir: 280, snowCm: 295 },
      ],
    };
  }

  // Fallback live profile
  return {
    mode: 'live',
    label: 'Nu · Live (Fallback)',
    updatedAt: 'Offline fallback',
    freezingLevel: 1950,
    weatherCode: 0,
    cloudCover: 12,
    cloudLow: 5,
    cloudMid: 10,
    snowfall: 0,
    precipitation: 0,
    visibilityM: 25000,
    windSpeedTop: 19,
    windDirDeg: 110,
    isDay: 0,
    points: [
      { elev: 1035, name: 'Chamonix Dal', temp: 4.1, apparent: 1.0, wind: 4, gusts: 5, dir: 329, snowCm: 5 },
      { elev: 2372, name: "Nid d'Aigle", temp: -2.8, apparent: -6.5, wind: 7, gusts: 14, dir: 140, snowCm: 34 },
      { elev: 3167, name: 'Tête Rousse', temp: -6.1, apparent: -10.9, wind: 8, gusts: 25, dir: 139, snowCm: 50 },
      { elev: 3835, name: 'Goûter', temp: -8.2, apparent: -14.3, wind: 16, gusts: 39, dir: 91, snowCm: 320 },
      { elev: 4806, name: 'Top Mont Blanc', temp: -14.4, apparent: -21.1, wind: 19, gusts: 41, dir: 110, snowCm: 354 },
    ],
  };
}

export async function fetchLiveWeather(sceneId = 'montblanc') {
  const st = SCENE_WEATHER_STATIONS[sceneId] || SCENE_WEATHER_STATIONS.montblanc;
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${st.lats.join(',')}` +
    `&longitude=${st.lons.join(',')}` +
    `&elevation=${st.elevs.join(',')}` +
    `&current=temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,wind_direction_10m,snow_depth,snowfall,precipitation,cloud_cover,weather_code,is_day` +
    `&hourly=freezing_level_height,visibility,cloud_cover_low,cloud_cover_mid,cloud_cover_high` +
    `&forecast_days=1&timezone=Europe%2FParis`;

  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const list = Array.isArray(json) ? json : [json];

    const pts = list
      .map((entry, idx) => {
        const c = entry.current || {};
        return {
          elev: st.elevs[idx],
          name: st.names[idx],
          temp: typeof c.temperature_2m === 'number' ? c.temperature_2m : 0,
          apparent: typeof c.apparent_temperature === 'number' ? c.apparent_temperature : 0,
          wind: Math.round(typeof c.wind_speed_10m === 'number' ? c.wind_speed_10m : 0),
          gusts: Math.round(typeof c.wind_gusts_10m === 'number' ? c.wind_gusts_10m : 0),
          dir: Math.round(typeof c.wind_direction_10m === 'number' ? c.wind_direction_10m : 0),
          snowCm: Math.round((typeof c.snow_depth === 'number' ? c.snow_depth : 0) * 100),
          weatherCode: c.weather_code ?? 0,
        };
      })
      .sort((a, b) => a.elev - b.elev);

    if (!pts.some((p) => Math.abs(p.elev - 2400) < 300)) {
      const midTemp = pts[0].temp + (pts[1].temp - pts[0].temp) * 0.6;
      const midApp = pts[0].apparent + (pts[1].apparent - pts[0].apparent) * 0.6;
      const midSnow = Math.round(pts[0].snowCm + (pts[1].snowCm - pts[0].snowCm) * 0.52);
      pts.splice(1, 0, {
        elev: 2372,
        name: "Nid d'Aigle",
        temp: Number(midTemp.toFixed(1)),
        apparent: Number(midApp.toFixed(1)),
        wind: Math.round((pts[0].wind + pts[1].wind) * 0.5),
        gusts: Math.round((pts[0].gusts + pts[1].gusts) * 0.5),
        dir: pts[1].dir,
        snowCm: midSnow,
        weatherCode: pts[0].weatherCode,
      });
    }

    const summitRaw = list[0]?.current || {};
    const hObj = list[0]?.hourly || {};
    const nowHour = new Date().getHours();
    const pickHour = (arr, def) =>
      Array.isArray(arr) && arr.length > 0 ? arr[Math.min(nowHour, arr.length - 1)] ?? def : def;

    const freezingLevel = Math.round(pickHour(hObj.freezing_level_height, 2200));
    const visibilityM = Math.round(pickHour(hObj.visibility, 24000));
    const cloudLow = Math.round(pickHour(hObj.cloud_cover_low, summitRaw.cloud_cover ?? 0));
    const cloudMid = Math.round(pickHour(hObj.cloud_cover_mid, summitRaw.cloud_cover ?? 0));
    const cloudCover = Math.round(summitRaw.cloud_cover ?? Math.max(cloudLow, cloudMid));

    return {
      mode: 'live',
      label: 'Nu · Live (Open-Meteo)',
      updatedAt: new Date().toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' }),
      freezingLevel,
      weatherCode: summitRaw.weather_code ?? 0,
      cloudCover,
      cloudLow,
      cloudMid,
      snowfall: Number((summitRaw.snowfall ?? 0).toFixed(1)),
      precipitation: Number((summitRaw.precipitation ?? 0).toFixed(1)),
      visibilityM,
      windSpeedTop: Math.round(summitRaw.wind_speed_10m ?? pts[pts.length - 1].wind),
      windDirDeg: Math.round(summitRaw.wind_direction_10m ?? pts[pts.length - 1].dir),
      isDay: summitRaw.is_day ?? 1,
      points: pts,
    };
  } catch (err) {
    console.warn('Open-Meteo fallback active:', err);
    return getWeatherPreset('live');
  }
}

export function interpolateAtElevation(weatherState, elevMeters, snowMultiplier = 1.0) {
  const pts = weatherState?.points || [];
  if (pts.length === 0) {
    return { temp: 0, apparent: 0, wind: 0, gusts: 0, dir: 0, snowCm: 0 };
  }

  const clampLerp = (a, b, f) => a + (b - a) * Math.max(0, Math.min(1, f));

  if (elevMeters <= pts[0].elev) {
    return { ...pts[0], snowCm: Math.round(pts[0].snowCm * snowMultiplier) };
  }
  const last = pts[pts.length - 1];
  if (elevMeters >= last.elev) {
    return { ...last, snowCm: Math.round(last.snowCm * snowMultiplier) };
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    if (elevMeters >= p0.elev && elevMeters <= p1.elev) {
      const f = (elevMeters - p0.elev) / Math.max(1, p1.elev - p0.elev);
      return {
        temp: Number(clampLerp(p0.temp, p1.temp, f).toFixed(1)),
        apparent: Number(clampLerp(p0.apparent, p1.apparent, f).toFixed(1)),
        wind: Math.round(clampLerp(p0.wind, p1.wind, f)),
        gusts: Math.round(clampLerp(p0.gusts, p1.gusts, f)),
        dir: p1.dir,
        snowCm: Math.round(clampLerp(p0.snowCm, p1.snowCm, f) * snowMultiplier),
      };
    }
  }
  return { ...last, snowCm: Math.round(last.snowCm * snowMultiplier) };
}

export function getShaderSnowUniforms(weatherState, snowMultiplier = 1.0) {
  return [
    interpolateAtElevation(weatherState, 1035, snowMultiplier).snowCm,
    interpolateAtElevation(weatherState, 2372, snowMultiplier).snowCm,
    interpolateAtElevation(weatherState, 3167, snowMultiplier).snowCm,
    interpolateAtElevation(weatherState, 3835, snowMultiplier).snowCm,
    interpolateAtElevation(weatherState, 4806, snowMultiplier).snowCm,
  ];
}
