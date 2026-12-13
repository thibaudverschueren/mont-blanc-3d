import * as THREE from 'three';
import { LOW_POWER } from '../toon.js';
import { isSnowing, isStorming } from '../../services/weather.js';

/**
 * Lucht, licht en mist per sfeer (dag, alpengloed, nacht), bijgekleurd door het weer.
 * Overgangen tussen sferen gebeuren vloeiend.
 */

const MOODS = {
  day: {
    top: '#4a98e3',
    horizon: '#cfe7fb',
    bottom: '#e6eff9',
    sun: '#fff1c2',
    sunSize: 0.05,
    glow: 0.45,
    stars: 0,
    fog: '#d4e6f6',
    hemiSky: '#d9e9ff',
    hemiGround: '#8c99c2',
    hemi: 1.65,
    light: '#fff2dc',
    lightInt: 2.9,
    lightPos: [30, 82, 76],
    night: 0,
    alpenglow: 0,
  },
  alpenglow: {
    top: '#5d6db5',
    horizon: '#ffb895',
    bottom: '#f3c4b3',
    sun: '#ffb27a',
    sunSize: 0.065,
    glow: 0.85,
    stars: 0.15,
    fog: '#efbfae',
    hemiSky: '#ffd0c0',
    hemiGround: '#6b5b8c',
    hemi: 1.75,
    light: '#ff9d68',
    lightInt: 2.7,
    lightPos: [78, 22, 58],
    night: 0.25,
    alpenglow: 1,
  },
  night: {
    top: '#0c1433',
    horizon: '#2b3a6c',
    bottom: '#1a2347',
    sun: '#eef2ff',
    sunSize: 0.032,
    glow: 0.22,
    stars: 1,
    fog: '#1f2b52',
    hemiSky: '#5f78c0',
    hemiGround: '#1b2341',
    hemi: 1.2,
    light: '#b7c8ff',
    lightInt: 0.95,
    lightPos: [-50, 75, -45],
    night: 1,
    alpenglow: 0,
  },
};

const COLOR_KEYS = ['top', 'horizon', 'bottom', 'sun', 'fog', 'hemiSky', 'hemiGround', 'light'];
const NUM_KEYS = ['sunSize', 'glow', 'stars', 'hemi', 'lightInt', 'night', 'alpenglow', 'fogNear', 'fogFar', 'overcast'];

function toParams(src) {
  const p = {};
  for (const k of COLOR_KEYS) p[k] = new THREE.Color(src[k]);
  for (const k of NUM_KEYS) p[k] = src[k] ?? 0;
  p.lightPos = new THREE.Vector3(...src.lightPos);
  return p;
}

function grey(color, amount, dim = 1) {
  const l = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
  const target = new THREE.Color(l * 0.93 * dim, l * 0.96 * dim, l * 1.04 * dim);
  return color.clone().lerp(target, amount);
}

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop, uHorizon, uBottom, uSunColor, uSunDir;
  uniform float uSunSize, uGlow, uStars, uTime;
  varying vec3 vDir;
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uTop, pow(smoothstep(-0.02, 0.85, h), 0.7));
    col = mix(col, uBottom, smoothstep(0.0, -0.3, h));
    float sd = dot(d, normalize(uSunDir));
    col += uSunColor * (pow(max(sd, 0.0), 28.0) * uGlow + pow(max(sd, 0.0), 5.0) * uGlow * 0.22);
    float disc = smoothstep(cos(uSunSize), cos(uSunSize * 0.88), sd);
    col = mix(col, uSunColor, disc);
    if (uStars > 0.01) {
      vec3 cell = floor(d * 150.0);
      float r = hash(cell);
      float shape = 1.0 - smoothstep(0.12, 0.34, length(fract(d * 150.0) - 0.5));
      float tw = 0.55 + 0.45 * sin(uTime * 1.7 + r * 90.0);
      col += vec3(step(0.9962, r) * shape * tw * uStars * smoothstep(0.02, 0.25, h));
    }
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

export class Atmosphere {
  constructor(scene) {
    this.scene = scene;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 2);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    const size = LOW_POWER ? 1024 : 2048;
    this.sun.shadow.mapSize.set(size, size);
    const cam = this.sun.shadow.camera;
    cam.left = -74;
    cam.right = 74;
    cam.top = 74;
    cam.bottom = -74;
    cam.near = 10;
    cam.far = 260;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.045;
    scene.add(this.sun, this.sun.target);

    this.skyUniforms = {
      uTop: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uBottom: { value: new THREE.Color() },
      uSunColor: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunSize: { value: 0.05 },
      uGlow: { value: 0.4 },
      uStars: { value: 0 },
      uTime: { value: 0 },
    };
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(500, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: this.skyUniforms,
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    scene.fog = new THREE.Fog(0xffffff, 180, 560);

    this.mood = 'day';
    this.weather = null;
    this.target = this.#compose();
    this.current = toParams(MOODS.day);
    this.#copy(this.current, this.target);
    this.#apply();
  }

  /** Huidige mengwaarden (voor terrein, vensters, hoofdlampen). */
  get levels() {
    return { night: this.current.night, alpenglow: this.current.alpenglow, overcast: this.current.overcast };
  }

  setMood(mood, immediate = false) {
    this.mood = MOODS[mood] ? mood : 'day';
    this.target = this.#compose();
    if (immediate) this.#copy(this.current, this.target);
  }

  setWeather(weather, immediate = false) {
    this.weather = weather;
    this.target = this.#compose();
    if (immediate) this.#copy(this.current, this.target);
  }

  #compose() {
    const p = toParams(MOODS[this.mood]);
    const w = this.weather;
    p.fogNear = 180;
    p.fogFar = 560;
    p.overcast = 0;
    if (!w) return p;

    const cover = Math.min(1, Math.max(0, (w.cloudCover ?? 0) / 100));
    const snowing = isSnowing(w);
    const storming = isStorming(w);
    const overcast = Math.min(1, Math.max(0, (cover - 0.3) / 0.7) + (storming ? 0.4 : snowing ? 0.25 : 0));
    p.overcast = overcast;
    const dim = storming ? 0.62 : 1 - overcast * 0.12;
    for (const k of ['top', 'horizon', 'bottom', 'fog', 'hemiSky']) p[k] = grey(p[k], overcast * 0.85, dim);
    if (storming) {
      const stormSky = new THREE.Color('#2c354c');
      p.top.lerp(stormSky, 0.55);
      p.horizon.lerp(new THREE.Color('#4c5975'), 0.45);
      p.fog.lerp(new THREE.Color('#47536e'), 0.45);
    }
    p.light = grey(p.light, overcast * 0.65);
    p.lightInt *= 1 - overcast * (storming ? 0.68 : 0.55);
    p.hemi *= storming ? 0.88 : 1 + overcast * 0.08;
    p.glow *= 1 - overcast * 0.9;
    p.stars *= 1 - overcast;
    p.alpenglow *= 1 - overcast * 0.7;
    if (overcast > 0.55) p.sunSize *= 0.0001; // zon/maan verdwijnt achter het wolkendek

    const visKm = (w.visibilityM ?? 25000) / 1000;
    if (visKm < 10) {
      const f = 1 - Math.max(0, visKm - 0.4) / 9.6;
      p.fogNear = THREE.MathUtils.lerp(180, 16, f);
      p.fogFar = THREE.MathUtils.lerp(560, 120, f);
    }
    return p;
  }

  #copy(dst, src) {
    for (const k of COLOR_KEYS) dst[k].copy(src[k]);
    for (const k of NUM_KEYS) dst[k] = src[k];
    dst.lightPos.copy(src.lightPos);
  }

  update(dt, time, camera, flash = 0) {
    const a = 1 - Math.exp(-dt * 2.6);
    const c = this.current;
    const t = this.target;
    for (const k of COLOR_KEYS) c[k].lerp(t[k], a);
    for (const k of NUM_KEYS) c[k] += (t[k] - c[k]) * a;
    c.lightPos.lerp(t.lightPos, a);
    this.flash = flash;
    this.skyUniforms.uTime.value = time;
    this.sky.position.copy(camera.position);
    this.#apply();
  }

  #apply() {
    const c = this.current;
    const u = this.skyUniforms;
    const fl = this.flash || 0;
    u.uTop.value.copy(c.top).lerp(new THREE.Color('#cfdfff'), fl * 0.35);
    u.uHorizon.value.copy(c.horizon).lerp(new THREE.Color('#e6f0ff'), fl * 0.55);
    u.uBottom.value.copy(c.bottom);
    u.uSunColor.value.copy(c.sun);
    u.uSunDir.value.copy(c.lightPos).normalize();
    u.uSunSize.value = c.sunSize;
    u.uGlow.value = c.glow;
    u.uStars.value = c.stars;

    this.hemi.color.copy(c.hemiSky);
    this.hemi.groundColor.copy(c.hemiGround);
    this.hemi.intensity = c.hemi + fl * 2.2;
    this.sun.color.copy(c.light);
    this.sun.intensity = c.lightInt + fl * 1.4;
    this.sun.position.copy(c.lightPos);

    this.scene.fog.color.copy(c.fog).lerp(new THREE.Color('#dce8ff'), fl * 0.35);
    this.scene.fog.near = c.fogNear;
    this.scene.fog.far = c.fogFar;
  }

  dispose() {
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.sun.shadow.map?.dispose();
  }
}
