import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * Camerabesturing: vrij rondkijken (OrbitControls), vloeiend invliegen, de touwgroep
 * volgen langs de route en traag rondcirkelen rond een hut tijdens een overnachting.
 * De camera duikt nooit onder het terrein.
 */

const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

/** Maximale terreinhoogte rond (x, z) zodat camera's geen kliffen of toppen schampen. */
function safeGroundY(model, x, z, radius = 1.8) {
  if (!model) return -Infinity;
  let maxY = model.contains(x, z) ? model.surfaceY(x, z) : -Infinity;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const sx = x + Math.cos(a) * radius;
    const sz = z + Math.sin(a) * radius;
    if (model.contains(sx, sz)) maxY = Math.max(maxY, model.surfaceY(sx, sz));
  }
  if (radius >= 2.0) {
    const half = radius * 0.5;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const sx = x + Math.cos(a) * half;
      const sz = z + Math.sin(a) * half;
      if (model.contains(sx, sz)) maxY = Math.max(maxY, model.surfaceY(sx, sz));
    }
  }
  return maxY;
}

/** Tilt de camera rustig omhoog en naar buiten als een bergrug tussen kijkoog `pos` en doel `look` ligt. */
function clearSightline(model, pos, look, clearance = 1.1, pullDir = null) {
  if (!model) return;
  let maxExtra = 0;
  for (let i = 3; i <= 12; i++) {
    const f = i / 13;
    const rx = look.x + (pos.x - look.x) * f;
    const rz = look.z + (pos.z - look.z) * f;
    if (!model.contains(rx, rz)) continue;
    const ry = look.y + (pos.y - look.y) * f;
    const needClear = clearance * Math.min(1, (f - 0.14) / 0.35);
    const needY = model.surfaceY(rx, rz) + needClear;
    if (needY > ry) maxExtra = Math.max(maxExtra, (needY - ry) / f);
  }
  if (maxExtra > 0) {
    const lift = Math.min(maxExtra, 9.0);
    pos.y += lift;
    if (pullDir) pos.addScaledVector(pullDir, lift * 0.45);
  }
  const safe = safeGroundY(model, pos.x, pos.z, 1.6);
  if (Number.isFinite(safe)) pos.y = Math.max(pos.y, safe + clearance + 0.9);
}

export class CameraRig {
  constructor(camera, domElement, { onUserMove } = {}) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, domElement);
    const c = this.controls;
    c.enableDamping = true;
    c.dampingFactor = 0.068;
    c.rotateSpeed = 0.72;
    c.zoomSpeed = 0.85;
    c.panSpeed = 0.85;
    c.minDistance = 7.0;
    c.maxDistance = 260;
    c.maxPolarAngle = Math.PI * 0.465;
    c.screenSpacePanning = false;
    c.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

    this.model = null;
    this.fly = null;
    this.follow = null;
    this.orbit = null;
    this.onUserMove = onUserMove;

    // Pas als de gebruiker echt sleept of zoomt (niet bij een tik) nemen we de camera over.
    const takeOver = () => {
      if (!this.fly && !this.follow && !this.orbit) return;
      this.fly = null;
      this.orbit = null;
      this.follow = null;
      this.onUserMove?.();
    };
    const pointers = new Map();
    domElement.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size > 1) takeOver();
    });
    domElement.addEventListener('pointermove', (e) => {
      const start = pointers.get(e.pointerId);
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 7) takeOver();
    });
    const release = (e) => pointers.delete(e.pointerId);
    domElement.addEventListener('pointerup', release);
    domElement.addEventListener('pointercancel', release);
    domElement.addEventListener('wheel', takeOver, { passive: true });
  }

  setModel(model) {
    this.model = model;
  }

  get busy() {
    return Boolean(this.fly);
  }

  jumpTo(pos, look) {
    this.fly = null;
    this.camera.position.copy(pos);
    this.controls.target.copy(look);
    this.controls.update();
  }

  flyTo(pos, look) {
    this.orbit = null;
    this.fly = {
      fromPos: this.camera.position.clone(),
      fromLook: this.controls.target.clone(),
      toPos: pos.clone(),
      toLook: look.clone(),
      t: 0,
    };
  }

  /** Volgdoel per frame (of null om te stoppen). */
  setFollow(frame) {
    this.follow = frame;
    if (frame) this.orbit = null;
  }

  /**
   * Traag zwaaien langs de open dalzijde rond `center`. `frameY` geeft (eenmalig, bij
   * het eerste frame) de gewenste verticale schermpositie in NDC, boven een kaart.
   */
  startOrbit(center, { frameY, scenicDir } = {}) {
    const offset = this.camera.position.clone().sub(center);
    const baseAngle = scenicDir ? Math.atan2(scenicDir.z, scenicDir.x) : Math.atan2(offset.z, offset.x);
    this.orbit = { center: center.clone(), baseAngle, phase: 0, frameY, ndcY: null };
    this.fly = null;
  }

  stopOrbit() {
    this.orbit = null;
  }

  /** Camerastandpunt voor een herkenningspunt (camOffset uit de data). */
  landmarkView(landmark, zoom = 1) {
    const look = this.model.latLonToWorld(landmark.lat, landmark.lon, 0.6);
    const off = landmark.camOffset || [-12, 9, 12];
    const pos = look.clone().add(new THREE.Vector3(off[0], off[1] * 0.72, off[2]).multiplyScalar(zoom));
    const safe = safeGroundY(this.model, pos.x, pos.z, 1.6);
    if (Number.isFinite(safe)) pos.y = Math.max(pos.y, safe + 2.2);
    clearSightline(this.model, pos, look, 1.1);
    return { pos, look };
  }

  /** Inzoomen richting een punt op het terrein (dubbeltik). */
  zoomToward(point, factor = 0.52) {
    const pos = point.clone().add(this.camera.position.clone().sub(point).multiplyScalar(factor));
    const safe = safeGroundY(this.model, pos.x, pos.z, 1.8);
    if (Number.isFinite(safe)) pos.y = Math.max(pos.y, safe + 2.8);
    clearSightline(this.model, pos, point, 1.4);
    this.flyTo(pos, point);
  }

  update(dt) {
    const cam = this.camera;
    const target = this.controls.target;
    if (this.fly) {
      const f = this.fly;
      f.t = Math.min(1, f.t + dt * 1.35);
      const k = easeInOutCubic(f.t);
      cam.position.lerpVectors(f.fromPos, f.toPos, k);
      target.lerpVectors(f.fromLook, f.toLook, k);
      // lichte boog omhoog zodat we niet door bergen vliegen
      cam.position.y += Math.sin(k * Math.PI) * Math.min(14, f.fromPos.distanceTo(f.toPos) * 0.18);
      if (this.model) {
        const safe = safeGroundY(this.model, cam.position.x, cam.position.z, 2.2);
        if (Number.isFinite(safe)) cam.position.y = Math.max(cam.position.y, safe + 3.8);
        clearSightline(this.model, cam.position, target, 1.4);
      }
      if (f.t >= 1) this.fly = null;
    } else if (this.orbit) {
      const o = this.orbit;
      o.phase += dt * 0.22;
      const angle = o.baseAngle + Math.sin(o.phase) * 0.72;
      const pull = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const want = new THREE.Vector3(o.center.x + pull.x * 11.6, o.center.y + 3.4, o.center.z + pull.z * 11.6);
      if (this.model) {
        const safe = safeGroundY(this.model, want.x, want.z, 1.8);
        if (Number.isFinite(safe)) want.y = Math.max(want.y, safe + 2.4);
      }
      const look = o.center.clone().add(new THREE.Vector3(0, 0.6, 0));
      o.ndcY ??= o.frameY?.() ?? 0;
      if (o.ndcY) {
        // kijkpunt langs de camera-'up' verschuiven zodat het onderwerp op hoogte ndcY staat
        const fwd = look.clone().sub(want).normalize();
        const right = new THREE.Vector3().crossVectors(fwd, cam.up).normalize();
        const up = new THREE.Vector3().crossVectors(right, fwd);
        const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
        look.addScaledVector(up, -o.ndcY * want.distanceTo(look) * tanV);
      }
      if (this.model) clearSightline(this.model, want, look, 1.1, pull);
      const a = 1 - Math.exp(-2.2 * dt);
      cam.position.lerp(want, a);
      target.lerp(look, a);
    } else if (this.follow) {
      cam.position.lerp(this.follow.pos, 1 - Math.exp(-3.0 * dt));
      target.lerp(this.follow.look, 1 - Math.exp(-5.8 * dt));
    } else if (this.model) {
      // Handmatig pannen over hellingen tilt doel én camera mee boven de grond.
      const halfW = this.model.worldW / 2 - 2;
      const halfD = this.model.worldD / 2 - 2;
      target.x = THREE.MathUtils.clamp(target.x, -halfW, halfW);
      target.z = THREE.MathUtils.clamp(target.z, -halfD, halfD);
      const targetGround = this.model.surfaceY(target.x, target.z);
      if (target.y < targetGround - 0.15) {
        const lift = targetGround - target.y;
        target.y += lift;
        cam.position.y += lift;
      }
    }

    this.controls.update();

    if (this.model) {
      const safe = safeGroundY(this.model, cam.position.x, cam.position.z, 1.5);
      let minCamY = Number.isFinite(safe) ? safe + 1.6 : -Infinity;
      const toTarget = target.clone().sub(cam.position);
      const dist = toTarget.length();
      if (dist > 1e-4) {
        const dir = toTarget.divideScalar(dist);
        for (const d of [0.7, 1.4, 2.2]) {
          if (d >= dist * 0.65) break;
          const p = cam.position.clone().addScaledVector(dir, d);
          if (!this.model.contains(p.x, p.z)) continue;
          const need = this.model.surfaceY(p.x, p.z) + 0.85;
          if (p.y < need) minCamY = Math.max(minCamY, cam.position.y + (need - p.y));
        }
      }
      if (cam.position.y < minCamY) {
        cam.position.y = minCamY;
        cam.lookAt(target);
      }
    }
  }

  dispose() {
    this.controls.dispose();
  }
}

/**
 * Volgcamera voor voortgang t: schuin achter de touwgroep, aan de kant van het open dal,
 * met een "macrorichting" over een breder stuk zodat haarspeldbochten niet doen zwiepen.
 */
export function followFrame(profile, model, t, scenicDir, aspect = 1.6) {
  const tt = Math.max(0, Math.min(1, t));
  const pt = profile.positionAt(tt);
  const halfMin = tt < 0.5 ? 0 : 0.5;
  const halfMax = tt < 0.5 ? 0.5 : 1;
  const back = profile.positionAt(Math.max(halfMin, tt - 0.055));
  const fwd = profile.positionAt(Math.min(halfMax, tt + 0.055));
  const macro = new THREE.Vector3(fwd.x - back.x, 0, fwd.z - back.z);
  if (macro.lengthSq() < 0.01) macro.set(1, 0, 0);
  else macro.normalize();

  const left = new THREE.Vector3(-macro.z, 0, macro.x);
  const valley = left.dot(scenicDir) >= 0 ? left : left.multiplyScalar(-1);
  // Cinematisch zijaanzicht vanaf het open dal met lichte hellingsvolging en lage horizon.
  const slopeBias = THREE.MathUtils.clamp((back.y - fwd.y) * 1.1, -0.34, 0.34);
  const dir = new THREE.Vector3().addScaledVector(macro, slopeBias).addScaledVector(valley, 0.94).normalize();
  const portrait = aspect < 0.85;
  const dist = portrait ? 14.5 : 13.2;
  const lift = portrait ? 4.0 : 3.2;

  const pos = pt.clone().addScaledVector(dir, dist).add(new THREE.Vector3(0, lift, 0));
  const safe = safeGroundY(model, pos.x, pos.z, 1.6);
  if (Number.isFinite(safe)) pos.y = Math.max(pos.y, safe + 2.4);
  const look = pt.clone().addScaledVector(macro, 1.4).add(new THREE.Vector3(0, 0.85, 0));
  clearSightline(model, pos, look, 1.1, dir);
  return { pos, look };
}
