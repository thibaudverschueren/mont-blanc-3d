import * as THREE from 'three';
import { seededRandom, LOW_POWER } from '../toon.js';
import { isSnowing } from '../../services/weather.js';

/**
 * Sneeuwval (vlokjes over de hele maquette) en sneeuwpluimen die bij harde wind
 * van de hoogste graten waaien. Volledig in de shader geanimeerd: geen CPU-werk per frame.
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

const SNOW_VERT = /* glsl */ `
  uniform float uTime, uScale, uSize, uOpacity;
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
    vAlpha = uOpacity * smoothstep(0.0, 4.0, p.y) * smoothstep(uBox.y, uBox.y - 6.0, p.y);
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
    float life = fract(uTime * (0.22 + aSeed.x * 0.12) + aSeed.y);
    vec2 dir = normalize(uWind + vec2(1e-4));
    vec2 side = vec2(-dir.y, dir.x);
    float reach = 3.0 + 5.0 * uStrength;
    vec3 p = anchor;
    p.xz += dir * life * reach + side * (aSeed.x - 0.5) * (0.6 + life * 2.2);
    p.y += life * 1.6 + sin(life * 6.0 + aSeed.y * 9.0) * 0.25;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (1.2 + life * 2.6) * uScale / -mv.z;
    vAlpha = sin(life * 3.14159) * 0.75 * uStrength;
  }
`;

const BASE_SNOW_Y = -2;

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

    // Sneeuwval
    const count = LOW_POWER ? 520 : 900;
    const box = new THREE.Vector3(model.worldW + 12, Math.max(40, model.elevToY(model.maxElev) + 14), model.worldD + 12);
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

    // Sneeuwpluimen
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
  }

  /** Graten waar de wind sneeuw van blaast (wereldposities, max 8). */
  setAnchors(points) {
    const list = points.slice(0, 8);
    list.forEach((p, i) => this.driftUniforms.uAnchors.value[i].copy(p));
    this.driftUniforms.uAnchorCount.value = list.length;
  }

  setWeather(w) {
    const dirTo = (((w?.summitWindDir ?? 270) + 180) * Math.PI) / 180;
    const wind = new THREE.Vector2(Math.sin(dirTo), -Math.cos(dirTo));
    const summitWind = w?.summitWind ?? 0;

    const snowing = isSnowing(w);
    const rate = Math.min(1, 0.35 + (w?.snowfall ?? 0) / 3);
    this.snowUniforms.uOpacity.value = snowing ? 0.9 : 0;
    this.snowUniforms.uWind.value.copy(wind).multiplyScalar(Math.min(6, summitWind / 12));
    this.snow.visible = snowing;
    this.snow.geometry.setDrawRange(0, Math.floor(this.snow.geometry.attributes.position.count * rate));

    const strength = Math.min(1, Math.max(0, (summitWind - 28) / 45));
    this.driftUniforms.uStrength.value = strength;
    this.driftUniforms.uWind.value.copy(wind);
    this.drift.visible = strength > 0.02 && this.driftUniforms.uAnchorCount.value > 0;
  }

  setViewport(heightPx, pixelRatio) {
    const scale = heightPx * pixelRatio * 0.5;
    this.snowUniforms.uScale.value = scale;
    this.driftUniforms.uScale.value = scale;
  }

  update(time) {
    this.snowUniforms.uTime.value = time;
    this.driftUniforms.uTime.value = time;
  }

  dispose() {
    for (const pts of [this.snow, this.drift]) {
      pts.geometry.dispose();
      pts.material.dispose();
    }
  }
}

