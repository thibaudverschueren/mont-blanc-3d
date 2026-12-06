/**
 * Bergweer via Open-Meteo (gratis, geen sleutel) + vaste scenario's (Juli 2027, sneeuwstorm,
 * whiteout). Een weerstaat is een hoogteprofiel: punten (hoogte → temp, wind, sneeuw) plus
 * algemene waarden zoals bewolking en zicht. Alles daartussen wordt lineair geïnterpoleerd.
 */

const LABELS = {
  0: 'Helder',
  1: 'Overwegend helder',
  2: 'Half bewolkt',
  3: 'Bewolkt',
  45: 'Mist',
  48: 'Rijpmist',
  51: 'Lichte motregen',
  53: 'Motregen',
  55: 'Dichte motregen',
  56: 'IJzel',
  57: 'IJzel',
  61: 'Lichte regen',
  63: 'Regen',
  65: 'Zware regen',
  66: 'IJsregen',
  67: 'IJsregen',
  71: 'Lichte sneeuw',
  73: 'Sneeuwval',
  75: 'Zware sneeuwval',
  77: 'Korrelsneeuw',
  80: 'Regenbuien',
  81: 'Regenbuien',
  82: 'Zware buien',
  85: 'Sneeuwbuien',
  86: 'Zware sneeuwbuien',
  95: 'Onweer',
  96: 'Onweer met hagel',
  99: 'Onweer met hagel',
};

const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);

export const weatherLabel = (code) => LABELS[code] || 'Bergweer';

/** Icoonnaam (zie ui/icons.js) voor een WMO-weercode. */
export function weatherIcon(code) {
  if (code <= 1) return 'sun';
  if (code === 2) return 'cloudSun';
  if (code === 3) return 'cloud';
  if (code === 45 || code === 48) return 'fog';
  if (SNOW_CODES.has(code)) return 'snow';
  if (code >= 95) return 'storm';
  return 'rain';
}

export function compass(deg) {
  const dirs = ['N', 'NO', 'O', 'ZO', 'Z', 'ZW', 'W', 'NW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

export const WEATHER_MODES = [
  { id: 'live', label: 'Nu (live)' },
  { id: 'july', label: 'Juli 2027' },
  { id: 'storm', label: 'Sneeuwstorm' },
  { id: 'whiteout', label: 'Whiteout' },
];

const p = (elev, temp, apparent, wind, gusts, dir, snowCm) => ({ elev, temp, apparent, wind, gusts, dir, snowCm });

const PRESETS = {
  july: {
    label: 'Juli 2027 · helder',
    source: 'Zomerreferentie 17–25 jul',
    freezingLevel: 3450,
    weatherCode: 1,
    cloudCover: 14,
    cloudLow: 5,
    cloudMid: 10,
    snowfall: 0,
    visibilityM: 28000,
    points: [
      p(1035, 19.5, 19.5, 8, 14, 240, 0),
      p(2372, 9.2, 7.4, 14, 24, 250, 0),
      p(3167, 2.1, -1.8, 18, 30, 260, 35),
      p(3835, -3.2, -8.9, 22, 38, 265, 140),
      p(4806, -10.4, -17.8, 22, 42, 265, 240),
    ],
  },
  storm: {
    label: 'Sneeuwstorm',
    source: 'Simulatie',
    freezingLevel: 1550,
    weatherCode: 75,
    cloudCover: 94,
    cloudLow: 70,
    cloudMid: 92,
    snowfall: 3.8,
    visibilityM: 1600,
    points: [
      p(1035, 1.2, -4.0, 22, 45, 235, 28),
      p(2372, -6.8, -14.5, 36, 62, 235, 115),
      p(3167, -11.4, -21.0, 46, 78, 235, 210),
      p(3835, -15.8, -27.2, 56, 92, 235, 340),
      p(4806, -21.5, -35.4, 68, 110, 235, 410),
    ],
  },
  whiteout: {
    label: 'Whiteout / mist',
    source: 'Simulatie',
    freezingLevel: 2950,
    weatherCode: 45,
    cloudCover: 98,
    cloudLow: 55,
    cloudMid: 96,
    snowfall: 0.9,
    visibilityM: 650,
    points: [
      p(1035, 9.0, 7.5, 12, 20, 280, 0),
      p(2372, 1.8, -2.0, 20, 34, 280, 18),
      p(3167, -3.0, -8.8, 28, 46, 280, 80),
      p(3835, -7.2, -14.9, 35, 58, 280, 210),
      p(4806, -13.5, -23.1, 42, 68, 280, 295),
    ],
  },
  offline: {
    label: 'Typisch winterweer',
    source: 'Offline · geen live data',
    freezingLevel: 1950,
    weatherCode: 1,
    cloudCover: 12,
    cloudLow: 5,
    cloudMid: 10,
    snowfall: 0,
    visibilityM: 25000,
    points: [
      p(1035, 4.1, 1.0, 4, 5, 329, 5),
      p(2372, -2.8, -6.5, 7, 14, 140, 34),
      p(3167, -6.1, -10.9, 8, 25, 139, 50),
      p(3835, -8.2, -14.3, 16, 39, 91, 320),
      p(4806, -14.4, -21.1, 19, 41, 110, 354),
    ],
  },
};

let weatherSeq = 0;

function finalize(mode, base) {
  const points = [...base.points].sort((a, b) => a.elev - b.elev);
  const top = points[points.length - 1];
  return {
    id: ++weatherSeq, // nieuwe id per weertoestand, zodat de UI weet wanneer te hertekenen
    mode,
    ...base,
    points,
    summitWind: base.summitWind ?? top.wind,
    summitWindDir: base.summitWindDir ?? top.dir,
  };
}

/**
 * Vast weerscenario. De referentieprofielen zijn opgemeten op de Mont Blanc-hoogtes;
 * met `stations` wordt het profiel omgezet naar de weerpunten van de gekozen berg.
 */
export function presetWeather(mode, stations) {
  const preset = PRESETS[mode] || PRESETS.offline;
  if (!stations?.length) return finalize(mode, preset);
  const ref = { points: [...preset.points].sort((a, b) => a.elev - b.elev) };
  const points = stations.map((st) => ({ ...weatherAt(ref, st.elev), name: st.name, elev: st.elev }));
  return finalize(mode, { ...preset, points });
}

const num = (v, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Haalt actuele data op voor alle weerstations van een scène (één request). */
export async function fetchLiveWeather(stations) {
  const params = new URLSearchParams({
    latitude: stations.map((s) => s.lat).join(','),
    longitude: stations.map((s) => s.lon).join(','),
    elevation: stations.map((s) => s.elev).join(','),
    current:
      'temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,wind_direction_10m,snow_depth,snowfall,precipitation,cloud_cover,weather_code,is_day',
    hourly: 'freezing_level_height,visibility,cloud_cover_low,cloud_cover_mid',
    forecast_days: '1',
    timezone: 'Europe/Paris',
  });

  try {
    const resp = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const list = Array.isArray(json) ? json : [json];

    const points = list.map((entry, i) => {
      const c = entry.current || {};
      return {
        name: stations[i].name,
        elev: stations[i].elev,
        temp: num(c.temperature_2m),
        apparent: num(c.apparent_temperature),
        wind: Math.round(num(c.wind_speed_10m)),
        gusts: Math.round(num(c.wind_gusts_10m)),
        dir: Math.round(num(c.wind_direction_10m)),
        snowCm: Math.round(num(c.snow_depth) * 100),
      };
    });

    const topIdx = stations.reduce((best, s, i) => (s.elev > stations[best].elev ? i : best), 0);
    const summit = list[topIdx] || {};
    const cur = summit.current || {};
    const hourly = summit.hourly || {};
    const hourKey = String(cur.time || '').slice(0, 13);
    let hourIdx = Array.isArray(hourly.time) ? hourly.time.findIndex((t) => t.startsWith(hourKey)) : -1;
    if (hourIdx < 0) hourIdx = new Date().getHours();
    const pick = (arr, fallback) => (Array.isArray(arr) && arr.length ? num(arr[Math.min(hourIdx, arr.length - 1)], fallback) : fallback);

    return finalize('live', {
      label: 'Nu · live',
      source: `Open-Meteo · ${new Date().toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' })}`,
      freezingLevel: Math.round(pick(hourly.freezing_level_height, 2200)),
      weatherCode: num(cur.weather_code),
      cloudCover: Math.round(num(cur.cloud_cover)),
      cloudLow: Math.round(pick(hourly.cloud_cover_low, num(cur.cloud_cover))),
      cloudMid: Math.round(pick(hourly.cloud_cover_mid, num(cur.cloud_cover))),
      snowfall: Number(num(cur.snowfall).toFixed(1)),
      visibilityM: Math.round(pick(hourly.visibility, 24000)),
      summitWind: Math.round(num(cur.wind_speed_10m)),
      summitWindDir: Math.round(num(cur.wind_direction_10m)),
      points,
    });
  } catch (err) {
    console.warn('Open-Meteo niet bereikbaar, offline profiel actief:', err);
    return presetWeather('offline', stations);
  }
}

/** Weer op een willekeurige hoogte (lineair tussen de profielpunten). */
export function weatherAt(state, elev, snowScale = 1) {
  const pts = state?.points || [];
  if (!pts.length) return { temp: 0, apparent: 0, wind: 0, gusts: 0, dir: 0, snowCm: 0 };
  let a = pts[0];
  let b = pts[pts.length - 1];
  if (elev <= a.elev) b = a;
  else if (elev >= b.elev) a = b;
  else {
    for (let i = 0; i < pts.length - 1; i++) {
      if (elev >= pts[i].elev && elev <= pts[i + 1].elev) {
        a = pts[i];
        b = pts[i + 1];
        break;
      }
    }
  }
  const f = a === b ? 0 : (elev - a.elev) / (b.elev - a.elev);
  const mix = (k) => a[k] + (b[k] - a[k]) * f;
  return {
    temp: mix('temp'),
    apparent: mix('apparent'),
    wind: Math.round(mix('wind')),
    gusts: Math.round(mix('gusts')),
    dir: f < 0.5 ? a.dir : b.dir,
    snowCm: Math.round(mix('snowCm') * snowScale),
  };
}

/** Vijf (hoogte, sneeuw-cm) steunpunten voor de terreinshader. */
export function snowProfile(state, snowScale = 1) {
  const pts = [...(state?.points || [])].sort((a, b) => a.elev - b.elev).slice(0, 5);
  while (pts.length < 5) {
    const last = pts[pts.length - 1] || { elev: 0, snowCm: 0 };
    pts.push({ ...last, elev: last.elev + 800 });
  }
  return {
    elevs: pts.map((pt) => pt.elev),
    cm: pts.map((pt) => pt.snowCm * snowScale),
  };
}

export function isSnowing(state) {
  return (state?.snowfall ?? 0) > 0.05 || SNOW_CODES.has(state?.weatherCode);
}
