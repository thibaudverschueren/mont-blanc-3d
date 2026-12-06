import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { routeWaypoints, cablePoint, CLIMB_LIFT } from './RouteProfile.js';
import { toon, addOutlines } from '../toon.js';

/**
 * Routelijnen als op een wandelkaart: vaste dikte in pixels (ook van ver goed leesbaar),
 * gekleurde streepjes op een witte rand die in looprichting bewegen. Tandradbaan met
 * "dwarsliggers", kabelbaan als dunne kabel met rijdende cabines. Daarbovenop een
 * voortgangsspoor (oranje heen, blauw terug).
 */

const TRAIL = { heen: '#ff6b4a', terug: '#1e9bd7' };
const INK = '#2b3150';

function densify(model, route, realRoutes) {
  const wps = routeWaypoints(route, realRoutes);
  const pts = [];
  for (let i = 0; i < wps.length - 1; i++) {
    const a = wps[i];
    const b = wps[i + 1];
    const segM = model.distanceM(a[0], a[1], b[0], b[1]);
    if (route.kind === 'cablecar') {
      const steps = Math.max(8, Math.min(36, Math.ceil(segM / 85)));
      for (let s = 0; s < steps; s++) pts.push(cablePoint(model, a, b, s / steps));
    } else {
      const steps = Math.max(1, Math.min(24, Math.ceil(segM / 35)));
      for (let s = 0; s < steps; s++) {
        const f = s / steps;
        pts.push(model.latLonToWorld(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, CLIMB_LIFT + 0.12));
      }
    }
  }
  const last = wps[wps.length - 1];
  pts.push(route.kind === 'cablecar' ? cablePoint(model, wps[wps.length - 2], last, 1) : model.latLonToWorld(last[0], last[1], CLIMB_LIFT + 0.12));
  return pts;
}

/** Vloeiende, gelijkmatig verdeelde punten langs een pad. */
function smoothPoints(points) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const n = Math.max(16, Math.min(2400, Math.round(curve.getLength() / 0.22)));
  return { curve, pts: curve.getSpacedPoints(n) };
}

export class RouteLayer {
  constructor(model, scene, realRoutes) {
    this.model = model;
    this.group = new THREE.Group();
    this.group.name = 'routes';
    this.entries = new Map();
    this.materials = [];
    this.cabins = [];
    this.trails = {};
    this.highlighted = null;

    for (const route of scene.routes) {
      const raw = densify(model, route, realRoutes);
      if (raw.length < 2) continue;
      const { curve, pts } = smoothPoints(raw);
      const g = new THREE.Group();
      const lines = [];

      if (route.kind === 'cablecar') {
        lines.push(this.#line(pts, { color: '#ffffff', width: 4.5, order: 1 }));
        lines.push(this.#line(pts, { color: INK, width: 2, order: 2 }));
        const len = curve.getLength();
        for (let k = 0; k < 2; k++) {
          const cabin = this.#cabin();
          g.add(cabin);
          this.cabins.push({ mesh: cabin, curve, offset: k * 0.5, speed: 0.9 / Math.max(4, len) });
        }
      } else if (route.kind === 'rail') {
        lines.push(this.#line(pts, { color: '#ffffff', width: 7, order: 1 }));
        lines.push(this.#line(pts, { color: '#4c5678', width: 4, dashed: true, dashSize: 0.55, gapSize: 0.16, order: 2 }));
      } else {
        lines.push(this.#line(pts, { color: '#ffffff', width: 7.5, order: 1 }));
        lines.push(this.#line(pts, { color: route.color, width: 4.2, dashed: true, dashSize: 0.7, gapSize: 0.32, order: 2, flow: true }));
      }
      for (const l of lines) g.add(l);
      g.visible = false;
      this.group.add(g);
      this.entries.set(route.id, { route, group: g, lines, role: 'hidden' });
    }
  }

  #line(pts, { color, width, dashed = false, dashSize = 1, gapSize = 0.5, order = 0, flow = false }) {
    const geo = new LineGeometry();
    geo.setPositions(pts.flatMap((p) => [p.x, p.y, p.z]));
    const mat = new LineMaterial({
      color: new THREE.Color(color),
      linewidth: width,
      dashed,
      dashSize,
      gapSize,
      transparent: true,
      worldUnits: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    mat.resolution.copy(this.resolution || new THREE.Vector2(1024, 768));
    mat.userData.baseWidth = width;
    mat.userData.flow = flow;
    this.materials.push(mat);
    const line = new Line2(geo, mat);
    if (dashed) line.computeLineDistances();
    line.renderOrder = order;
    return line;
  }

  #cabin() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.42), toon('#e0544b'));
    body.position.y = -0.42;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.36), toon('#3d4c70'));
    glass.position.y = -0.36;
    glass.userData.noOutline = true;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.04), toon(INK));
    arm.position.y = -0.12;
    g.add(body, glass, arm);
    addOutlines(g, 0.025);
    return g;
  }

  /** Lijndiktes zijn in CSS-pixels: de shader moet de viewportgrootte kennen. */
  setResolution(width, height) {
    this.resolution = new THREE.Vector2(width, height);
    for (const m of this.materials) m.resolution.set(width, height);
  }

  /** Toont de etappes van het actieve profiel; extra (training) gedimd. */
  setProfile(profile) {
    const main = new Set(profile?.routeIds || []);
    const extra = new Set(profile?.extraRouteIds || []);
    for (const [id, e] of this.entries) e.role = main.has(id) ? 'main' : extra.has(id) ? 'extra' : 'hidden';
    this.highlight(this.highlighted);
  }

  highlight(routeId) {
    this.highlighted = routeId && this.entries.has(routeId) ? routeId : null;
    for (const [id, e] of this.entries) {
      const focus = this.highlighted === id;
      e.group.visible = focus || e.role !== 'hidden';
      const dim = this.highlighted ? !focus : e.role === 'extra';
      const opacity = this.highlighted && !focus ? 0.35 : dim ? 0.7 : 1;
      for (const l of e.lines) {
        l.material.opacity = opacity;
        l.material.linewidth = l.material.userData.baseWidth * (focus ? 1.3 : dim ? 0.8 : 1);
      }
    }
  }

  /** Bouwt het voortgangsspoor voor een routeprofiel. */
  setTrail(profile) {
    for (const t of Object.values(this.trails)) {
      this.group.remove(t.line);
      t.line.geometry.dispose();
      t.line.material.dispose();
      this.materials.splice(this.materials.indexOf(t.line.material), 1);
    }
    this.trails = {};
    this.profile = profile;
    if (!profile || profile.samples.length < 2) return;
    for (const phase of ['heen', 'terug']) {
      const raw = profile.phasePoints(phase).map((p) => p.clone().add(new THREE.Vector3(0, 0.1, 0)));
      if (raw.length < 2) continue;
      const { pts } = smoothPoints(raw);
      const line = this.#line(pts, { color: TRAIL[phase], width: phase === 'heen' ? 6.5 : 7, order: 3 });
      line.geometry.instanceCount = 0;
      this.group.add(line);
      this.trails[phase] = { line, segments: pts.length - 1 };
    }
  }

  /** Kleurt het afgelegde stuk tot voortgang t. */
  setProgress(t) {
    const p = this.profile;
    if (!p) return;
    const summitArc = p.arc[p.summitIndex];
    const s = p.arcAt(t);
    const heenFrac = t >= 0.5 ? 1 : summitArc > 0 ? s / summitArc : 0;
    const terugFrac = t <= 0.5 ? 0 : (s - summitArc) / Math.max(1e-6, p.length - summitArc);
    for (const [phase, frac] of [['heen', heenFrac], ['terug', terugFrac]]) {
      const trail = this.trails[phase];
      if (trail) trail.line.geometry.instanceCount = Math.round(Math.max(0, Math.min(1, frac)) * trail.segments);
    }
  }

  update(dt, time) {
    for (const m of this.materials) if (m.userData.flow) m.dashOffset -= dt * 0.8;
    for (const c of this.cabins) {
      const phase = (time * c.speed + c.offset) % 1;
      const f = phase < 0.5 ? phase * 2 : 2 - phase * 2; // heen en weer
      c.curve.getPointAt(0.04 + f * 0.92, c.mesh.position);
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if ((o.isMesh || o.isLine2) && !o.userData.isOutline && o.geometry) o.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}
