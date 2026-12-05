import * as THREE from 'three';

/**
 * Strakke precisie-vectorroutelijn die exact over de zoom-14 DEM-kammen loopt,
 * plus een geanimeerde lichtparel langs het actieve klimtraject en vlotte drone-tracking.
 */

export class RouteManager {
  constructor(terrainModel, sceneConfig) {
    this.terrain = terrainModel;
    this.config = sceneConfig;
    this.group = new THREE.Group();
    this.routeMeshes = new Map();
    this.primaryCurve = null;
    this.primaryProfile = [];

    this._buildRoutes();
    this._buildPrimaryProfile();
    this._buildPulseBead();
  }

  _buildRoutes() {
    this.group.clear();
    this.routeMeshes.clear();

    for (const r of this.config.routes) {
      const densePts = [];
      for (let i = 0; i < r.waypoints.length - 1; i++) {
        const [latA, lonA] = r.waypoints[i];
        const [latB, lonB] = r.waypoints[i + 1];
        const steps = 24;
        for (let s = 0; s < steps; s++) {
          const f = s / steps;
          densePts.push(this.terrain.latLonToWorld(latA + (latB - latA) * f, lonA + (lonB - lonA) * f, 0.2));
        }
      }
      const last = r.waypoints[r.waypoints.length - 1];
      densePts.push(this.terrain.latLonToWorld(last[0], last[1], 0.2));

      const curve = new THREE.CatmullRomCurve3(densePts, false, 'catmullrom', 0.2);
      const tubularSegments = Math.max(120, densePts.length * 2);

      // Precision core vector line
      const tubeGeo = new THREE.TubeGeometry(curve, tubularSegments, 0.14, 8, false);
      const mat = new THREE.MeshStandardMaterial({
        color: r.color,
        emissive: r.color,
        emissiveIntensity: 0.45,
        roughness: 0.28,
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(tubeGeo, mat);

      // Thin subtle crisp casing for contrast on white snow
      const casingGeo = new THREE.TubeGeometry(curve, tubularSegments, 0.20, 8, false);
      const casingMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.55,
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
      for (const wp of rObj.waypoints) {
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
      const subSteps = 16;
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

    const curvePts = this.primaryProfile.map((s) => this.terrain.latLonToWorld(s.lat, s.lon, 0.22));
    this.primaryCurve = new THREE.CatmullRomCurve3(curvePts);
  }

  _buildPulseBead() {
    this.pulseBead = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 })
    );
    this.group.add(this.pulseBead);
  }

  update(timeSec) {
    if (!this.primaryCurve || !this.pulseBead) return;
    const t = (timeSec * 0.085) % 1.0;
    const pt = this.primaryCurve.getPointAt(t);
    this.pulseBead.position.copy(pt);
  }

  highlightRoute(activeRouteId) {
    for (const [id, entry] of this.routeMeshes.entries()) {
      const isFocused = !activeRouteId || id === activeRouteId;
      entry.mat.opacity = isFocused ? 0.98 : 0.25;
      entry.casingMat.opacity = isFocused ? 0.65 : 0.14;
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
    const tB = Math.max(0, clampedT - 0.02);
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
      .addScaledVector(horiz, -13.0)
      .addScaledVector(side, 9.5)
      .add(new THREE.Vector3(0, 9.5, 0));

    const lookAt = pt.clone().addScaledVector(horiz, 3.0).add(new THREE.Vector3(0, 0.8, 0));
    return { camPos, lookAt };
  }
}
