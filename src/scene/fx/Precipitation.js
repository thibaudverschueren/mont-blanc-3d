import * as THREE from 'three';
import { seededRandom, LOW_POWER } from '../toon.js';
import { isRaining, isSnowing, isStorming } from '../../services/weather.js';

/**
 * Neerslag & wind-effecten over de hele maquette:
 * - Sneeuwvlokjes (boven de vriesgrens, of overal bij lage vorst)
 * - Regenstrepen (onder de vriesgrens in dal- en middelgebergtezone)
 * - Sneeuwpluimen (spindrift) die bij stevige wind van de hoogste graten waaien
 * - 3D-bliksemschichten vanaf onweerswolken naar de toppen tijdens onweer.
 */

const FLAKE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    gl_FragColor = vec4(uColor, vAlpha * smoothstep(0.5, 0.18, d));
    #include <colorspace_fragment>
  }
`;

const RAIN_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float streak = smoothstep(0.11, 0.02, abs(c.x + c.y * 0.22)) * smoothstep(0.5, 0.08, abs(c.y));
    if (streak < 0.02) discard;
    gl_FragColor = vec4(uColor, vAlpha * streak);
    #include <colorspace_fragment>
  }
`;

const SNOW_VERT = /* glsl */ `
  uniform float uTime, uScale, uSize, uOpacity, uFreezeY;
  uniform vec3 uBox;
  uniform vec2 uWind;
  attribute vec3 aSeed;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float fall = uTime * (1.6 + aSeed.x * 1.4);
    p.y = mod(p.y - fall, uBox.y);
    p.x = mod(p.x + uWind.x * uTime + sin(uTime * 0.9 + aSeed.y * 6.28) * 0.6 + uBox.x * 0.5, uBox.x) - uBox.x * 0.5;
    p.z = mod(p.z + uWind.y * uTime + cos(uTime * 0.7 + aSeed.z * 6.28) * 0.6 + uBox.z * 0.5, uBox.z) - uBox.z * 0.5;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (0.6 + aSeed.x * 0.8) * uScale / -mv.z;
    float aboveFreeze = smoothstep(uFreezeY - 3.0, uFreezeY + 1.0, p.y);
    vAlpha = uOpacity * aboveFreeze * smoothstep(0.0, 4.0, p.y) * smoothstep(uBox.y, uBox.y - 6.0, p.y);
  }
`;

const RAIN_VERT = /* glsl */ `
  uniform float uTime, uScale, uSize, uOpacity, uFreezeY;
  uniform vec3 uBox;
  uniform vec2 uWind;
  attribute vec3 aSeed;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float fall = uTime * (12.0 + aSeed.x * 5.0);
    p.y = mod(p.y - fall, max(6.0, uFreezeY + 3.0));
    p.x = mod(p.x + uWind.x * 1.4 * uTime + uBox.x * 0.5, uBox.x) - uBox.x * 0.5;
    p.z = mod(p.z + uWind.y * 1.4 * uTime + uBox.z * 0.5, uBox.z) - uBox.z * 0.5;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (0.75 + aSeed.y * 0.55) * uScale / -mv.z;
    float belowFreeze = 1.0 - smoothstep(uFreezeY - 1.5, uFreezeY + 2.0, p.y);
    vAlpha = uOpacity * belowFreeze * smoothstep(0.0, 2.5, p.y);
  }
`;

const DRIFT_VERT = /* glsl */ `
  uniform float uTime, uScale, uStrength;
  uniform vec3 uAnchors[8];
  uniform int uAnchorCount;
  uniform vec2 uWind;
  attribute vec3 aSeed;
  varying float vAlpha;
  void main() {
    int idx = int(mod(aSeed.z * 97.0, float(max(uAnchorCount, 1))));
    vec3 anchor = uAnchors[idx];
    float life = fract(uTime * (0.24 + aSeed.x * 0.14) + aSeed.y);
    vec2 dir = normalize(uWind + vec2(1e-4));
    vec2 side = vec2(-dir.y, dir.x);
    float reach = 3.4 + 5.6 * uStrength;
    vec3 p = anchor;
    p.xz += dir * life * reach + side * (aSeed.x - 0.5) * (0.6 + life * 2.2);
    p.y += life * 1.6 + sin(life * 6.0 + aSeed.y * 9.0) * 0.25;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (1.2 + life * 2.6) * uScale / -mv.z;
    vAlpha = sin(life * 3.14159) * 0.78 * uStrength;
  }
`;

const BASE_SNOW_Y = -2;
const BOLT_SEGMENTS = 10;

function seeds(count, rand) {
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < arr.length; i++) arr[i] = rand();
  return arr;
}

export class Precipitation {
  constructor(model) {
    this.model = model;
    this.group = new THREE.Group();
    this.group.name = 'precipitation';
    const rand = seededRandom(`snow-${model.sceneId}`);
    const box = new THREE.Vector3(model.worldW + 12, Math.max(40, model.elevToY(model.maxElev) + 14), model.worldD + 12);

    // 1. Sneeuwval
    const count = LOW_POWER ? 520 : 900;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rand() - 0.5) * box.x;
      pos[i * 3 + 1] = rand() * box.y;
      pos[i * 3 + 2] = (rand() - 0.5) * box.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds(count, rand), 3));
    this.snowUniforms = {
      uTime: { value: 0 },
      uScale: { value: 400 },
      uSize: { value: 0.32 },
      uOpacity: { value: 0 },
      uFreezeY: { value: -100 },
      uBox: { value: box },
      uWind: { value: new THREE.Vector2() },
      uColor: { value: new THREE.Color('#ffffff') },
    };
    this.snow = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.snowUniforms,
        vertexShader: SNOW_VERT,
        fragmentShader: FLAKE_FRAG,
        transparent: true,
        depthWrite: false,
      })
    );
    this.snow.frustumCulled = false;
    this.snow.position.y = BASE_SNOW_Y;
    this.snow.visible = false;
    this.group.add(this.snow);

    // 2. Regen (onder de vriesgrens)
    const rainCount = LOW_POWER ? 440 : 760;
    const rPos = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      rPos[i * 3] = (rand() - 0.5) * box.x;
      rPos[i * 3 + 1] = rand() * box.y * 0.7;
      rPos[i * 3 + 2] = (rand() - 0.5) * box.z;
    }
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
    rGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds(rainCount, rand), 3));
    this.rainUniforms = {
      uTime: { value: 0 },
      uScale: { value: 400 },
      uSize: { value: 0.75 },
      uOpacity: { value: 0 },
      uFreezeY: { value: 18 },
      uBox: { value: box },
      uWind: { value: new THREE.Vector2() },
      uColor: { value: new THREE.Color('#a8d4ff') },
    };
    this.rain = new THREE.Points(
      rGeo,
      new THREE.ShaderMaterial({
        uniforms: this.rainUniforms,
        vertexShader: RAIN_VERT,
        fragmentShader: RAIN_FRAG,
        transparent: true,
        depthWrite: false,
      })
    );
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.group.add(this.rain);

    // 3. Sneeuwpluimen (spindrift)
    const driftCount = LOW_POWER ? 260 : 480;
    const dgeo = new THREE.BufferGeometry();
    dgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(driftCount * 3), 3));
    dgeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds(driftCount, rand), 3));
    this.driftUniforms = {
      uTime: { value: 0 },
      uScale: { value: 400 },
      uStrength: { value: 0 },
      uAnchors: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
      uAnchorCount: { value: 0 },
      uWind: { value: new THREE.Vector2(1, 0) },
      uColor: { value: new THREE.Color('#f4f8ff') },
    };
    this.drift = new THREE.Points(
      dgeo,
      new THREE.ShaderMaterial({
        uniforms: this.driftUniforms,
        vertexShader: DRIFT_VERT,
        fragmentShader: FLAKE_FRAG,
        transparent: true,
        depthWrite: false,
      })
    );
    this.drift.frustumCulled = false;
    this.drift.visible = false;
    this.group.add(this.drift);

    // 4. Bliksemschicht (tijdens onweer)
    this.anchors = [];
    this.storming = false;
    this.nextBoltIn = 1.2;
    this.boltLife = 0;
    this.boltDur = 0.32;
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BOLT_SEGMENTS * 3), 3));
    this.boltMat = new THREE.LineBasicMaterial({
      color: '#edf5ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.bolt = new THREE.Line(bGeo, this.boltMat);
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    this.bolt.renderOrder = 20;
    this.group.add(this.bolt);
  }

  /** Graten waar de wind sneeuw van blaast en bliksem op kan inslaan (max 8). */
  setAnchors(points) {
    const list = points.slice(0, 8);
    this.anchors = list.map((p) => p.clone());
    list.forEach((p, i) => this.driftUniforms.uAnchors.value[i].copy(p));
    this.driftUniforms.uAnchorCount.value = list.length;
  }

  setWeather(w) {
    const dirTo = (((w?.summitWindDir ?? 270) + 180) * Math.PI) / 180;
    const wind = new THREE.Vector2(Math.sin(dirTo), -Math.cos(dirTo));
    const summitWind = w?.summitWind ?? 0;
    const freezeElev = w?.freezingLevel ?? 3200;
    const freezeY = this.model.elevToY(freezeElev);

    const snowing = isSnowing(w);
    const storming = isStorming(w);
    const raining = isRaining(w);

    const showSnow = snowing || (storming && freezeElev < this.model.maxElev - 200);
    const snowRate = Math.min(1, 0.35 + (w?.snowfall ?? (storming ? 1.4 : 0)) / 3);
    this.snowUniforms.uOpacity.value = showSnow ? 0.9 : 0;
    this.snowUniforms.uFreezeY.value = raining ? freezeY - BASE_SNOW_Y : -100;
    this.snowUniforms.uWind.value.copy(wind).multiplyScalar(Math.min(6, summitWind / 12));
    this.snow.visible = showSnow;
    this.snow.geometry.setDrawRange(0, Math.floor(this.snow.geometry.attributes.position.count * snowRate));

    const rainRate = Math.min(1, 0.35 + (w?.precipitation ?? (storming ? 6 : 1)) / 8);
    this.rainUniforms.uOpacity.value = raining ? 0.68 : 0;
    this.rainUniforms.uFreezeY.value = Math.max(4, freezeY);
    this.rainUniforms.uWind.value.copy(wind).multiplyScalar(Math.min(5, summitWind / 14));
    this.rain.visible = raining;
    this.rain.geometry.setDrawRange(0, Math.floor(this.rain.geometry.attributes.position.count * rainRate));

    const strength = Math.min(1, Math.max(0, (summitWind - 22) / 42));
    this.driftUniforms.uStrength.value = strength;
    this.driftUniforms.uWind.value.copy(wind);
    this.drift.visible = strength > 0.02 && this.driftUniforms.uAnchorCount.value > 0;

    this.storming = storming;
    if (!storming) {
      this.bolt.visible = false;
      this.boltMat.opacity = 0;
      this.boltLife = 0;
    } else if (this.nextBoltIn > 1.2) {
      this.nextBoltIn = 0.8; // bij inschakelen van Onweer snel de eerste schicht tonen
    }
  }

  #spawnBolt() {
    const target = this.anchors.length
      ? this.anchors[Math.floor(Math.random() * this.anchors.length)]
      : new THREE.Vector3(0, this.model.elevToY(this.model.maxElev), 0);
    const startY = Math.max(target.y + 18, this.model.elevToY(this.model.maxElev) + 12);
    const startX = target.x + (Math.random() - 0.5) * 14;
    const startZ = target.z + (Math.random() - 0.5) * 14;
    const arr = this.bolt.geometry.attributes.position.array;
    for (let i = 0; i < BOLT_SEGMENTS; i++) {
      const f = i / (BOLT_SEGMENTS - 1);
      const jitter = i === 0 || i === BOLT_SEGMENTS - 1 ? 0 : (1 - Math.abs(f - 0.5)) * 3.2;
      arr[i * 3] = THREE.MathUtils.lerp(startX, target.x, f) + (Math.random() - 0.5) * jitter;
      arr[i * 3 + 1] = THREE.MathUtils.lerp(startY, target.y, f);
      arr[i * 3 + 2] = THREE.MathUtils.lerp(startZ, target.z, f) + (Math.random() - 0.5) * jitter;
    }
    this.bolt.geometry.attributes.position.needsUpdate = true;
    this.bolt.visible = true;
    this.boltLife = this.boltDur;
  }

  setViewport(heightPx, pixelRatio) {
    const scale = heightPx * pixelRatio * 0.5;
    this.snowUniforms.uScale.value = scale;
    this.rainUniforms.uScale.value = scale;
    this.driftUniforms.uScale.value = scale;
  }

  /** Werkt animatie bij en geeft de actuele bliksemflits-sterkte (0..1) terug voor Atmosphere. */
  update(dt, time) {
    this.snowUniforms.uTime.value = time;
    this.rainUniforms.uTime.value = time;
    this.driftUniforms.uTime.value = time;

    if (!this.storming) return 0;
    let flash = 0;
    if (this.boltLife > 0) {
      this.boltLife = Math.max(0, this.boltLife - dt);
      const k = this.boltLife / this.boltDur;
      // dubbele flits zoals echte alpenbliksem
      const flicker = k > 0.72 ? 1.0 : k > 0.52 ? 0.25 : k > 0.25 ? 0.85 : k * 2.5;
      this.boltMat.opacity = Math.min(1, flicker);
      flash = flicker;
      if (this.boltLife <= 0) {
        this.bolt.visible = false;
        this.boltMat.opacity = 0;
      }
    } else {
      this.nextBoltIn -= dt;
      if (this.nextBoltIn <= 0) {
        this.#spawnBolt();
        this.nextBoltIn = 2.4 + Math.random() * 2.8;
      }
    }
    return flash;
  }

  dispose() {
    for (const obj of [this.snow, this.rain, this.drift, this.bolt]) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
  }
}
