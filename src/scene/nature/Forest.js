import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonUnique, seededRandom, addInstancedOutline, LOW_POWER } from '../toon.js';

/**
 * Cartoonbossen: sparren (gestapelde kegels) waar de satelliet echt bos zag,
 * plus ronde loofboompjes in de lage dalen. Alles instanced: één draw call per soort.
 */

function paint(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function pineGeometry() {
  const trunk = new THREE.CylinderGeometry(0.05, 0.065, 0.26, 5, 1, true);
  trunk.translate(0, 0.1, 0);
  const parts = [paint(trunk, '#7a5236')];
  for (const [r, h, y, col] of [
    [0.34, 0.46, 0.38, '#3d9653'],
    [0.27, 0.4, 0.62, '#45a35b'],
    [0.19, 0.34, 0.84, '#51b265'],
  ]) {
    const cone = new THREE.ConeGeometry(r, h, 7, 1, true);
    cone.translate(0, y, 0);
    parts.push(paint(cone, col));
  }
  return mergeGeometries(parts);
}

function roundTreeGeometry() {
  const trunk = new THREE.CylinderGeometry(0.045, 0.06, 0.34, 5, 1, true);
  trunk.translate(0, 0.14, 0);
  const crown = new THREE.IcosahedronGeometry(0.3, 1);
  // (icosaëder heeft geen bodem; open stam spaart driehoeken)
  crown.scale(1, 0.92, 1);
  crown.translate(0, 0.55, 0);
  // IcosahedronGeometry is niet geïndexeerd; trunk wel → beide naar non-indexed.
  return mergeGeometries([paint(trunk.toNonIndexed(), '#7a5236'), paint(crown, '#7cc35a')]);
}

const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Forest {
  constructor(model, styleMap) {
    this.group = new THREE.Group();
    this.group.name = 'forest';

    const rand = seededRandom(`forest-${model.sceneId}`);
    const spacing = LOW_POWER ? 0.8 : 0.6;
    const pines = [];
    const rounds = [];
    const { worldW, worldD } = model;

    for (let z = -worldD / 2 + spacing / 2; z < worldD / 2; z += spacing) {
      for (let x = -worldW / 2 + spacing / 2; x < worldW / 2; x += spacing) {
        const px = x + (rand() - 0.5) * spacing * 0.9;
        const pz = z + (rand() - 0.5) * spacing * 0.9;
        if (!model.contains(px, pz, 0.35)) continue;
        const [u, v] = model.uvAtWorld(px, pz);
        const { forest } = styleMap.sample(u, v);
        if (forest < 0.5 + rand() * 0.22) continue;
        const elev = model.elevAtWorld(px, pz);
        if (elev > 2150) continue;
        if (model.slopeAtWorld(px, pz) > 40) continue;
        const shrink = 1 - smoothstep(1650, 2150, elev) * 0.4;
        const tree = { x: px, y: model.elevToY(elev) - 0.04, z: pz, s: (0.58 + rand() * 0.34) * shrink, r: rand() };
        if (elev < 1300 && rand() < 0.3) rounds.push(tree);
        else pines.push(tree);
      }
    }

    const maxPines = LOW_POWER ? 6500 : 16000;
    this.pines = this.#instanced(pineGeometry(), thin(pines, maxPines, rand), rand, 0.035);
    this.rounds = this.#instanced(roundTreeGeometry(), thin(rounds, 2500, rand), rand, 0.03);
    this.count = this.pines.count + this.rounds.count;
  }

  #instanced(geometry, trees, rand, outlineWidth) {
    const material = toonUnique('#ffffff', { vertexColors: true });
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, trees.length));
    mesh.count = trees.length;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();
    trees.forEach((t, i) => {
      q.setFromAxisAngle(up, t.r * Math.PI * 2);
      s.set(t.s, t.s * (0.9 + rand() * 0.25), t.s);
      p.set(t.x, t.y, t.z);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      const k = 0.86 + rand() * 0.22;
      tint.setRGB(k * (0.96 + rand() * 0.08), k, k * (0.94 + rand() * 0.08));
      mesh.setColorAt(i, tint);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = !LOW_POWER;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    if (!LOW_POWER && trees.length) addInstancedOutline(mesh, outlineWidth);
    this.group.add(mesh);
    return mesh;
  }

  dispose() {
    for (const mesh of [this.pines, this.rounds]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
}

function thin(list, max, rand) {
  if (list.length <= max) return list;
  const keep = max / list.length;
  return list.filter(() => rand() < keep);
}
