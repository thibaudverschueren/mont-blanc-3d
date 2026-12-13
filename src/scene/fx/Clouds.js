import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonUnique, seededRandom, addOutlines, LOW_POWER } from '../toon.js';
import { isSnowing, isStorming } from '../../services/weather.js';

/**
 * Cartoonwolkjes (bolletjes met platte onderkant) die rond en boven de maquette drijven.
 * Aantal, kleur en hoogte volgen de bewolking; ze drijven mee met de wind.
 */

function puffGeometry(rand) {
  const parts = [];
  const n = 4 + Math.floor(rand() * 4);
  for (let i = 0; i < n; i++) {
    const r = 0.7 + rand() * 0.75;
    const g = new THREE.IcosahedronGeometry(r, 2);
    const x = (i / (n - 1) - 0.5) * (n * 0.9) + (rand() - 0.5) * 0.5;
    const z = (rand() - 0.5) * 1.3;
    const y = r * 0.35 + (1 - Math.abs(i / (n - 1) - 0.5) * 2) * 0.45;
    g.translate(x, y, z);
    parts.push(g);
  }
  const geo = mergeGeometries(parts);
  // platte onderkant
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) < 0) pos.setY(i, pos.getY(i) * 0.12);
  geo.computeVertexNormals();
  return geo;
}

export class Clouds {
  constructor(model) {
    this.model = model;
    this.group = new THREE.Group();
    this.group.name = 'clouds';
    this.material = toonUnique('#ffffff', { emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.12 });
    const rand = seededRandom(`clouds-${model.sceneId}`);
    this.templates = Array.from({ length: 4 }, () => puffGeometry(rand));
    this.items = [];
    this.wind = new THREE.Vector2(0.4, 0);
    this.signature = '';
    this.soft = false;
  }

  /** Satellietstijl: zachte wolken zonder inktrand. */
  setStyle(style) {
    this.soft = style === 'satellite';
    for (const item of this.items) this.#styleItem(item.mesh);
  }

  #styleItem(mesh) {
    mesh.traverse((o) => {
      if (o.userData.isOutline) o.visible = !this.soft;
    });
  }

  setWeather(w) {
    const cover = Math.min(100, Math.max(0, w?.cloudCover ?? 20));
    const low = Math.min(100, Math.max(0, w?.cloudLow ?? cover));
    const snowing = isSnowing(w);
    const storming = isStorming(w);
    const whiteout = (w?.visibilityM ?? 25000) < 1200;
    const signature = `${Math.round(cover / 10)}|${Math.round(low / 20)}|${snowing}|${storming}|${whiteout}`;

    const dirTo = (((w?.summitWindDir ?? 270) + 180) * Math.PI) / 180;
    const speed = 0.3 + Math.min(80, w?.summitWind ?? 15) / 34;
    this.wind.set(Math.sin(dirTo) * speed, -Math.cos(dirTo) * speed);

    const tint = storming ? '#58647e' : snowing ? '#a8b2c7' : whiteout ? '#e9eef5' : cover > 75 ? '#dfe5ee' : '#ffffff';
    this.material.color.set(tint);
    this.material.emissiveIntensity = storming ? 0.0 : snowing ? 0.02 : 0.12;

    if (signature === this.signature) return;
    this.signature = signature;
    this.#rebuild(cover, low, snowing, storming, whiteout);
  }

  #rebuild(cover, low, snowing, storming, whiteout) {
    for (const item of this.items) this.group.remove(item.mesh);
    this.items = [];

    const m = this.model;
    const rand = seededRandom(`clouds-${m.sceneId}-${this.signature}`);
    const count = Math.round(THREE.MathUtils.lerp(4, LOW_POWER ? 13 : 20, cover / 100)) + (storming ? 7 : snowing ? 5 : 0);
    const half = Math.max(m.worldW, m.worldD) / 2;
    const topY = m.elevToY(m.maxElev);

    for (let i = 0; i < count; i++) {
      const tpl = this.templates[i % this.templates.length];
      const mesh = new THREE.Mesh(tpl, this.material);
      const over = storming ? rand() < 0.72 : snowing ? rand() < 0.55 : rand() < 0.22;
      const lowBand = !over && low > 45 && rand() < low / 140;
      const angle = rand() * Math.PI * 2;
      const radius = over ? rand() * half * 0.78 : half * (0.7 + rand() * 0.48);
      let y;
      if (over) y = topY + (storming ? 4.5 : 3) + rand() * 6;
      else if (whiteout || lowBand) y = m.elevToY(m.minElev + (m.maxElev - m.minElev) * (0.22 + rand() * 0.34));
      else y = m.elevToY(m.minElev + (m.maxElev - m.minElev) * (0.45 + rand() * 0.45));
      const s = (storming ? 2.6 : snowing ? 2.2 : 1.4) + rand() * 1.7;
      mesh.scale.set(s, s * (storming ? 0.95 + rand() * 0.35 : 0.75 + rand() * 0.3), s);
      mesh.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      mesh.rotation.y = rand() * Math.PI;
      mesh.castShadow = !LOW_POWER;
      addOutlines(mesh, 0.06);
      this.#styleItem(mesh);
      this.group.add(mesh);
      this.items.push({ mesh, bob: rand() * 6, baseY: y });
    }
  }

  update(dt, time) {
    const half = Math.max(this.model.worldW, this.model.worldD) / 2;
    const limit = half * 1.25;
    for (const item of this.items) {
      const p = item.mesh.position;
      p.x += this.wind.x * dt;
      p.z += this.wind.y * dt;
      if (Math.hypot(p.x, p.z) > limit) {
        // terug aan de windzijde laten binnendrijven
        p.x = -p.x * 0.96;
        p.z = -p.z * 0.96;
      }
      p.y = item.baseY + Math.sin(time * 0.4 + item.bob) * 0.25;
    }
  }

  dispose() {
    for (const g of this.templates) g.dispose();
    this.material.dispose();
  }
}
