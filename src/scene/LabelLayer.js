import * as THREE from 'three';
import { html, setHtml } from '../core/dom.js';
import { fmtElev } from '../core/format.js';
import { icon } from '../ui/icons.js';

/**
 * Zwevende HTML-labels boven de herkenningspunten. Belangrijke punten winnen bij overlap,
 * labels achter een bergrug vervagen, het geselecteerde punt staat altijd vooraan.
 */

const PRIORITY = { summit: 8, hut: 7, hazard: 6, shelter: 5, transport: 4, training: 3, valley: 2, peak: 1 };
const ICON = { summit: 'flag', hut: 'home', hazard: 'alert', shelter: 'home', transport: 'route', training: 'snowflake', valley: 'pin', peak: 'mountain' };

export class LabelLayer {
  constructor(host, { onSelect }) {
    this.host = host;
    this.onSelect = onSelect;
    this.items = [];
    this.activeId = null;
    this.playing = false;
    this.frame = 0;
    this.v = new THREE.Vector3();
    host.addEventListener('click', (e) => {
      const el = e.target.closest('[data-landmark]');
      if (el) this.onSelect?.(el.dataset.landmark);
    });
  }

  /** Bouwt labels voor de zichtbare landmarks van het actieve profiel. */
  setLandmarks(model, landmarks, landmarkObjects) {
    this.model = model;
    setHtml(
      this.host,
      html`${landmarks.map(
        (lm) => html`<button class="pin pin--${lm.type}" data-landmark="${lm.id}" type="button" aria-label="${lm.name}">
          <span class="pin__icon">${icon(ICON[lm.type] || 'pin')}</span>
          <span class="pin__text"><b>${lm.short || lm.name}</b>${lm.type === 'summit' || lm.type === 'hut' ? html`<small>${fmtElev(lm.elev)}</small>` : ''}</span>
        </button>`
      )}`
    );
    this.items = landmarks.map((lm) => {
      const obj = landmarkObjects.get(lm.id);
      const base = obj ? obj.group.position.clone() : model.latLonToWorld(lm.lat, lm.lon);
      const lift = lm.model === 'minimalNode' ? 1.45 : 2.25;
      return {
        lm,
        el: this.host.querySelector(`[data-landmark="${CSS.escape(lm.id)}"]`),
        anchor: base.add(new THREE.Vector3(0, lift, 0)),
        priority: PRIORITY[lm.type] || 0,
        occluded: false,
        x: 0,
        y: 0,
      };
    });
    this.setActive(this.activeId);
  }

  setActive(id) {
    this.activeId = id;
    for (const it of this.items) it.el?.classList.toggle('is-active', it.lm.id === id);
  }

  setPlaying(on) {
    this.playing = Boolean(on);
  }

  /** Grove zichtlijn-test over het hoogteveld (goedkoper dan raycasten op de mesh). */
  #occluded(from, to) {
    const m = this.model;
    const steps = 22;
    for (let i = 2; i < steps; i++) {
      const f = i / steps;
      const x = from.x + (to.x - from.x) * f;
      const z = from.z + (to.z - from.z) * f;
      if (!m.contains(x, z)) continue;
      const y = from.y + (to.y - from.y) * f;
      if (m.surfaceY(x, z) > y + 0.6) return true;
    }
    return false;
  }

  update(camera, width, height) {
    if (!this.items.length) return;
    this.frame++;
    const compact = width < 640;
    const minDx = compact ? 104 : 112;
    const minDy = compact ? 34 : 22;
    const maxPins = compact ? (this.playing ? 2 : 5) : Infinity;
    const visible = [];

    for (const [i, it] of this.items.entries()) {
      if (!it.el) continue;
      this.v.copy(it.anchor).project(camera);
      const onScreen = this.v.z < 1 && Math.abs(this.v.x) < 1.15 && Math.abs(this.v.y) < 1.15;
      if (!onScreen) {
        it.el.classList.add('is-hidden');
        continue;
      }
      if ((this.frame + i) % 6 === 0) it.occluded = this.#occluded(camera.position, it.anchor);
      it.x = (this.v.x * 0.5 + 0.5) * width;
      it.y = (-this.v.y * 0.5 + 0.5) * height;
      it.dist = camera.position.distanceTo(it.anchor);
      visible.push(it);
    }

    // Belangrijkste eerst; bij overlap valt het minder belangrijke label weg.
    visible.sort((a, b) => {
      const pa = a.priority + (a.lm.id === this.activeId ? 20 : 0) - (a.occluded ? 4 : 0);
      const pb = b.priority + (b.lm.id === this.activeId ? 20 : 0) - (b.occluded ? 4 : 0);
      return pb - pa || a.dist - b.dist;
    });
    const placed = [];
    for (const it of visible) {
      const clash = placed.some((p) => Math.abs(p.x - it.x) < minDx && Math.abs(p.y - it.y) < minDy);
      const active = it.lm.id === this.activeId;
      const show = active || (!clash && placed.length < maxPins);
      it.el.classList.toggle('is-hidden', !show);
      it.el.classList.toggle('is-behind', it.occluded && !active);
      if (!show) continue;
      placed.push(it);
      it.el.style.transform = `translate3d(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      it.el.style.zIndex = String(active ? 1000 : 100 + it.priority * 10 - Math.round(it.dist / 10));
    }
  }

  clear() {
    this.items = [];
    setHtml(this.host, '');
  }
}
