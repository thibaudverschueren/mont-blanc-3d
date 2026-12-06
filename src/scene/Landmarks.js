import * as THREE from 'three';
import { toon, toonUnique, addOutlines, part, gableGeometry } from './toon.js';

/**
 * Herkenbare cartoonversies van de hutten en bakens (Goûter-ei, Cosmiques, Vallot,
 * Aiguille du Midi, tandradbaan, …) plus kleurige kaartspelden voor gevarenzones e.d.
 */

export const TYPE_COLORS = {
  summit: '#ff6b4a',
  hut: '#f08c2e',
  hazard: '#ff6b4a',
  shelter: '#f5a524',
  transport: '#3b82f6',
  training: '#06b6d4',
  peak: '#8b5cf6',
  valley: '#22a06b',
};

const M = {
  wood: () => toon('#b07a4f'),
  woodDark: () => toon('#7f5539'),
  stone: () => toon('#9b93ad'),
  stoneDark: () => toon('#746c88'),
  metal: () => toon('#d6deea'),
  metalDark: () => toon('#7f8ca6'),
  red: () => toon('#e0544b'),
  cream: () => toon('#fff4e2'),
  white: () => toon('#fbfcff'),
  slate: () => toon('#5d6a8c'),
  snow: () => toon('#f7fbff'),
  glass: () => toon('#3d4c70'),
  ice: () => toon('#a9def5'),
  blue: () => toon('#2f80ed'),
  gold: () => toon('#f3c24f'),
};

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg);

export class Landmarks {
  constructor(model, scene) {
    this.model = model;
    this.group = new THREE.Group();
    this.group.name = 'landmarks';
    this.entries = new Map();
    this.hitTargets = [];
    this.flags = [];
    this.bobbers = [];
    this.windowMaterial = toonUnique('#4a5a80', { emissive: new THREE.Color('#ffc861'), emissiveIntensity: 0.05 });

    for (const lm of scene.landmarks) {
      const g = new THREE.Group();
      const builder = this[`build_${lm.model}`] || this.build_minimalNode;
      const scale = builder.call(this, g, lm) ?? 0.72;
      addOutlines(g, lm.model === 'minimalNode' ? 0.025 : 0.04);
      g.scale.setScalar(scale);
      g.position.copy(model.latLonToWorld(lm.lat, lm.lon));
      g.userData.landmarkId = lm.id;

      const hit = new THREE.Mesh(new THREE.SphereGeometry(1.7, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.y = 1;
      hit.userData.landmarkId = lm.id;
      g.add(hit);
      this.hitTargets.push(hit);

      this.group.add(g);
      this.entries.set(lm.id, { landmark: lm, group: g });
    }
  }

  setVisible(ids) {
    for (const [id, entry] of this.entries) entry.group.visible = !ids || ids.has(id);
  }

  setNight(amount) {
    this.windowMaterial.emissiveIntensity = 0.05 + amount * 1.9;
  }

  update(time) {
    for (const f of this.flags) {
      const pos = f.mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        pos.setZ(i, Math.sin(time * 5 + x * 5 + f.phase) * 0.09 * (x / 0.9));
      }
      pos.needsUpdate = true;
    }
    for (const b of this.bobbers) {
      b.mesh.position.y = b.baseY + Math.sin(time * 2.2 + b.phase) * 0.12;
      b.mesh.rotation.y = time * 0.9 + b.phase;
    }
  }

  // ── gemeenschappelijke onderdelen ──────────────────────────────────────

  #plinth(g, w = 1.6, d = 1.2, mat = M.stoneDark()) {
    const rock = part(new THREE.DodecahedronGeometry(1, 0), mat, 0, -0.35, 0);
    rock.scale.set(w * 0.7, 0.55, d * 0.7);
    g.add(rock);
  }

  #gable(g, w, h, d, y, roofMat = M.slate(), snow = true) {
    g.add(part(gableGeometry(w, h, d), roofMat, 0, y, 0));
    if (snow) {
      const cap = part(gableGeometry(w * 0.82, h * 0.42, d * 0.98), M.snow(), 0, y + h * 0.6, 0);
      cap.userData.noOutline = true;
      g.add(cap);
    }
  }

  #windows(g, xs, ys, z, w = 0.2, h = 0.2) {
    for (const y of ys) for (const x of xs) g.add(part(box(w, h, 0.06), this.windowMaterial, x, y, z));
  }

  #flag(g, x, y, color = '#ff4d4d') {
    const geo = new THREE.PlaneGeometry(0.9, 0.5, 6, 2);
    geo.translate(0.45, 0, 0);
    const mesh = part(geo, toonUnique(color, { side: THREE.DoubleSide }), x, y, 0);
    mesh.userData.noOutline = true;
    g.add(mesh);
    this.flags.push({ mesh, phase: Math.random() * 6 });
  }

  // ── modellen ───────────────────────────────────────────────────────────

  build_gouterEgg(g) {
    this.#plinth(g, 2.4, 1.6);
    for (const [x, z, tilt] of [[-0.8, -0.4, -0.14], [0.8, -0.4, 0.14], [-0.8, 0.4, -0.14], [0.8, 0.4, 0.14]]) {
      g.add(part(cyl(0.07, 0.09, 1.1, 6), M.metalDark(), x, 0.5, z, [0, 0, tilt]));
    }
    g.add(part(box(2.1, 0.12, 1.4), M.metalDark(), 0, 1.0, 0));
    const egg = part(new THREE.SphereGeometry(1.1, 28, 18), M.metal(), 0, 1.6, 0);
    egg.scale.set(1.3, 0.92, 0.88);
    g.add(egg);
    for (const [y, r, span] of [[1.42, 1.08, 1.7], [1.8, 1.07, 1.5]]) {
      const band = part(new THREE.CylinderGeometry(r, r, 0.17, 24, 1, true, -span / 2, span), this.windowMaterial, 0, y, 0.04);
      band.scale.set(1.32, 1, 0.9);
      band.userData.noOutline = true;
      g.add(band);
    }
    g.add(part(box(0.8, 0.05, 0.45), M.glass(), 0.4, 2.42, -0.15, [0.3, 0, 0]));
    // helikopterplatform
    g.add(part(cyl(0.75, 0.8, 0.1, 20), M.slate(), 2.0, 0.15, 0.3));
    const h = part(box(0.36, 0.02, 0.08), M.white(), 2.0, 0.21, 0.3);
    h.userData.noOutline = true;
    g.add(h);
    for (const dx of [-0.16, 0.16]) {
      const leg = part(box(0.07, 0.02, 0.44), M.white(), 2.0 + dx, 0.21, 0.3);
      leg.userData.noOutline = true;
      g.add(leg);
    }
  }

  build_woodenHut(g) {
    this.#plinth(g, 2, 1.5);
    g.add(part(box(1.9, 0.45, 1.4), M.stone(), 0, 0.2, 0));
    g.add(part(box(1.75, 0.95, 1.25), M.wood(), 0, 0.9, 0));
    g.add(part(box(2.1, 0.08, 0.7), M.woodDark(), 0, 0.46, 1.0));
    this.#windows(g, [-0.5, 0, 0.5], [0.75, 1.12], 0.64);
    this.#gable(g, 2.05, 0.62, 1.5, 1.37);
    g.add(part(cyl(0.07, 0.08, 0.45, 8), M.stoneDark(), -0.5, 2.0, -0.2));
  }

  build_cosmiquesHut(g) {
    const rock = part(new THREE.DodecahedronGeometry(0.95, 0), M.stoneDark(), 0, 0.25, 0);
    rock.scale.set(1.25, 0.8, 0.9);
    g.add(rock);
    for (const [x, z] of [[-0.62, 0.42], [0.62, 0.42], [-0.62, -0.42], [0.62, -0.42]]) {
      g.add(part(cyl(0.055, 0.07, 1.1, 6), M.metalDark(), x, 0.62, z));
    }
    g.add(part(box(1.95, 0.08, 1.4), M.metalDark(), 0, 1.15, 0));
    g.add(part(box(1.5, 1.25, 1.0), M.woodDark(), 0, 1.8, 0));
    this.#windows(g, [-0.42, 0, 0.42], [1.42, 1.8, 2.18], 0.51, 0.19, 0.17);
    this.#gable(g, 1.75, 0.5, 1.2, 2.42, M.metalDark());
    g.add(part(cyl(0.03, 0.04, 0.85, 6), M.metalDark(), 0.5, 3.2, -0.1));
  }

  build_grandsMuletsHut(g) {
    const rock = part(new THREE.DodecahedronGeometry(1.15, 0), M.stoneDark(), 0, 0.3, 0);
    rock.scale.set(1.25, 0.85, 0.95);
    g.add(rock);
    g.add(part(box(1.9, 0.1, 0.65), M.woodDark(), 0, 0.84, 0.72));
    g.add(part(box(1.7, 0.85, 1.12), M.wood(), 0, 1.25, 0));
    for (const x of [-0.45, 0, 0.45]) {
      g.add(part(box(0.22, 0.24, 0.06), this.windowMaterial, x, 1.27, 0.57));
      for (const s of [-0.16, 0.16]) g.add(part(box(0.08, 0.26, 0.07), M.red(), x + s, 1.27, 0.58));
    }
    this.#gable(g, 1.95, 0.55, 1.35, 1.66);
    g.add(part(box(0.16, 0.45, 0.16), M.stoneDark(), 0.45, 2.25, -0.15));
  }

  build_cableStation(g) {
    this.#plinth(g, 1.8, 1.4);
    g.add(part(box(1.5, 0.8, 1.0), M.cream(), 0, 0.4, 0));
    this.#gable(g, 1.7, 0.36, 1.15, 0.8);
    for (const x of [-0.35, 0.35]) g.add(part(cyl(0.05, 0.07, 1.4, 6), M.metalDark(), x, 0.72, -0.78));
    g.add(part(box(0.95, 0.09, 0.12), M.metalDark(), 0, 1.42, -0.78));
    g.add(part(box(0.44, 0.36, 0.52), M.red(), 0, 0.98, -0.78));
    g.add(part(box(0.46, 0.12, 0.4), this.windowMaterial, 0, 1.02, -0.78));
  }

  build_barrelHut(g) {
    this.#plinth(g, 2.2, 1.5);
    g.add(part(box(2.15, 0.4, 1.45), M.stone(), 0, 0.2, 0));
    const vault = part(new THREE.CylinderGeometry(0.74, 0.74, 1.95, 20, 1, false, 0, Math.PI), M.metal(), 0, 0.4, 0, [0, 0, Math.PI / 2]);
    g.add(vault);
    for (let x = -0.8; x <= 0.81; x += 0.4) {
      const rib = part(new THREE.TorusGeometry(0.75, 0.03, 6, 18, Math.PI), M.metalDark(), x, 0.4, 0, [0, Math.PI / 2, 0]);
      rib.userData.noOutline = true;
      g.add(rib);
    }
    this.#windows(g, [-0.55, 0, 0.55], [0.66], 0.72, 0.26, 0.2);
  }

  build_vallot(g) {
    this.#plinth(g, 1.5, 1.1);
    for (const [x, z] of [[-0.5, -0.35], [0.5, -0.35], [-0.5, 0.35], [0.5, 0.35]]) {
      g.add(part(cyl(0.04, 0.05, 0.4, 6), M.metalDark(), x, 0.16, z));
    }
    g.add(part(box(1.3, 0.72, 0.94), M.metal(), 0, 0.64, 0));
    g.add(part(box(1.32, 0.15, 0.96), M.red(), 0, 0.78, 0));
    this.#gable(g, 1.45, 0.34, 1.05, 1.0, M.red());
    g.add(part(box(0.38, 0.18, 0.06), this.windowMaterial, 0, 0.58, 0.48));
    g.add(part(cyl(0.025, 0.035, 1.15, 6), M.metalDark(), 0.55, 1.2, -0.3));
  }

  build_trainStation(g) {
    this.#plinth(g, 2.4, 1.6);
    g.add(part(box(2.5, 0.16, 1.5), M.slate(), 0, 0.08, 0));
    for (const z of [0.22, 0.44]) g.add(part(box(2.5, 0.04, 0.05), M.metalDark(), 0, 0.18, z));
    const hut = new THREE.Group();
    hut.position.set(-0.55, 0, -0.3);
    hut.add(part(box(1.0, 0.62, 0.8), M.wood(), 0, 0.47, 0));
    this.#gable(hut, 1.15, 0.34, 0.95, 0.78);
    g.add(hut);
    g.add(part(box(1.3, 0.26, 0.48), M.red(), 0.45, 0.33, 0.33));
    g.add(part(box(1.28, 0.24, 0.46), M.cream(), 0.45, 0.56, 0.33));
    g.add(part(box(1.06, 0.12, 0.48), this.windowMaterial, 0.45, 0.57, 0.33));
  }

  build_summitFlag(g) {
    const cairn = part(new THREE.DodecahedronGeometry(0.42, 0), M.stone(), 0, 0.12, 0);
    cairn.scale.set(1, 0.6, 1);
    g.add(cairn);
    g.add(part(cyl(0.045, 0.06, 2.1, 8), M.white(), 0, 1.05, 0));
    g.add(part(new THREE.SphereGeometry(0.08, 10, 8), M.gold(), 0, 2.12, 0));
    this.#flag(g, 0.03, 1.8, '#ff4d4d');
    return 0.8;
  }

  build_madonnaSummit(g) {
    this.build_summitFlag(g);
    g.add(part(cyl(0.18, 0.24, 0.28, 8), M.stoneDark(), -0.45, 0.14, 0));
    g.add(part(new THREE.ConeGeometry(0.2, 0.95, 12), M.white(), -0.45, 0.75, 0));
    g.add(part(new THREE.SphereGeometry(0.1, 10, 8), M.white(), -0.45, 1.28, 0));
    g.add(part(new THREE.TorusGeometry(0.12, 0.018, 6, 16), M.gold(), -0.45, 1.36, 0, [Math.PI / 2, 0, 0]));
    return 0.8;
  }

  build_midiSpire(g) {
    this.#plinth(g, 1.6, 1.4);
    g.add(part(cyl(0.46, 0.64, 1.05, 10), M.cream(), 0, 0.52, 0));
    g.add(part(box(0.66, 0.7, 0.54), M.cream(), -0.86, 0.42, 0.2));
    g.add(part(box(0.72, 0.09, 0.18), M.metalDark(), -0.42, 0.74, 0.1));
    const ring = part(cyl(0.5, 0.5, 0.18, 14), this.windowMaterial, 0, 0.86, 0);
    ring.userData.noOutline = true;
    g.add(ring);
    g.add(part(cyl(0.38, 0.42, 0.2, 10), M.slate(), 0, 1.07, 0));
    g.add(part(cyl(0.035, 0.12, 1.9, 8), M.metal(), 0, 2.1, 0));
    const beacon = part(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff4d4d' }), 0, 3.08, 0);
    beacon.userData.noOutline = true;
    g.add(beacon);
  }

  build_glacierCamp(g) {
    for (const [x, z, s] of [[0.35, 0, 1], [-0.25, 0.25, 0.7], [0.05, -0.35, 0.6]]) {
      const serac = part(new THREE.ConeGeometry(0.42 * s, 0.85 * s, 5), M.ice(), x, 0.36 * s, z);
      serac.rotation.y = x * 3;
      g.add(serac);
    }
    g.add(part(cyl(0.035, 0.035, 1.6, 6), M.blue(), -0.3, 0.8, -0.1));
    this.#flag(g, -0.28, 1.45, '#2f80ed');
  }

  build_village(g) {
    // Savoyaards kapelletje met uivormige klokkentoren
    g.add(part(box(0.95, 0.7, 0.62), M.cream(), 0.2, 0.35, 0));
    this.#gable(g, 0.82, 0.38, 1.1, 0.7, M.slate(), false);
    g.children[g.children.length - 1].rotation.y = Math.PI / 2;
    g.children[g.children.length - 1].position.x = 0.2;
    g.add(part(box(0.38, 1.15, 0.38), M.cream(), -0.42, 0.58, 0));
    g.add(part(box(0.3, 0.24, 0.06), this.windowMaterial, -0.42, 0.92, 0.2));
    g.add(part(new THREE.SphereGeometry(0.26, 14, 10), M.woodDark(), -0.42, 1.32, 0));
    g.add(part(new THREE.ConeGeometry(0.14, 0.42, 10), M.woodDark(), -0.42, 1.68, 0));
    g.add(part(new THREE.SphereGeometry(0.05, 8, 6), M.gold(), -0.42, 1.92, 0));
    return 0.9;
  }

  build_minimalNode(g, lm) {
    const color = TYPE_COLORS[lm.type] || TYPE_COLORS.peak;
    const ring = part(new THREE.TorusGeometry(0.3, 0.06, 6, 20), M.white(), 0, 0.06, 0, [Math.PI / 2, 0, 0]);
    g.add(ring);
    const pin = new THREE.Group();
    const mat = toonUnique(color, { emissive: new THREE.Color(color), emissiveIntensity: 0.18 });
    const head = part(new THREE.SphereGeometry(0.24, 16, 12), mat, 0, 0.18, 0);
    const tip = part(new THREE.ConeGeometry(0.2, 0.38, 16), mat, 0, -0.12, 0, [Math.PI, 0, 0]);
    const dot = part(new THREE.SphereGeometry(0.09, 10, 8), M.white(), 0, 0.2, 0.2);
    dot.userData.noOutline = true;
    pin.add(head, tip, dot);
    pin.position.y = 0.72;
    g.add(pin);
    this.bobbers.push({ mesh: pin, baseY: 0.72, phase: Math.random() * 6 });
    return 1;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.isMesh && !o.userData.isOutline) o.geometry.dispose();
    });
    this.windowMaterial.dispose();
  }
}
