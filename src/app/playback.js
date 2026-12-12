/** Hulpjes voor de routesimulatie: kalm tempo per vervoerstype, events, sfeer en actieve mijlpaal. */

const DEFAULT_PAUSE = { sleep: 6.5, summit: 6.0, info: 5.5, finish: 6.0 };

export const pauseSeconds = (ev, speed = 1) => {
  const base = ev.pause ?? DEFAULT_PAUSE[ev.type] ?? 5;
  return speed >= 3 ? base * 0.45 : speed === 2 ? base * 0.65 : base;
};

/**
 * Vlot, leesbaar voortgangstempo per seconde op basis van het actieve etappetype (vorige 2× = nieuwe 1×):
 * - tandradtrein & kabelbaan glijden vlot langs de omgeving
 * - alpinisten stappen op een natuurlijk, levendig wandeltempo langs de haarspeldbochten.
 */
export function stepSpeed(sample, speed = 1) {
  const kind = sample?.kind;
  const base = kind === 'rail' ? 0.008 : kind === 'cablecar' ? 0.0092 : 0.0164;
  return base * (speed || 1);
}

/** Events (gesorteerd) die tussen voortgang a en b vallen en nog niet afgespeeld zijn. */
export function eventsBetween(events, a, b, triggered) {
  return events
    .filter((ev) => !triggered.has(ev.key) && ev.t >= a - 1e-9 && ev.t <= b + 1e-9)
    .sort((x, y) => x.t - y.t);
}

/** Sfeer (dag/alpengloed/nacht) die hoort bij voortgang t: de laatste sfeerwissel ervoor. */
export function moodAt(events, t) {
  let mood = 'day';
  for (const ev of [...events].sort((x, y) => x.t - y.t)) {
    if (ev.t > t + 1e-6) break;
    if (ev.mood) mood = ev.mood;
  }
  return mood;
}

/** Index van het huidige/meest recente tijdlijnpunt bij voortgang t. */
export function activeMilestoneIndex(milestones, t, activePauseKey = null) {
  if (!milestones.length) return 0;
  if (activePauseKey) {
    const exact = milestones.findIndex((m) => m.key === activePauseKey);
    if (exact !== -1) return exact;
  }
  let idx = 0;
  for (let i = 0; i < milestones.length; i++) {
    if (milestones[i].t <= t + 0.003) idx = i;
  }
  return idx;
}

/** Klokuur dat bij een event hoort (bv. [["Vertrek", "04:45"]]). */
export function eventTimes(ev) {
  return Array.isArray(ev.times) ? ev.times : [];
}
