import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * Camerabesturing: vrij rondkijken (OrbitControls), vloeiend invliegen, de touwgroep
 * volgen langs de route en traag rondcirkelen rond een hut tijdens een overnachting.
 * De camera duikt nooit onder het terrein.
 */

const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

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
    c.minDistance = 5.5;
    c.maxDistance = 260;
    c.maxPolarAngle = Math.PI * 0.48;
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
   * Traag rondcirkelen rond `center`. `frameY` geeft (eenmalig, bij de eerste frame) de
   * gewenste verticale schermpositie in NDC, zodat het onderwerp boven een kaart blijft.
   */
  startOrbit(center, { frameY } = {}) {
    const offset = this.camera.position.clone().sub(center);
    this.orbit = { center: center.clone(), angle: Math.atan2(offset.z, offset.x), frameY, ndcY: null };
    this.fly = null;
  }

  stopOrbit() {
    this.orbit = null;
  }

  /** Camerastandpunt voor een herkenningspunt (camOffset uit de data). */
  landmarkView(landmark, zoom = 1) {
    const look = this.model.latLonToWorld(landmark.lat, landmark.lon, 0.6);
    const off = landmark.camOffset || [-12, 9, 12];
    const pos = look.clone().add(new THREE.Vector3(off[0], off[1], off[2]).multiplyScalar(zoom));
    pos.y = Math.max(pos.y, this.model.surfaceY(pos.x, pos.z) + 2.8);
    return { pos, look };
  }

  /** Inzoomen richting een punt op het terrein (dubbeltik). */
  zoomToward(point, factor = 0.52) {
    const pos = point.clone().add(this.camera.position.clone().sub(point).multiplyScalar(factor));
    pos.y = Math.max(pos.y, this.model.surfaceY(pos.x, pos.z) + 2.4);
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
      if (f.t >= 1) this.fly = null;
    } else if (this.orbit) {
      const o = this.orbit;
      o.angle += dt * 0.11;
      const want = new THREE.Vector3(o.center.x + Math.cos(o.angle) * 9.2, o.center.y + 5.4, o.center.z + Math.sin(o.angle) * 9.2);
      if (this.model) want.y = Math.max(want.y, this.model.surfaceY(want.x, want.z) + 3.2);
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
      const a = 1 - Math.exp(-2.2 * dt);
      cam.position.lerp(want, a);
      target.lerp(look, a);
    } else if (this.follow) {
      cam.position.lerp(this.follow.pos, 1 - Math.exp(-3.0 * dt));
      target.lerp(this.follow.look, 1 - Math.exp(-5.8 * dt));
    }

    this.controls.update();

    if (this.model) {
      const ground = this.model.surfaceY(cam.position.x, cam.position.z) + 1.2;
      if (this.model.contains(cam.position.x, cam.position.z) && cam.position.y < ground) cam.position.y = ground;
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
export function followFrame(profile, model, t, scenicDir) {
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
  const dir = new THREE.Vector3().addScaledVector(macro, -0.58).addScaledVector(valley, 0.82).normalize();

  const pos = pt.clone().addScaledVector(dir, 10.6).add(new THREE.Vector3(0, 6.2, 0));
  pos.y = Math.max(pos.y, model.surfaceY(pos.x, pos.z) + 4.8);
  const look = pt.clone().addScaledVector(macro, 1.2).add(new THREE.Vector3(0, 0.55, 0));
  return { pos, look };
}
