/**
 * Bergweer via Open-Meteo (gratis, geen sleutel) met 48-uurs 3-uursverwachting over alle
 * hoogtestations + vaste illustratiescenario's (Juli 2027, Onweer, Sneeuwstorm, Whiteout)
 * en 4 duidelijke hoogtezones (Dal, Middelgebergte, Hooggebergte, Topzone).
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
  99: 'Zwaar onweer',
};

const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);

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
  { id: 'live', label: 'Nu & +48u' },
  { id: 'july', label: 'Juli 2027' },
  { id: 'thunder', label: 'Onweer' },
  { id: 'storm', label: 'Sneeuwstorm' },
  { id: 'whiteout', label: 'Whiteout' },
];

/** Vier alpiene weerzones op hoogte (zichtbaar als kaartlaag en aanklikbaar). */
export const WEATHER_ZONES = [
  { id: 'dal', index: 0, name: 'Dalzone', range: '< 1.800 m', minElev: 0, maxElev: 1800, refElev: 1200, color: '#22a06b' },
  { id: 'mid', index: 1, name: 'Middelgebergte', range: '1.800 – 2.800 m', minElev: 1800, maxElev: 2800, refElev: 2350, color: '#1e9bd7' },
  { id: 'high', index: 2, name: 'Hooggebergte', range: '2.800 – 3.900 m', minElev: 2800, maxElev: 3900, refElev: 3400, color: '#f5a524' },
  { id: 'summit', index: 3, name: 'Topzone', range: '> 3.900 m', minElev: 3900, maxElev: 5500, refElev: 4500, color: '#ff6b4a' },
];

const p = (elev, temp, apparent, wind, gusts, dir, snowCm) => ({ elev, temp, apparent, wind, gusts, dir, snowCm });

const PRESETS = {
  july: {
    label: 'Juli 2027 · helder',
    source: 'Illustratie · Zomerreferentie 17–25 jul',
    freezingLevel: 3450,
    weatherCode: 1,
    cloudCover: 14,
    cloudLow: 5,
    cloudMid: 10,
    precipitation: 0,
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
  thunder: {
    label: 'Zomeronweer',
    source: 'Illustratie · Middagonweer in de Alpen',
    freezingLevel: 3250,
    weatherCode: 95,
    cloudCover: 92,
    cloudLow: 65,
    cloudMid: 95,
    precipitation: 8.5,
    snowfall: 1.6,
    visibilityM: 3200,
    points: [
      p(1035, 14.5, 13.0, 20, 42, 225, 0),
      p(2372, 5.4, 1.5, 30, 56, 230, 5),
      p(3167, 0.4, -5.8, 38, 66, 235, 55),
      p(3835, -4.0, -12.6, 46, 76, 240, 175),
      p(4806, -9.8, -21.2, 54, 88, 245, 285),
    ],
  },
  storm: {
    label: 'Sneeuwstorm',
    source: 'Illustratie · Zware sneeuwval & stormwind',
    freezingLevel: 1550,
    weatherCode: 75,
    cloudCover: 94,
    cloudLow: 70,
    cloudMid: 92,
    precipitation: 4.5,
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
    source: 'Illustratie · Dichte wolkenlaag & nul zicht',
    freezingLevel: 2950,
    weatherCode: 45,
    cloudCover: 98,
    cloudLow: 78,
    cloudMid: 96,
    precipitation: 1.2,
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
    label: 'Typisch bergweer',
    source: 'Offline · geen live data',
    freezingLevel: 1950,
    weatherCode: 1,
    cloudCover: 12,
    cloudLow: 5,
    cloudMid: 10,
    precipitation: 0,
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

const DOW_NL = ['Zo', 'Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za'];

function formatSlotLabel(isoTime, offsetHours) {
  if (offsetHours === 0) return 'Nu';
  const [datePart, timePart] = String(isoTime || '').split('T');
  const hhmm = (timePart || '00:00').slice(0, 5);
  if (!datePart) return `+${offsetHours}u`;
  const [y, m, d] = datePart.split('-').map(Number);
  const dow = DOW_NL[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] || '';
  return `${dow} ${hhmm}`;
}

function parisNowIsoHour() {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Paris',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hour12: false,
      })
        .formatToParts(new Date())
        .map((x) => [x.type, x.value])
    );
    const h = parts.hour === '24' ? '00' : parts.hour;
    return `${parts.year}-${parts.month}-${parts.day}T${h}`;
  } catch {
    return new Date().toISOString().slice(0, 13);
  }
}

/**
 * Haalt actuele data én een 48-uurs 3-uursverwachting op voor alle weerstations van een scène
 * (één Open-Meteo request, zonder sleutel).
 */
export async function fetchLiveForecast(stations) {
  const params = new URLSearchParams({
    latitude: stations.map((s) => s.lat).join(','),
    longitude: stations.map((s) => s.lon).join(','),
    elevation: stations.map((s) => s.elev).join(','),
    hourly:
      'temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,wind_direction_10m,snow_depth,snowfall,precipitation,cloud_cover,cloud_cover_low,cloud_cover_mid,weather_code,freezing_level_height,visibility,is_day',
    forecast_days: '3',
    timezone: 'Europe/Paris',
  });

  try {
    const resp = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const list = Array.isArray(json) ? json : [json];

    const topIdx = stations.reduce((best, s, i) => (s.elev > stations[best].elev ? i : best), 0);
    const topHourly = list[topIdx]?.hourly || {};
    const times = Array.isArray(topHourly.time) ? topHourly.time : [];
    const nowKey = parisNowIsoHour();
    let startIdx = times.findIndex((t) => String(t).startsWith(nowKey));
    if (startIdx < 0) startIdx = Math.min(new Date().getHours(), Math.max(0, times.length - 1));

    const fetchedAt = Date.now();
    const fetchedTimeStr = new Date(fetchedAt).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit' });
    const pick = (arr, idx, fallback = 0) =>
      Array.isArray(arr) && arr.length ? num(arr[Math.min(idx, arr.length - 1)], fallback) : fallback;

    const slots = [];
    for (let offset = 0; offset <= 48; offset += 3) {
      const hIdx = startIdx + offset;
      if (hIdx >= times.length) break;
      const isoTime = times[hIdx];
      const slotLabel = formatSlotLabel(isoTime, offset);

      const points = list.map((entry, i) => {
        const h = entry.hourly || {};
        return {
          name: stations[i].name,
          elev: stations[i].elev,
          temp: pick(h.temperature_2m, hIdx),
          apparent: pick(h.apparent_temperature, hIdx),
          wind: Math.round(pick(h.wind_speed_10m, hIdx)),
          gusts: Math.round(pick(h.wind_gusts_10m, hIdx)),
          dir: Math.round(pick(h.wind_direction_10m, hIdx)),
          snowCm: Math.round(pick(h.snow_depth, hIdx) * 100),
          weatherCode: Math.round(pick(h.weather_code, hIdx)),
          precipitation: Number(pick(h.precipitation, hIdx).toFixed(1)),
          snowfall: Number(pick(h.snowfall, hIdx).toFixed(1)),
          cloudCover: Math.round(pick(h.cloud_cover, hIdx)),
        };
      });

      const maxCode = points.reduce((best, pt) => (pt.weatherCode > best ? pt.weatherCode : best), 0);
      const topCode = pick(topHourly.weather_code, hIdx);
      const weatherCode = maxCode >= 95 ? maxCode : topCode;
      const maxPrecip = Math.max(...points.map((pt) => pt.precipitation), pick(topHourly.precipitation, hIdx));
      const maxSnowfall = Math.max(...points.map((pt) => pt.snowfall), pick(topHourly.snowfall, hIdx));
      const avgCloud = Math.round(points.reduce((acc, pt) => acc + pt.cloudCover, 0) / Math.max(1, points.length));
      const cloudCover = Math.max(avgCloud, Math.round(pick(topHourly.cloud_cover, hIdx)));

      slots.push(
        finalize('live', {
          label: offset === 0 ? 'Nu · live' : `${slotLabel} (+${offset}u)`,
          source: `Open-Meteo · update ${fetchedTimeStr}`,
          slotLabel,
          offsetHours: offset,
          isoTime,
          fetchedAt,
          isDay: pick(topHourly.is_day, hIdx, 1) > 0.5,
          freezingLevel: Math.round(pick(topHourly.freezing_level_height, hIdx, 2200)),
          weatherCode,
          cloudCover,
          cloudLow: Math.round(pick(topHourly.cloud_cover_low, hIdx, cloudCover)),
          cloudMid: Math.round(pick(topHourly.cloud_cover_mid, hIdx, cloudCover)),
          precipitation: Number(maxPrecip.toFixed(1)),
          snowfall: Number(maxSnowfall.toFixed(1)),
          visibilityM: Math.round(pick(topHourly.visibility, hIdx, 24000)),
          summitWind: Math.round(pick(topHourly.wind_speed_10m, hIdx)),
          summitWindDir: Math.round(pick(topHourly.wind_direction_10m, hIdx)),
          points,
        })
      );
    }

    if (!slots.length) throw new Error('Lege Open-Meteo tijdreeks');
    return { fetchedAt, offline: false, slots };
  } catch (err) {
    console.warn('Open-Meteo niet bereikbaar, offline profiel actief:', err);
    return { fetchedAt: Date.now(), offline: true, slots: [presetWeather('offline', stations)] };
  }
}

export async function fetchLiveWeather(stations) {
  const bundle = await fetchLiveForecast(stations);
  return bundle.slots[0];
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

export function isStorming(state) {
  return (state?.weatherCode ?? 0) >= 95;
}

export function isRaining(state) {
  const lowElev = state?.points?.[0]?.elev ?? 1000;
  const freeze = state?.freezingLevel ?? 0;
  const hasWet = (state?.precipitation ?? 0) > 0.1 || RAIN_CODES.has(state?.weatherCode) || isStorming(state);
  return hasWet && freeze > lowElev + 150;
}

/** Samenvatting per relevante hoogtezone voor de actieve berg (met eigen neerslagtype & landmark). */
export function zoneSummaries(state, scene, snowScale = 1) {
  if (!state || !scene) return [];
  const minSt = Math.min(...scene.stations.map((s) => s.elev));
  const peak = scene.peakElev || 4806;
  const freeze = state.freezingLevel ?? 3200;
  const storm = isStorming(state);
  const rainGlobal = isRaining(state);
  const snowGlobal = isSnowing(state);

  return WEATHER_ZONES.filter((z) => z.maxElev > minSt - 100 && z.minElev < peak + 50).map((z) => {
    const sampleElev = Math.max(minSt, Math.min(peak, z.refElev));
    const w = weatherAt(state, sampleElev, snowScale);
    const nearestPt = state.points.reduce(
      (best, pt) => (Math.abs(pt.elev - sampleElev) < Math.abs(best.elev - sampleElev) ? pt : best),
      state.points[0]
    );
    const aboveFreeze = sampleElev >= freeze - 120;
    const hasPrecip = (nearestPt?.precipitation ?? state.precipitation ?? 0) > 0.1 || rainGlobal || snowGlobal || storm;

    let condIcon = weatherIcon(nearestPt?.weatherCode ?? state.weatherCode);
    let condText = weatherLabel(nearestPt?.weatherCode ?? state.weatherCode);
    if (storm) {
      condIcon = 'storm';
      condText = aboveFreeze ? 'Onweer & hagel/sneeuw' : 'Onweer & regen';
    } else if (hasPrecip) {
      if (aboveFreeze && (snowGlobal || (nearestPt?.snowfall ?? 0) > 0.05 || w.temp <= 1)) {
        condIcon = 'snow';
        condText = w.wind >= 40 ? 'Stuifsneeuw' : 'Sneeuwval';
      } else if (!aboveFreeze) {
        condIcon = 'rain';
        condText = 'Regen';
      }
    } else if (w.wind >= 40) {
      condIcon = 'wind';
      condText = 'Stormwind';
    } else if ((state.visibilityM ?? 25000) < 1200 && sampleElev >= 2000) {
      condIcon = 'fog';
      condText = 'Mist / wolkendek';
    }

    const landmark = scene.landmarks
      ?.slice()
      .sort((a, b) => Math.abs(a.elev - sampleElev) - Math.abs(b.elev - sampleElev))[0];

    return {
      ...z,
      sampleElev,
      ...w,
      condIcon,
      condText,
      aboveFreeze,
      landmarkId: landmark?.id || null,
    };
  });
}
