import * as THREE from 'three';

/**
 * Hoogtemodel van één massief: decodeert het DEM-raster en vertaalt tussen
 * GPS (lat/lon), hoogte in meters en wereldcoördinaten van de 3D-scène.
 *
 * Wereld: x = oost, z = zuid (noorden is -z), y = hoogte. De lange zijde van het
 * gebied is WORLD_SIZE eenheden; hoogtes worden licht overdreven voor de cartoon-look.
 */

export const WORLD_SIZE = 128;
export const VERTICAL_EXAGGERATION = 1.22;

function decodeDem(entry) {
  const bin = atob(entry.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const u16 = new Uint16Array(bytes.buffer);
  const out = new Float32Array(u16.length);
  for (let i = 0; i < u16.length; i++) out[i] = u16[i] * 0.1;
  return out;
}

/** Binomiale [1 2 1] blur, `passes` keer, randen geklemd. */
export function blurGrid(src, cols, rows, passes = 1) {
  let a = Float32Array.from(src);
  let b = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let r = 0; r < rows; r++) {
      const o = r * cols;
      for (let c = 0; c < cols; c++) {
        const l = a[o + Math.max(0, c - 1)];
        const rr = a[o + Math.min(cols - 1, c + 1)];
        b[o + c] = (l + 2 * a[o + c] + rr) * 0.25;
      }
    }
    for (let r = 0; r < rows; r++) {
      const up = Math.max(0, r - 1) * cols;
      const dn = Math.min(rows - 1, r + 1) * cols;
      const o = r * cols;
      for (let c = 0; c < cols; c++) a[o + c] = (b[up + c] + 2 * b[o + c] + b[dn + c]) * 0.25;
    }
  }
  return a;
}

export class TerrainModel {
  constructor(sceneId, entry) {
    this.sceneId = sceneId;
    this.cols = entry.cols;
    this.rows = entry.rows;
    this.bounds = entry.bounds;

    // Eén zachte blur-pass: rondere, "geboetseerde" vormen zonder de herkenbare graten te verliezen.
    this.elev = blurGrid(decodeDem(entry), this.cols, this.rows, 1);
    let min = Infinity;
    let max = -Infinity;
    for (const e of this.elev) {
      if (e < min) min = e;
      if (e > max) max = e;
    }
    this.minElev = min;
    this.maxElev = max;

    this.metersToWorld = WORLD_SIZE / Math.max(entry.widthMeters, entry.depthMeters);
    this.heightScale = this.metersToWorld * VERTICAL_EXAGGERATION;
    this.worldW = entry.widthMeters * this.metersToWorld;
    this.worldD = entry.depthMeters * this.metersToWorld;
    this.midLatRad = ((this.bounds.latMin + this.bounds.latMax) / 2) * (Math.PI / 180);
  }

  /** Hoogte in meters op raster-coördinaten (bilineair). */
  elevAtGrid(u, v) {
    const cu = Math.max(0, Math.min(this.cols - 1.0001, u));
    const cv = Math.max(0, Math.min(this.rows - 1.0001, v));
    const c0 = Math.floor(cu);
    const r0 = Math.floor(cv);
    const wu = cu - c0;
    const wv = cv - r0;
    const i = r0 * this.cols + c0;
    const e = this.elev;
    return (e[i] * (1 - wu) + e[i + 1] * wu) * (1 - wv) + (e[i + this.cols] * (1 - wu) + e[i + this.cols + 1] * wu) * wv;
  }

  sampleElevation(lat, lon) {
    const { latMin, latMax, lonMin, lonMax } = this.bounds;
    return this.elevAtGrid(((lon - lonMin) / (lonMax - lonMin)) * (this.cols - 1), ((latMax - lat) / (latMax - latMin)) * (this.rows - 1));
  }

  elevToY(elevM) {
    return (elevM - this.minElev) * this.heightScale;
  }

  latLonToWorld(lat, lon, yOffset = 0, target = new THREE.Vector3()) {
    const { latMin, latMax, lonMin, lonMax } = this.bounds;
    const x = ((lon - lonMin) / (lonMax - lonMin) - 0.5) * this.worldW;
    const z = ((latMax - lat) / (latMax - latMin) - 0.5) * this.worldD;
    return target.set(x, this.elevToY(this.sampleElevation(lat, lon)) + yOffset, z);
  }

  /** Hoogte (in meters) onder een wereldpunt. */
  elevAtWorld(x, z) {
    return this.elevAtGrid((x / this.worldW + 0.5) * (this.cols - 1), (z / this.worldD + 0.5) * (this.rows - 1));
  }

  /** Wereld-y van het oppervlak onder (x, z). */
  surfaceY(x, z) {
    return this.elevToY(this.elevAtWorld(x, z));
  }

  /** Helling in graden onder een wereldpunt. */
  slopeAtWorld(x, z) {
    const d = 0.35;
    const dx = (this.surfaceY(x + d, z) - this.surfaceY(x - d, z)) / (2 * d);
    const dz = (this.surfaceY(x, z + d) - this.surfaceY(x, z - d)) / (2 * d);
    return THREE.MathUtils.radToDeg(Math.atan(Math.hypot(dx, dz) / VERTICAL_EXAGGERATION));
  }

  /** UV (zoals de terreintexturen) voor een wereldpunt. */
  uvAtWorld(x, z) {
    return [x / this.worldW + 0.5, 0.5 - z / this.worldD];
  }

  contains(x, z, margin = 0) {
    return Math.abs(x) <= this.worldW / 2 - margin && Math.abs(z) <= this.worldD / 2 - margin;
  }

  /** Afstand in meters tussen twee GPS-punten (vlakke benadering, ruim voldoende hier). */
  distanceM(latA, lonA, latB, lonB) {
    return Math.hypot((latB - latA) * 111320, (lonB - lonA) * 111320 * Math.cos(this.midLatRad));
  }
}
