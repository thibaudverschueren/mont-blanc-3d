import * as THREE from 'three';

/**
 * Tijdlijn van één route: heen (t 0 → 0,5) en terug (t 0,5 → 1), gesampled langs de echte
 * OSM-paden. t loopt evenredig met de geplande tijd, zodat de animatie het echte ritme volgt
 * (trein snel, steile klim traag). De top ligt altijd exact op t = 0,5.
 */

export function routeWaypoints(route, realRoutes) {
  const osm = realRoutes?.[route.id];
  return Array.isArray(osm) && osm.length >= 2 ? osm : route.waypoints;
}

export const CLIMB_LIFT = 0.16;
export const CABLE_LIFT = 0.55;

/** Wereldpunt op een kabelbaan: rechte lijn tussen de stations met een beetje doorhang. */
export function cablePoint(model, a, b, f, target = new THREE.Vector3()) {
  const pA = model.latLonToWorld(a[0], a[1], CABLE_LIFT);
  const pB = model.latLonToWorld(b[0], b[1], CABLE_LIFT);
  const segM = model.distanceM(a[0], a[1], b[0], b[1]);
  target.lerpVectors(pA, pB, f);
  target.y -= Math.sin(f * Math.PI) * Math.min(0.65, segM * 0.00028);
  const ground = model.elevToY(model.sampleElevation(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)) + 0.45;
  target.y = Math.max(ground, target.y);
  return target;
}

function samplePass(model, routes, phase, realRoutes) {
  const samples = [];
  let walkMin = 0;
  let transitMin = 0;
  let distKm = 0;
  let gainM = 0;
  let lossM = 0;

  for (const route of routes) {
    const raw = routeWaypoints(route, realRoutes);
    const wps = phase === 'terug' ? [...raw].reverse() : raw;
    const isTransit = route.kind === 'rail' || route.kind === 'cablecar';
    const stageMin = phase === 'heen' ? (route.ascentMin ?? 120) : (route.descentMin ?? 90);

    const pts = [];
    for (let i = 0; i < wps.length - 1; i++) {
      const a = wps[i];
      const b = wps[i + 1];
      const segM = model.distanceM(a[0], a[1], b[0], b[1]);
      const steps = Math.max(2, Math.min(22, Math.ceil(segM / (isTransit ? 95 : 48))));
      for (let s = 0; s < steps; s++) {
        const f = s / steps;
        const lat = a[0] + (b[0] - a[0]) * f;
        const lon = a[1] + (b[1] - a[1]) * f;
        pts.push({ lat, lon, elev: model.sampleElevation(lat, lon), a, b, f });
      }
    }
    const last = wps[wps.length - 1];
    pts.push({ lat: last[0], lon: last[1], elev: model.sampleElevation(last[0], last[1]), a: wps[wps.length - 2], b: last, f: 1 });

    // Inspanning per stukje: horizontale afstand + hoogteverschil (voor klimmen), alleen afstand voor transport.
    const effort = [0];
    for (let k = 1; k < pts.length; k++) {
      const dKm = model.distanceM(pts[k - 1].lat, pts[k - 1].lon, pts[k].lat, pts[k].lon) / 1000;
      const dElev = Math.abs(pts[k].elev - pts[k - 1].elev);
      effort.push(effort[k - 1] + (isTransit ? Math.max(0.01, dKm) : Math.max(0.02, dKm * 0.45 + dElev * 0.0022)));
    }
    const totalEffort = effort[effort.length - 1] || 1;

    for (let k = 0; k < pts.length; k++) {
      if (k === 0 && samples.length > 0) continue; // gedeeld punt met de vorige etappe
      const pt = pts[k];
      const elapsed = (effort[k] / totalEffort) * stageMin;
      const prev = samples[samples.length - 1];
      if (prev) {
        distKm += model.distanceM(prev.lat, prev.lon, pt.lat, pt.lon) / 1000;
        const dz = pt.elev - prev.elev;
        if (dz > 0) gainM += dz;
        else lossM -= dz;
      }
      samples.push({
        lat: pt.lat,
        lon: pt.lon,
        elev: pt.elev,
        phase,
        routeId: route.id,
        stageName: route.name,
        kind: route.kind || 'climb',
        isTransit,
        color: route.color,
        stageElapsedMin: elapsed,
        stageTotalMin: stageMin,
        passMin: walkMin + transitMin + elapsed,
        walkMin: walkMin + (isTransit ? 0 : elapsed),
        transitMin: transitMin + (isTransit ? elapsed : 0),
        distKm,
        gainM,
        lossM,
        cable: route.kind === 'cablecar' ? { a: pt.a, b: pt.b, f: pt.f } : null,
      });
    }
    if (isTransit) transitMin += stageMin;
    else walkMin += stageMin;
  }
  return { samples, walkMin, transitMin, distKm, gainM, lossM, totalMin: walkMin + transitMin };
}

const NUMERIC = ['elev', 'stageElapsedMin', 'walkMin', 'transitMin', 'distKm', 'gainM', 'lossM'];

export class RouteProfile {
  constructor(model, scene, profile, realRoutes) {
    this.model = model;
    this.profile = profile;
    const routes = profile.routeIds.map((id) => scene.routes.find((r) => r.id === id)).filter(Boolean);
    const up = samplePass(model, routes, 'heen', realRoutes);
    const down = samplePass(model, [...routes].reverse(), 'terug', realRoutes);

    const upT = up.samples.map((s) => ({ ...s, t: (s.passMin / Math.max(1, up.totalMin)) * 0.5 }));
    const downT = down.samples.map((s) => ({
      ...s,
      t: 0.5 + (s.passMin / Math.max(1, down.totalMin)) * 0.5,
      walkMin: up.walkMin + s.walkMin,
      transitMin: up.transitMin + s.transitMin,
      distKm: up.distKm + s.distKm,
      gainM: up.gainM + s.gainM,
      lossM: up.lossM + s.lossM,
    }));
    if (upT.length) upT[upT.length - 1].t = 0.5;
    this.samples = upT.concat(downT.slice(1));
    this.summitIndex = Math.max(0, upT.length - 1);

    this.totals = {
      ascentWalkMin: up.walkMin,
      descentWalkMin: down.walkMin,
      totalWalkMin: up.walkMin + down.walkMin,
      ascentTransitMin: up.transitMin,
      descentTransitMin: down.transitMin,
      ascentKm: up.distKm,
      totalKm: up.distKm + down.distKm,
      gainM: up.gainM,
      lossM: down.lossM,
      topElev: upT.length ? upT[upT.length - 1].elev : 0,
      startElev: upT.length ? upT[0].elev : 0,
    };

    this.points = this.samples.map((s) =>
      s.cable ? cablePoint(model, s.cable.a, s.cable.b, s.cable.f) : model.latLonToWorld(s.lat, s.lon, CLIMB_LIFT + 0.04)
    );
    this.curve = new THREE.CatmullRomCurve3(this.points, false, 'centripetal');
    this.arc = [0];
    for (let i = 1; i < this.points.length; i++) this.arc.push(this.arc[i - 1] + this.points[i].distanceTo(this.points[i - 1]));
  }

  get length() {
    return this.arc[this.arc.length - 1];
  }

  /** Segmentindex + fractie voor voortgang t. */
  locate(t) {
    const s = this.samples;
    const n = s.length;
    if (n < 2) return { i: 0, f: 0, u: 0 };
    const tt = Math.max(0, Math.min(1, t));
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (s[mid].t <= tt) lo = mid;
      else hi = mid;
    }
    const span = s[hi].t - s[lo].t;
    const f = span > 1e-9 ? Math.max(0, Math.min(1, (tt - s[lo].t) / span)) : 0;
    return { i: lo, f, u: (lo + f) / (n - 1) };
  }

  /** Geïnterpoleerde toestand op voortgang t (hoogte, tijden, etappe, …). */
  sampleAt(t) {
    const { i, f } = this.locate(t);
    const a = this.samples[i];
    const b = this.samples[Math.min(i + 1, this.samples.length - 1)];
    const out = { ...(f > 1e-6 ? b : a), t };
    for (const k of NUMERIC) out[k] = a[k] + (b[k] - a[k]) * f;
    if (b.routeId === a.routeId) out.stageElapsedMin = a.stageElapsedMin + (b.stageElapsedMin - a.stageElapsedMin) * f;
    else out.stageElapsedMin = b.stageElapsedMin * f;
    out.phase = t < 0.5 ? 'heen' : 'terug';
    return out;
  }

  positionAt(t, target = new THREE.Vector3()) {
    return this.curve.getPoint(this.locate(t).u, target);
  }

  tangentAt(t, target = new THREE.Vector3()) {
    return this.curve.getTangent(this.locate(t).u, target);
  }

  /** Booglengte (wereldeenheden) langs het pad op voortgang t. */
  arcAt(t) {
    const { i, f } = this.locate(t);
    const j = Math.min(i + 1, this.arc.length - 1);
    return this.arc[i] + (this.arc[j] - this.arc[i]) * f;
  }

  /** Voortgang t op booglengte s (voor touwgenoten die een stukje achterlopen). */
  tAtArc(s) {
    const arc = this.arc;
    if (s <= 0) return 0;
    if (s >= arc[arc.length - 1]) return 1;
    let lo = 0;
    let hi = arc.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (arc[mid] <= s) lo = mid;
      else hi = mid;
    }
    const f = (s - arc[lo]) / Math.max(1e-9, arc[hi] - arc[lo]);
    return this.samples[lo].t + (this.samples[hi].t - this.samples[lo].t) * f;
  }

  /** Dichtstbijzijnde voortgang bij een GPS-punt, binnen een fase. */
  nearestT(lat, lon, phase = 'heen') {
    let best = phase === 'terug' ? 0.5 : 0;
    let bestD = Infinity;
    for (const s of this.samples) {
      if (s.phase !== phase) continue;
      const d = (s.lat - lat) ** 2 + (s.lon - lon) ** 2;
      if (d < bestD) {
        bestD = d;
        best = s.t;
      }
    }
    return best;
  }

  /** Wereldpunten van één fase (voor het voortgangsspoor). */
  phasePoints(phase) {
    return this.samples.map((s, i) => [s, this.points[i]]).filter(([s], i) => (phase === 'heen' ? i <= this.summitIndex : i >= this.summitIndex)).map(([, p]) => p);
  }
}
