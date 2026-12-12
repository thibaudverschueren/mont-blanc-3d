import * as THREE from 'three';
import { toon, toonUnique, addOutlines } from './toon.js';

/**
 * Vier chibi-alpinisten in twee touwgroepen (2×2). Ze lopen langs de route met de voeten
 * op het terrein; op de tandradbaan of kabelbaan rijden ze mee in een treintje/cabine.
 * 's Nachts branden hun hoofdlampen.
 */

const TEAMS = [
  { jackets: ['#ef4b4b', '#ff9f43'], helmets: ['#ffffff', '#ffd84d'], rope: '#ffd84d' },
  { jackets: ['#2f80ed', '#14b8a6'], helmets: ['#ffffff', '#ffd84d'], rope: '#f1f5ff' },
];

const ROPE_SEGMENTS = 14;
const ROPE_RADIAL = 5;
const SPACING = 0.85; // afstand tussen touwgenoten (wereldeenheden)
const TEAM_GAP = 2.4; // afstand tussen de twee touwgroepen

function makeClimber(jacket, helmet, lampMaterial) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const skin = toon('#f6c9a0');
  const jacketMat = toon(jacket);
  const pants = toon('#34406a');
  const boot = toon('#2b3150');

  const legs = [-1, 1].map((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.07, 0.22, 0);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.1, 3, 8), pants);
    leg.position.y = -0.09;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.14), boot);
    foot.position.set(0, -0.19, 0.02);
    pivot.add(leg, foot);
    body.add(pivot);
    return pivot;
  });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.1, 4, 12), jacketMat);
  torso.position.y = 0.34;
  body.add(torso);

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.12), toon('#5d6a8c'));
  pack.position.set(0, 0.37, -0.13);
  body.add(pack);
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 10), toon('#ffd84d'));
  roll.rotation.z = Math.PI / 2;
  roll.position.set(0, 0.5, -0.13);
  body.add(roll);

  const arms = [-1, 1].map((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.14, 0.42, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.1, 3, 8), jacketMat);
    arm.position.y = -0.08;
    pivot.add(arm);
    if (side > 0) {
      const axe = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 6), toon('#d6deea'));
      axe.position.set(0, -0.16, 0.06);
      axe.rotation.x = 0.5;
      const pick = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.025), toon('#d6deea'));
      pick.position.set(0, -0.02, -0.01);
      axe.add(pick);
      pivot.add(axe);
    }
    body.add(pivot);
    return pivot;
  });

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), skin);
  head.position.y = 0.63;
  body.add(head);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.165, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), toon(helmet));
  helm.position.y = 0.65;
  body.add(helm);
  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.05), toon('#2b3150'));
  goggles.position.set(0, 0.66, 0.13);
  body.add(goggles);
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), lampMaterial);
  lamp.rotation.x = Math.PI / 2;
  lamp.position.set(0, 0.74, 0.15);
  lamp.userData.noOutline = true;
  body.add(lamp);

  addOutlines(root, 0.018);
  return { root, body, legs, arms };
}

function makeTram() {
  const g = new THREE.Group();
  const red = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.28, 1.2), toon('#e0544b'));
  red.position.y = 0.2;
  const cream = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.24, 1.18), toon('#fff4e2'));
  cream.position.y = 0.46;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 1.24), toon('#5d6a8c'));
  roof.position.y = 0.61;
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 1.0), toon('#3d4c70'));
  glass.position.y = 0.47;
  glass.userData.noOutline = true;
  g.add(red, cream, roof, glass);
  addOutlines(g, 0.025);
  return g;
}

function makeCabin() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.6), toon('#e0544b'));
  body.position.y = -0.55;
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.18, 0.5), toon('#3d4c70'));
  glass.position.y = -0.46;
  glass.userData.noOutline = true;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.05), toon('#2b3150'));
  arm.position.y = -0.14;
  g.add(body, glass, arm);
  addOutlines(g, 0.025);
  return g;
}

class Rope {
  constructor(color) {
    const count = (ROPE_SEGMENTS + 1) * ROPE_RADIAL;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const idx = [];
    for (let s = 0; s < ROPE_SEGMENTS; s++) {
      for (let r = 0; r < ROPE_RADIAL; r++) {
        const a = s * ROPE_RADIAL + r;
        const b = s * ROPE_RADIAL + ((r + 1) % ROPE_RADIAL);
        const c = a + ROPE_RADIAL;
        const d = b + ROPE_RADIAL;
        idx.push(a, c, b, b, c, d);
      }
    }
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.tmp = new THREE.Vector3();
  }

  /** Doorhangend touw tussen twee heupen. */
  update(a, b) {
    const pos = this.mesh.geometry.attributes.position;
    const dir = this.tmp.subVectors(b, a);
    const len = dir.length() || 1;
    dir.divideScalar(len);
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    const up = new THREE.Vector3().crossVectors(side, dir).normalize();
    const p = new THREE.Vector3();
    for (let s = 0; s <= ROPE_SEGMENTS; s++) {
      const f = s / ROPE_SEGMENTS;
      p.lerpVectors(a, b, f);
      p.y -= Math.sin(f * Math.PI) * 0.12;
      for (let r = 0; r < ROPE_RADIAL; r++) {
        const ang = (r / ROPE_RADIAL) * Math.PI * 2;
        const ox = Math.cos(ang) * 0.016;
        const oy = Math.sin(ang) * 0.016;
        pos.setXYZ(s * ROPE_RADIAL + r, p.x + side.x * ox + up.x * oy, p.y + side.y * ox + up.y * oy, p.z + side.z * ox + up.z * oy);
      }
    }
    pos.needsUpdate = true;
  }
}

export class Climbers {
  constructor(model) {
    this.model = model;
    this.group = new THREE.Group();
    this.group.name = 'climbers';
    this.lampMaterial = toonUnique('#fff3b0', { emissive: new THREE.Color('#ffe27a'), emissiveIntensity: 0.3 });

    this.teams = TEAMS.map((cfg) => {
      const climbers = cfg.jackets.map((jacket, i) => makeClimber(jacket, cfg.helmets[i], this.lampMaterial));
      const rope = new Rope(cfg.rope);
      const light = new THREE.PointLight('#ffe9a8', 0, 9, 1.6);
      for (const c of climbers) this.group.add(c.root);
      this.group.add(rope.mesh, light);
      return { climbers, rope, light };
    });

    this.tram = makeTram();
    this.cabin = makeCabin();
    this.group.add(this.tram, this.cabin);
    this.tram.visible = false;
    this.cabin.visible = false;

    this.walk = 0;
    this.moving = 0;
    this.lastArc = null;
    this.night = 0;
    this.tmp = new THREE.Vector3();
    this.tmp2 = new THREE.Vector3();
  }

  /** Zet de touwgroepen op voortgang t van een RouteProfile. */
  place(profile, t) {
    if (!profile) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    const sample = profile.sampleAt(t);
    const arc = profile.arcAt(t);
    if (this.lastArc !== null && Math.abs(arc - this.lastArc) > 1e-4) this.moving = 1;
    this.lastArc = arc;

    const vehicle = sample.kind === 'rail' ? this.tram : sample.kind === 'cablecar' ? this.cabin : null;
    this.tram.visible = vehicle === this.tram;
    this.cabin.visible = vehicle === this.cabin;

    if (vehicle) {
      profile.positionAt(t, vehicle.position);
      const tan = profile.tangentAt(t, this.tmp);
      if (vehicle === this.tram) vehicle.position.y = this.model.surfaceY(vehicle.position.x, vehicle.position.z) + 0.02;
      vehicle.rotation.set(0, Math.atan2(tan.x, tan.z), 0);
      for (const team of this.teams) {
        for (const c of team.climbers) c.root.visible = false;
        team.rope.mesh.visible = false;
        team.light.position.copy(vehicle.position).add(new THREE.Vector3(0, 0.6, 0));
      }
      return;
    }

    this.teams.forEach((team, ti) => {
      const lead = arc - ti * TEAM_GAP;
      const hips = [];
      team.climbers.forEach((c, ci) => {
        const ct = profile.tAtArc(Math.max(0, lead - ci * SPACING));
        const p = profile.positionAt(ct, this.tmp);
        const ahead = profile.positionAt(Math.min(1, ct + 0.002), this.tmp2);
        c.root.visible = true;
        c.root.position.set(p.x, this.model.surfaceY(p.x, p.z) + 0.02, p.z);
        const dx = ahead.x - p.x;
        const dz = ahead.z - p.z;
        if (dx * dx + dz * dz > 1e-8) c.root.rotation.y = Math.atan2(dx, dz);
        hips.push(c.root.position.clone().add(new THREE.Vector3(0, 0.3, 0)));
      });
      team.rope.mesh.visible = true;
      team.rope.update(hips[0], hips[1]);
      team.light.position.copy(hips[0]).add(new THREE.Vector3(0, 0.6, 0));
    });
  }

  setNight(amount) {
    this.night = amount;
    this.lampMaterial.emissiveIntensity = 0.3 + amount * 3;
    for (const team of this.teams) team.light.intensity = amount > 0.5 ? (amount - 0.5) * 2 * 6 : 0;
  }

  update(dt, time) {
    this.moving = Math.max(0, this.moving - dt * 2.5);
    if (this.moving > 0.02) this.walk += dt * 9.5 * (0.4 + 0.6 * this.moving);
    for (const team of this.teams) {
      team.climbers.forEach((c, i) => {
        const phase = this.walk + i * 1.4;
        const amp = this.moving * 0.6;
        c.legs[0].rotation.x = Math.sin(phase) * amp;
        c.legs[1].rotation.x = -Math.sin(phase) * amp;
        c.arms[0].rotation.x = -Math.sin(phase) * amp * 0.7;
        c.arms[1].rotation.x = Math.sin(phase) * amp * 0.7;
        c.body.position.y = Math.abs(Math.sin(phase)) * 0.04 * this.moving + Math.sin(time * 2.2 + i) * 0.01;
      });
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.isMesh && !o.userData.isOutline) o.geometry.dispose();
    });
    for (const team of this.teams) team.rope.mesh.material.dispose();
    this.lampMaterial.dispose();
  }
}
