/** Hulpjes voor de routesimulatie: events op de tijdlijn, sfeer per moment, pauzeduur. */

const DEFAULT_PAUSE = { sleep: 5, summit: 4, finish: 5 };

export const pauseSeconds = (ev) => ev.pause ?? DEFAULT_PAUSE[ev.type] ?? 4;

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

/** Klokuur dat bij een event hoort (bv. "Vertrek 04:45"), handig voor de pauzekaart. */
export function eventTimes(ev) {
  return Array.isArray(ev.times) ? ev.times : [];
}
