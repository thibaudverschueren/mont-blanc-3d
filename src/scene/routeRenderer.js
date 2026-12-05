import * as THREE from 'three';

/**
 * Tekent echte slingerende OpenStreetMap haarspeldbochten, spoorwegcurves,
 * zwevende kabelbanen en gletsjerroutes nauwkeurig over het 1:1 DEM-terrein,
 * inclusief volledige Heen- en Terugweg + live actuele wandeluren per positie.
 */

export class RouteManager {
  constructor(terrainModel, sceneConfig, realRoutes = {}, activeProfileId = null) {
    this.terrain = terrainModel;
    this.config = sceneConfig;
    this.realRoutes = realRoutes || {};
    this.activeProfileId = activeProfileId || sceneConfig.defaultRouteProfile || null;

    this.group = new THREE.Group();
    this.routeMeshes = new Map();
    this.primaryCurve = null;
    this.returnCurve = null;
    this.returnOverlayMesh = null;
    this.returnOverlayMat = null;
    this.primaryProfile = [];
    this.routeTotals = {
      ascentWalkMin: 0,
      descentWalkMin: 0,
      totalWalkMin: 0,
      ascentTransitMin: 0,
      descentTransitMin: 0,
      totalDistKm: 0,
    };

    this._buildRoutes();
    this._buildPulseBead();
    this.setRouteProfile(this.activeProfileId);
  }

  _getActiveProfileConfig() {
    if (this.config.routeProfiles) {
      const id = this.activeProfileId && this.config.routeProfiles[this.activeProfileId]
        ? this.activeProfileId
        : this.config.defaultRouteProfile;
      return this.config.routeProfiles[id];
    }
    return {
      id: 'default',
      routeIds: this.config.primaryRouteIds || this.config.routes.map((r) => r.id),
      extraRouteIds: [],
    };
  }

  _getRouteWaypoints(routeObj) {
    const osmPts = this.realRoutes[routeObj.id];
    if (Array.isArray(osmPts) && osmPts.length >= 2) {
      return osmPts;
    }
    return routeObj.waypoints;
  }

  _densifyWaypointsToWorld(pts, yOffset = 0.16, kind = 'climb') {
    const densePts = [];
    const midLatRad = (this.terrain.bounds.latMin + this.terrain.bounds.latMax) * 0.5 * (Math.PI / 180);

    if (kind === 'cablecar') {
      // Cable car spans straight in aerial catenary lines between stations
      for (let i = 0; i < pts.length - 1; i++) {
        const [latA, lonA] = pts[i];
        const [latB, lonB] = pts[i + 1];
        const pA = this.terrain.latLonToWorld(latA, lonA, 0.55);
        const pB = this.terrain.latLonToWorld(latB, lonB, 0.55);
        const segMeters = Math.hypot((latB - latA) * 111320, (lonB - lonA) * 111320 * Math.cos(midLatRad));
        const steps = Math.max(8, Math.min(36, Math.ceil(segMeters / 85)));
        for (let s = 0; s < steps; s++) {
          const f = s / steps;
          const pt = pA.clone().lerp(pB, f);
          const sag = Math.sin(f * Math.PI) * Math.min(0.65, segMeters * 0.00028);
          const groundY = this.terrain.latLonToWorld(latA + (latB - latA) * f, lonA + (lonB - lonA) * f, 0.45).y;
          pt.y = Math.max(groundY, pt.y - sag);
          densePts.push(pt);
        }
      }
      const last = pts[pts.length - 1];
      densePts.push(this.terrain.latLonToWorld(last[0], last[1], 0.55));
      return densePts;
    }

    for (let i = 0; i < pts.length - 1; i++) {
      const [latA, lonA] = pts[i];
      const [latB, lonB] = pts[i + 1];
      const segMeters = Math.hypot((latB - latA) * 111320, (lonB - lonA) * 111320 * Math.cos(midLatRad));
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
    this.routeMeshes.clear();

    for (const r of this.config.routes) {
      const wps = this._getRouteWaypoints(r);
      const isRail = r.kind === 'rail';
      const isCable = r.kind === 'cablecar';
      const densePts = this._densifyWaypointsToWorld(wps, isCable ? 0.5 : 0.16, r.kind);
      const curve = new THREE.CatmullRomCurve3(densePts, false, 'centripetal', isCable ? 0.05 : 0.12);
      const tubularSegments = Math.max(120, Math.min(900, densePts.length * 2));

      const coreRadius = isCable ? 0.06 : isRail ? 0.095 : 0.105;
      const casingRadius = isCable ? 0.092 : isRail ? 0.135 : 0.148;

      const tubeGeo = new THREE.TubeGeometry(curve, tubularSegments, coreRadius, 7, false);
      const mat = new THREE.MeshStandardMaterial({
        color: r.color,
        emissive: r.color,
        emissiveIntensity: isCable ? 0.38 : isRail ? 0.34 : 0.56,
        roughness: 0.26,
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(tubeGeo, mat);

      const casingGeo = new THREE.TubeGeometry(curve, tubularSegments, casingRadius, 7, false);
      const casingMat = new THREE.MeshBasicMaterial({
        color: isCable ? 0xf8fafc : 0x0f172a,
        transparent: true,
        opacity: isCable ? 0.26 : isRail ? 0.24 : 0.28,
      });
      const casingMesh = new THREE.Mesh(casingGeo, casingMat);

      this.group.add(casingMesh);
      this.group.add(mesh);
      this.routeMeshes.set(r.id, { route: r, curve, mesh, casingMesh, mat, casingMat });
    }
  }

  setRouteProfile(profileId) {
    if (this.config.routeProfiles && profileId && this.config.routeProfiles[profileId]) {
      this.activeProfileId = profileId;
    }
    const profile = this._getActiveProfileConfig();
    this.activeProfileId = profile.id;

    const mainSet = new Set(profile.routeIds || []);
    const extraSet = new Set(profile.extraRouteIds || []);

    for (const [id, entry] of this.routeMeshes.entries()) {
      const isMain = mainSet.has(id);
      const isExtra = extraSet.has(id);
      entry.mesh.visible = isMain || isExtra;
      entry.casingMesh.visible = isMain || isExtra;
      entry.isMain = isMain;
      entry.isExtra = isExtra;
    }

    // Compute stable open-valley viewing side from route's default scenic camera
    const camCfg = profile.defaultCamera || this.config.defaultCamera;
    if (camCfg && camCfg.pos && camCfg.target) {
      this.scenicDir = new THREE.Vector3(camCfg.pos[0] - camCfg.target[0], 0, camCfg.pos[2] - camCfg.target[2]).normalize();
    } else {
      this.scenicDir = new THREE.Vector3(-0.7, 0, 0.7).normalize();
    }

    this.highlightRoute(null);
    this._buildPrimaryProfile(profile);
  }

  _buildPrimaryProfile(profile) {
    this.primaryProfile = [];
    if (this.returnOverlayMesh) {
      this.group.remove(this.returnOverlayMesh);
      this.returnOverlayMesh.geometry.dispose();
      this.returnOverlayMesh = null;
    }

    const routeIds = profile.routeIds || this.config.routes.map((r) => r.id);
    const midLatRad = (this.terrain.bounds.latMin + this.terrain.bounds.latMax) * 0.5 * (Math.PI / 180);

    const samplePass = (idsToRun, phase) => {
      const passSamples = [];
      let dirWalkMin = 0;
      let dirTransitMin = 0;
      let passGainM = 0;
      let passLossM = 0;
      let passDistKm = 0;

      for (const rid of idsToRun) {
        const rObj = this.config.routes.find((r) => r.id === rid);
        if (!rObj) continue;
        const rawWps = this._getRouteWaypoints(rObj);
        const wps = phase === 'terug' ? [...rawWps].reverse() : rawWps;
        const isTransit = rObj.kind === 'rail' || rObj.kind === 'cablecar';
        const segTotalMin = phase === 'heen' ? (rObj.ascentMin ?? 120) : (rObj.descentMin ?? 90);

        const segPts = [];
        for (let i = 0; i < wps.length - 1; i++) {
          const [latA, lonA] = wps[i];
          const [latB, lonB] = wps[i + 1];
          const segM = Math.hypot((latB - latA) * 111320, (lonB - lonA) * 111320 * Math.cos(midLatRad));
          const subSteps = Math.max(2, Math.min(22, Math.ceil(segM / (isTransit ? 95 : 48))));
          for (let s = 0; s < subSteps; s++) {
            const f = s / subSteps;
            const lat = latA + (latB - latA) * f;
            const lon = lonA + (lonB - lonA) * f;
            const elev = this.terrain.sampleElevation(lat, lon);
            segPts.push({ lat, lon, elev, f });
          }
        }
        const lastWp = wps[wps.length - 1];
        segPts.push({ lat: lastWp[0], lon: lastWp[1], elev: this.terrain.sampleElevation(lastWp[0], lastWp[1]) });

        // Compute arc effort weights across segPts so minutes track terrain realistically
        const effWeights = [0];
        let totalEff = 0;
        let lastElev = segPts[0].elev;
        let lastLat = segPts[0].lat;
        let lastLon = segPts[0].lon;
        for (let k = 1; k < segPts.length; k++) {
          const dHorizKm = Math.hypot((segPts[k].lat - lastLat) * 111.32, (segPts[k].lon - lastLon) * 111.32 * Math.cos(midLatRad));
          const dElev = segPts[k].elev - lastElev;
          const effort = isTransit ? Math.max(0.01, dHorizKm) : Math.max(0.02, dHorizKm * 0.45 + Math.abs(dElev) * 0.0022);
          totalEff += effort;
          effWeights.push(totalEff);
          lastElev = segPts[k].elev;
          lastLat = segPts[k].lat;
          lastLon = segPts[k].lon;
        }
        totalEff = totalEff || 1;

        for (let k = 0; k < segPts.length; k++) {
          if (k === 0 && passSamples.length > 0) continue;
          const pt = segPts[k];
          const frac = effWeights[k] / totalEff;
          const stageElapsedMin = frac * segTotalMin;

          if (passSamples.length > 0) {
            const prev = passSamples[passSamples.length - 1];
            passDistKm += Math.hypot((pt.lat - prev.lat) * 111.32, (pt.lon - prev.lon) * 111.32 * Math.cos(midLatRad));
            const dz = pt.elev - prev.elev;
            if (dz > 0) passGainM += dz;
            else passLossM += -dz;
          }

          passSamples.push({
            lat: pt.lat,
            lon: pt.lon,
            elev: pt.elev,
            distKm: passDistKm,
            phase,
            routeId: rid,
            kind: rObj.kind || 'climb',
            isTransit,
            color: rObj.color,
            stageName: rObj.name,
            stageElapsedMin,
            stageTotalMin: segTotalMin,
            dirWalkMin: dirWalkMin + (isTransit ? 0 : stageElapsedMin),
            dirTransitMin: dirTransitMin + (isTransit ? stageElapsedMin : 0),
            gainM: passGainM,
            lossM: passLossM,
          });
        }

        if (isTransit) dirTransitMin += segTotalMin;
        else dirWalkMin += segTotalMin;
      }
      return { passSamples, dirWalkMin, dirTransitMin, passDistKm, passGainM, passLossM };
    };

    const up = samplePass(routeIds, 'heen');
    const down = samplePass([...routeIds].reverse(), 'terug');

    // Normalize ascent strictly to t in [0.0, 0.50] and descent strictly to t in [0.50, 1.00]
    const upMaxDist = up.passSamples.length > 0 ? Math.max(0.01, up.passSamples[up.passSamples.length - 1].distKm) : 1;
    const downMaxDist = down.passSamples.length > 0 ? Math.max(0.01, down.passSamples[down.passSamples.length - 1].distKm) : 1;

    const upNorm = up.passSamples.map((s) => ({
      ...s,
      t: (s.distKm / upMaxDist) * 0.5,
      cumWalkMin: s.dirWalkMin,
      cumTransitMin: s.dirTransitMin,
    }));

    const downNorm = down.passSamples.map((s) => ({
      ...s,
      t: 0.5 + (s.distKm / downMaxDist) * 0.5,
      distKm: upMaxDist + s.distKm,
      cumWalkMin: up.dirWalkMin + s.dirWalkMin,
      cumTransitMin: up.dirTransitMin + s.dirTransitMin,
      gainM: up.passGainM + s.gainM,
      lossM: up.passLossM + s.lossM,
    }));

    // Merge seamlessly at summit (skip duplicate start vertex of downNorm so t stays monotonic)
    this.primaryProfile = upNorm.concat(downNorm.slice(1));
    this.routeTotals = {
      ascentWalkMin: up.dirWalkMin,
      descentWalkMin: down.dirWalkMin,
      totalWalkMin: up.dirWalkMin + down.dirWalkMin,
      ascentTransitMin: up.dirTransitMin,
      descentTransitMin: down.dirTransitMin,
      totalDistKm: upMaxDist + downMaxDist,
    };

    const getSampleWorldPt = (s, baseOffset = 0.2) => {
      if (s.kind === 'cablecar') {
        return this.terrain.latLonToWorld(s.lat, s.lon, 0.55);
      }
      return this.terrain.latLonToWorld(s.lat, s.lon, baseOffset);
    };

    const curvePts = this.primaryProfile.map((s) => getSampleWorldPt(s, 0.2));
    this.primaryCurve = new THREE.CatmullRomCurve3(curvePts, false, 'centripetal', 0.10);

    // Subtle cool-cyan return route overlay (fades in when climbers are in Terug phase!)
    const downCurvePts = downNorm.map((s) => getSampleWorldPt(s, 0.27));
    if (downCurvePts.length >= 2) {
      this.returnCurve = new THREE.CatmullRomCurve3(downCurvePts, false, 'centripetal', 0.10);
      const retGeo = new THREE.TubeGeometry(this.returnCurve, Math.max(180, Math.min(600, downCurvePts.length * 2)), 0.12, 7, false);
      this.returnOverlayMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.65,
        roughness: 0.25,
        transparent: true,
        opacity: 0.0,
      });
      this.returnOverlayMesh = new THREE.Mesh(retGeo, this.returnOverlayMat);
      this.group.add(this.returnOverlayMesh);
    }
  }

  /**
   * Zoekt de exacte route-voortgang t in [0, 1] voor een specifiek GPS-punt en fase ('heen' | 'terug').
   */
  findNearestProgress(lat, lon, phase = 'heen') {
    if (!this.primaryProfile.length) return 0;
    const pool = this.primaryProfile.filter((s) => s.phase === phase);
    const searchPool = pool.length ? pool : this.primaryProfile;
    let bestT = 0;
    let bestDist = Infinity;
    for (const s of searchPool) {
      const d = (s.lat - lat) ** 2 + (s.lon - lon) ** 2;
      if (d < bestDist) {
        bestDist = d;
        bestT = s.t;
      }
    }
    return bestT;
  }

  _buildPulseBead() {
    this.pulseBeadMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88 });
    this.pulseBead = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), this.pulseBeadMat);
    this.group.add(this.pulseBead);
  }

  update(timeSec) {
    if (!this.primaryCurve || !this.pulseBead) return;
    const t = (timeSec * 0.036) % 1.0;
    const pt = this.primaryCurve.getPointAt(t);
    this.pulseBead.position.copy(pt);
    // Shift pulse bead color cleanly: warm snow-white on ascent, cool ice-cyan on descent
    this.pulseBeadMat.color.setHex(t >= 0.5 ? 0x7dd3fc : 0xffffff);
  }

  highlightRoute(activeRouteId) {
    for (const [id, entry] of this.routeMeshes.entries()) {
      if (!entry.mesh.visible) continue;
      if (activeRouteId) {
        const isFocused = id === activeRouteId;
        entry.mat.opacity = isFocused ? 0.98 : 0.22;
        entry.casingMat.opacity = isFocused ? 0.34 : 0.08;
      } else {
        entry.mat.opacity = entry.isExtra ? 0.45 : 0.96;
        entry.casingMat.opacity = entry.isExtra ? 0.14 : 0.28;
      }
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
    // Keep Team B cleanly on the same side of the summit turn (t = 0.50)
    const minLagT = clampedT < 0.5 ? 0.0 : 0.503;
    const tB = Math.max(minLagT, clampedT - 0.009);
    const posB = this.primaryCurve.getPointAt(tB);
    const dirB = this.primaryCurve.getTangentAt(tB);

    // Highlight cool return track when descending
    if (this.returnOverlayMat) {
      this.returnOverlayMat.opacity = sample.phase === 'terug' ? 0.78 : 0.0;
    }

    return { sample, posA, dirA, posB, dirB, totals: this.routeTotals };
  }

  getCameraFrameAtProgress(t) {
    if (!this.primaryCurve) return null;
    const clampedT = Math.max(0, Math.min(1, t));
    const pt = this.primaryCurve.getPointAt(clampedT);

    // Wide macro heading stays inside [0, 0.5] on Heen and [0.5, 1.0] on Terug so hairpins never whip the camera!
    const halfMin = clampedT < 0.5 ? 0.0 : 0.5;
    const halfMax = clampedT < 0.5 ? 0.5 : 1.0;
    const tBack = Math.max(halfMin, clampedT - 0.055);
    const tFwd = Math.min(halfMax, clampedT + 0.055);
    const pBack = this.primaryCurve.getPointAt(tBack);
    const pFwd = this.primaryCurve.getPointAt(tFwd);

    const macroHoriz = new THREE.Vector3(pFwd.x - pBack.x, 0, pFwd.z - pBack.z);
    if (macroHoriz.lengthSq() < 0.01) {
      macroHoriz.set(1, 0, 0);
    } else {
      macroHoriz.normalize();
    }

    // Choose the side perpendicular to macro trail that faces toward the open scenic valley
    const leftSide = new THREE.Vector3(-macroHoriz.z, 0, macroHoriz.x);
    const sideDot = this.scenicDir ? leftSide.dot(this.scenicDir) : 1;
    const valleySide = sideDot >= 0 ? leftSide : leftSide.multiplyScalar(-1);

    // Blend macro behind vector + open valley vantage so camera keeps constant cinematic framing without swinging behind peaks
    const offsetDir = new THREE.Vector3()
      .addScaledVector(macroHoriz, -0.58)
      .addScaledVector(valleySide, 0.82)
      .normalize();

    const camPos = pt
      .clone()
      .addScaledVector(offsetDir, 10.6)
      .add(new THREE.Vector3(0, 6.2, 0));

    // Guarantee terrain clearance so camera NEVER dips inside a mountain ridge
    const groundY = this.terrain.worldToSurfaceY(camPos.x, camPos.z);
    camPos.y = Math.max(camPos.y, groundY + 4.8);

    const lookAt = pt.clone().addScaledVector(macroHoriz, 1.2).add(new THREE.Vector3(0, 0.55, 0));
    return { camPos, lookAt };
  }
}
