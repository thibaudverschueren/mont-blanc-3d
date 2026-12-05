import * as THREE from 'three';

/**
 * Tekent echte slingerende OpenStreetMap haarspeldbochten, spoorwegcurves en graatroutes
 * nauwkeurig over het 1:1 DEM-terrein, plus progress/camera-tracking.
 */

export class RouteManager {
  constructor(terrainModel, sceneConfig, realRoutes = {}) {
    this.terrain = terrainModel;
    this.config = sceneConfig;
    this.realRoutes = realRoutes;
    this.group = new THREE.Group();
    this.routeMeshes = new Map();
    this.primaryCurve = null;
    this.primaryProfile = [];

    this._buildRoutes();
    this._buildPrimaryProfile();
    this._buildPulseBead();
  }

  _getRouteWaypoints(routeObj) {
    const osmPts = this.realRoutes[routeObj.id];
    if (Array.isArray(osmPts) && osmPts.length >= 2) {
      return osmPts;
    }
    return routeObj.waypoints;
  }

  _densifyWaypointsToWorld(pts, yOffset = 0.16) {
    const densePts = [];
    const midLatRad = (this.terrain.bounds.latMin + this.terrain.bounds.latMax) * 0.5 * (Math.PI / 180);

    for (let i = 0; i < pts.length - 1; i++) {
      const [latA, lonA] = pts[i];
      const [latB, lonB] = pts[i + 1];
      const segMeters = Math.hypot((latB - latA) * 111320, (lonB - lonA) * 111320 * Math.cos(midLatRad));
      // Keep switchbacks razor sharp: sample every ~35m
      const steps = Math.max(1, Math.min(24, Math.ceil(segMeters / 35)));
      for (let s = 0; s < steps; s++) {
        const f = s / steps;
        densePts.push(this.terrain.latLonToWorld(latA + (latB - latA) * f, lonA + (lonB - lonA) * f, yOffset));
      }
    }
    const last = pts[pts.length - 1];
    densePts.push(this.terrain.latLonToWorld(last[0], last[1], yOffset));
    return densePts;
  }

  _buildRoutes() {
    this.group.clear();
    this.routeMeshes.clear();

    for (const r of this.config.routes) {
      const wps = this._getRouteWaypoints(r);
      const densePts = this._densifyWaypointsToWorld(wps, 0.16);
      const curve = new THREE.CatmullRomCurve3(densePts, false, 'centripetal', 0.12);
      const tubularSegments = Math.max(140, Math.min(900, densePts.length * 2));

      const isRail = r.kind === 'rail';
      const coreRadius = isRail ? 0.11 : 0.14;
      const casingRadius = isRail ? 0.16 : 0.20;

      const tubeGeo = new THREE.TubeGeometry(curve, tubularSegments, coreRadius, 7, false);
      const mat = new THREE.MeshStandardMaterial({
        color: r.color,
        emissive: r.color,
        emissiveIntensity: isRail ? 0.28 : 0.48,
        roughness: 0.3,
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(tubeGeo, mat);

      const casingGeo = new THREE.TubeGeometry(curve, tubularSegments, casingRadius, 7, false);
      const casingMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: isRail ? 0.42 : 0.58,
      });
      const casingMesh = new THREE.Mesh(casingGeo, casingMat);

      this.group.add(casingMesh);
      this.group.add(mesh);

      this.routeMeshes.set(r.id, { route: r, curve, mesh, casingMesh, mat, casingMat });
    }
  }

  _buildPrimaryProfile() {
    this.primaryProfile = [];
    const primaryIds = this.config.primaryRouteIds || this.config.routes.map((r) => r.id);
    const combinedWaypoints = [];

    for (const rid of primaryIds) {
      const rObj = this.config.routes.find((r) => r.id === rid);
      if (!rObj) continue;
      const wps = this._getRouteWaypoints(rObj);
      for (const wp of wps) {
        if (
          combinedWaypoints.length > 0 &&
          Math.abs(combinedWaypoints[combinedWaypoints.length - 1].lat - wp[0]) < 1e-6 &&
          Math.abs(combinedWaypoints[combinedWaypoints.length - 1].lon - wp[1]) < 1e-6
        ) {
          continue;
        }
        combinedWaypoints.push({ lat: wp[0], lon: wp[1], routeId: rid, color: rObj.color });
      }
    }

    const samples = [];
    let cumDistM = 0;
    const midLatRad = (this.terrain.bounds.latMin + this.terrain.bounds.latMax) * 0.5 * (Math.PI / 180);

    for (let i = 0; i < combinedWaypoints.length - 1; i++) {
      const a = combinedWaypoints[i];
      const b = combinedWaypoints[i + 1];
      const segM = Math.hypot((b.lat - a.lat) * 111320, (b.lon - a.lon) * 111320 * Math.cos(midLatRad));
      const subSteps = Math.max(1, Math.min(20, Math.ceil(segM / 45)));
      for (let s = 0; s < subSteps; s++) {
        const f = s / subSteps;
        const lat = a.lat + (b.lat - a.lat) * f;
        const lon = a.lon + (b.lon - a.lon) * f;
        const elev = this.terrain.sampleElevation(lat, lon);
        if (samples.length > 0) {
          const prev = samples[samples.length - 1];
          cumDistM += Math.hypot((lat - prev.lat) * 111320, (lon - prev.lon) * 111320 * Math.cos(midLatRad));
        }
        samples.push({ lat, lon, elev, distKm: cumDistM / 1000, routeId: a.routeId, color: a.color });
      }
    }

    if (combinedWaypoints.length > 0) {
      const last = combinedWaypoints[combinedWaypoints.length - 1];
      const prev = samples[samples.length - 1];
      cumDistM += Math.hypot((last.lat - prev.lat) * 111320, (last.lon - prev.lon) * 111320 * Math.cos(midLatRad));
      samples.push({
        lat: last.lat,
        lon: last.lon,
        elev: this.terrain.sampleElevation(last.lat, last.lon),
        distKm: cumDistM / 1000,
        routeId: last.routeId,
        color: last.color,
      });
    }

    const totalDist = cumDistM || 1;
    this.primaryProfile = samples.map((s) => ({ ...s, t: (s.distKm * 1000) / totalDist }));

    const curvePts = this.primaryProfile.map((s) => this.terrain.latLonToWorld(s.lat, s.lon, 0.2));
    this.primaryCurve = new THREE.CatmullRomCurve3(curvePts, false, 'centripetal', 0.12);
  }

  /**
   * Zoekt de exacte route-voortgang t in [0, 1] voor een specifiek GPS-punt (bv. een hut).
   */
  findNearestProgress(lat, lon) {
    if (!this.primaryProfile.length) return 0;
    let bestT = 0;
    let bestDist = Infinity;
    for (const s of this.primaryProfile) {
      const d = (s.lat - lat) ** 2 + (s.lon - lon) ** 2;
      if (d < bestDist) {
        bestDist = d;
        bestT = s.t;
      }
    }
    return bestT;
  }

  _buildPulseBead() {
    this.pulseBead = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 })
    );
    this.group.add(this.pulseBead);
  }

  update(timeSec) {
    if (!this.primaryCurve || !this.pulseBead) return;
    const t = (timeSec * 0.055) % 1.0;
    const pt = this.primaryCurve.getPointAt(t);
    this.pulseBead.position.copy(pt);
  }

  highlightRoute(activeRouteId) {
    for (const [id, entry] of this.routeMeshes.entries()) {
      const isFocused = !activeRouteId || id === activeRouteId;
      entry.mat.opacity = isFocused ? 0.98 : 0.25;
      entry.casingMat.opacity = isFocused ? 0.62 : 0.14;
    }
  }

  sampleProgress(t) {
    if (!this.primaryCurve || this.primaryProfile.length === 0) return null;
    const clampedT = Math.max(0, Math.min(1, t));

    let idx = 0;
    for (let i = 0; i < this.primaryProfile.length; i++) {
      if (this.primaryProfile[i].t >= clampedT) {
        idx = i;
        break;
      }
      idx = i;
    }
    const sample = this.primaryProfile[idx];

    const posA = this.primaryCurve.getPointAt(clampedT);
    const dirA = this.primaryCurve.getTangentAt(clampedT);
    const tB = Math.max(0, clampedT - 0.015);
    const posB = this.primaryCurve.getPointAt(tB);
    const dirB = this.primaryCurve.getTangentAt(tB);

    return { sample, posA, dirA, posB, dirB };
  }

  getCameraFrameAtProgress(t) {
    if (!this.primaryCurve) return null;
    const clampedT = Math.max(0, Math.min(1, t));
    const pt = this.primaryCurve.getPointAt(clampedT);
    const tan = this.primaryCurve.getTangentAt(clampedT);
    const horiz = new THREE.Vector3(tan.x, 0, tan.z).normalize();
    if (horiz.lengthSq() < 0.01) horiz.set(1, 0, 0);

    const side = new THREE.Vector3(-horiz.z, 0, horiz.x);
    const camPos = pt
      .clone()
      .addScaledVector(horiz, -11.5)
      .addScaledVector(side, 8.5)
      .add(new THREE.Vector3(0, 8.2, 0));

    const lookAt = pt.clone().addScaledVector(horiz, 2.8).add(new THREE.Vector3(0, 0.5, 0));
    return { camPos, lookAt };
  }
}
