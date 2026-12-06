import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon, toonUnique, gableGeometry, seededRandom, addInstancedOutline, LOW_POWER } from '../toon.js';

/**
 * Dorpjes van chaletjes (crème muren, rode/bruine/leien daken) rond de echte dorpskernen.
 * Vensters gloeien warm op bij alpengloed en 's nachts.
 */

const WALLS = ['#fff3df', '#f8e7c9', '#ffe9da', '#f1e4d2', '#fbf6ee'];
const ROOFS = ['#d4574a', '#b9583f', '#8e5b45', '#6b7393', '#c9654b'];

export class Villages {
  constructor(model, villages = []) {
    this.group = new THREE.Group();
    this.group.name = 'villages';

    const rand = seededRandom(`villages-${model.sceneId}`);
    const houses = [];
    for (const village of villages) {
      const c = model.latLonToWorld(village.lat, village.lon);
      const radius = village.radius * model.metersToWorld;
      let placed = 0;
      for (let tries = 0; placed < village.houses && tries < village.houses * 50; tries++) {
        const a = rand() * Math.PI * 2;
        const rr = Math.sqrt(rand()) * radius;
        const x = c.x + Math.cos(a) * rr;
        const z = c.z + Math.sin(a) * rr;
        if (!model.contains(x, z, 0.6)) continue;
        const elev = model.elevAtWorld(x, z);
        if (elev > 1900 || model.slopeAtWorld(x, z) > 18) continue;
        if (houses.some((h) => (h.x - x) ** 2 + (h.z - z) ** 2 < 0.42)) continue;
        // gevel met vensters naar het dal, zoals echte chalets
        const gx = model.surfaceY(x + 0.3, z) - model.surfaceY(x - 0.3, z);
        const gz = model.surfaceY(x, z + 0.3) - model.surfaceY(x, z - 0.3);
        const rot = Math.hypot(gx, gz) > 0.01 ? Math.atan2(gx, gz) : rand() * Math.PI;
        houses.push({
          x,
          z,
          y: model.elevToY(elev),
          rot: rot + (rand() - 0.5) * 0.3,
          s: 0.8 + rand() * 0.45,
          wall: WALLS[Math.floor(rand() * WALLS.length)],
          roof: ROOFS[Math.floor(rand() * ROOFS.length)],
        });
        placed++;
      }
    }
    this.count = houses.length;

    const wallGeo = new THREE.BoxGeometry(0.46, 0.42, 0.38);
    wallGeo.translate(0, 0.13, 0);
    const roofGeo = gableGeometry(0.58, 0.26, 0.5);
    roofGeo.translate(0, 0.34, 0);
    const winA = new THREE.BoxGeometry(0.09, 0.09, 0.4);
    winA.translate(-0.1, 0.18, 0);
    const winB = winA.clone();
    winB.translate(0.2, 0, 0);
    const winGeo = mergeGeometries([winA, winB]);

    this.windowMaterial = toonUnique('#4a5a80', { emissive: new THREE.Color('#ffc861'), emissiveIntensity: 0 });

    this.walls = this.#instanced(wallGeo, toon('#ffffff'), houses, (h) => h.wall);
    this.roofs = this.#instanced(roofGeo, toon('#ffffff'), houses, (h) => h.roof);
    this.windows = this.#instanced(winGeo, this.windowMaterial, houses, null);
    if (!LOW_POWER) {
      addInstancedOutline(this.walls, 0.022);
      addInstancedOutline(this.roofs, 0.022);
    }
  }

  #instanced(geometry, material, houses, colorOf) {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, houses.length));
    mesh.count = houses.length;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const col = new THREE.Color();
    houses.forEach((h, i) => {
      q.setFromAxisAngle(up, h.rot);
      p.set(h.x, h.y - 0.02, h.z);
      s.setScalar(h.s);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      if (colorOf) mesh.setColorAt(i, col.set(colorOf(h)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    this.group.add(mesh);
    return mesh;
  }

  /** 0 = dag, 1 = volle nacht. */
  setNight(amount) {
    this.windowMaterial.emissiveIntensity = amount * 1.8;
  }

  dispose() {
    for (const mesh of [this.walls, this.roofs, this.windows]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.windowMaterial.dispose();
  }
}
