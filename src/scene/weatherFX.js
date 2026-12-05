import * as THREE from 'three';

/**
 * Live atmosferische weer-effecten die het actuele weer direct op de 3D-berg weerspiegelen:
 * 1. Atmosferische Sky Dome (helder alpenblauw, overcast grijs, alpenglow of nacht)
 * 2. Windgedreven stuifsneeuw ("Fumée du Mont Blanc") op de hoogste graten volgens live windrichting
 * 3. Live sneeuwval (dichte vallende sneeuw tijdens sneeuwval/storm)
 * 4. Laag- en middelhooghangende wolkenslierten / mistlagen op basis van cloudCover & zicht
 */

function createRadialSoftSpriteTexture(innerAlpha = 0.85) {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, `rgba(255,255,255,${innerAlpha})`);
  g.addColorStop(0.42, `rgba(240,248,255,${innerAlpha * 0.45})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class WeatherFX {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.softTex = createRadialSoftSpriteTexture(0.92);
    this.mistTex = createRadialSoftSpriteTexture(0.32);

    this.weatherState = null;
    this.mood = 'day';
    this.ridgeSeeds = []; // world positions along high ridges for spindrift

    this._buildSkyDome();
    this._buildSpindrift();
    this._buildSnowfall();
    this._buildMistLayers();
  }

  _buildSkyDome() {
    this.skyUniforms = {
      uZenithColor: { value: new THREE.Color(0x28629e) },
      uHorizonColor: { value: new THREE.Color(0xd6e8f7) },
      uSunDir: { value: new THREE.Vector3(-0.6, 0.55, 0.45).normalize() },
      uSunColor: { value: new THREE.Color(0xfff4dc) },
      uOvercast: { value: 0.0 },
      uIsNight: { value: 0.0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uOvercast;
        uniform float uIsNight;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizonColor, uZenithColor, pow(h, 0.52));

          // Sun disc / Mie atmospheric glow
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float sunGlow = pow(sunDot, 12.0) * 0.35 + pow(sunDot, 180.0) * 0.85;
          sky += uSunColor * sunGlow * (1.0 - uOvercast * 0.85) * (1.0 - uIsNight * 0.8);

          // High-altitude cirrus wisps
          if (h > 0.06 && uIsNight < 0.5) {
            vec2 cUv = dir.xz / (h + 0.18) * 1.6;
            float wisp = noise2(cUv) * 0.6 + noise2(cUv * 2.4 + 4.2) * 0.4;
            float wispMask = smoothstep(0.55, 0.85, wisp) * smoothstep(0.06, 0.32, h) * (0.28 + 0.35 * uOvercast);
            sky = mix(sky, mix(vec3(0.96), uHorizonColor, 0.35), wispMask * 0.45);
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(340, 32, 20), mat);
    this.group.add(this.skyDome);
  }

  _buildSpindrift() {
    const count = 260;
    this.spinCount = count;
    const positions = new Float32Array(count * 3);
    this.spinAges = new Float32Array(count);
    this.spinSeeds = new Uint16Array(count);

    for (let i = 0; i < count; i++) {
      this.spinAges[i] = Math.random();
      this.spinSeeds[i] = i;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.spinMat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: this.softTex,
      size: 1.85,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });

    this.spindriftPoints = new THREE.Points(geo, this.spinMat);
    this.spindriftPoints.frustumCulled = false;
    this.group.add(this.spindriftPoints);
  }

  _buildSnowfall() {
    const count = 900;
    this.snowCount = count;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 115;
      positions[i * 3 + 1] = Math.random() * 58;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 115;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.snowMat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: this.softTex,
      size: 0.55,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(geo, this.snowMat);
    this.snowPoints.visible = false;
    this.snowPoints.frustumCulled = false;
    this.group.add(this.snowPoints);
  }

  _buildMistLayers() {
    this.mistGroup = new THREE.Group();
    this.mistSprites = [];
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.mistTex,
        color: 0xf1f5f9,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      const isLow = i < 12;
      const basePos = new THREE.Vector3(
        (Math.random() - 0.5) * 85,
        isLow ? 8 + Math.random() * 6 : 22 + Math.random() * 14,
        (Math.random() - 0.5) * 85
      );
      const scale = isLow ? 28 + Math.random() * 16 : 24 + Math.random() * 18;
      sp.position.copy(basePos);
      sp.scale.set(scale, scale * 0.45, 1);
      this.mistSprites.push({ sprite: sp, mat, basePos, isLow, phase: Math.random() * 10 });
      this.mistGroup.add(sp);
    }
    this.group.add(this.mistGroup);
  }

  /**
   * Stelt de hoogste bergkam-punten in voor het actieve massief zodat stuifsneeuw
   * ("Fumée du Mont Blanc") altijd van de échte toppen/graten wegwaait.
   */
  setRidgeAnchors(worldPoints) {
    this.ridgeSeeds = worldPoints && worldPoints.length > 0 ? worldPoints : [new THREE.Vector3(0, 28, 0)];
  }

  updateAtmosphere({ mood, weatherState, sunDir, horizonHex }) {
    this.mood = mood;
    this.weatherState = weatherState;

    const cloud = Math.max(0, Math.min(1, (weatherState?.cloudCover ?? 0) / 100));
    const overcast = Math.pow(cloud, 1.15);

    this.skyUniforms.uSunDir.value.copy(sunDir).normalize();
    this.skyUniforms.uOvercast.value = overcast;
    this.skyUniforms.uIsNight.value = mood === 'night' ? 1.0 : 0.0;

    if (mood === 'day') {
      const clearZenith = new THREE.Color(0x2a66a3);
      const stormZenith = new THREE.Color(0x64748b);
      this.skyUniforms.uZenithColor.value.copy(clearZenith).lerp(stormZenith, overcast * 0.88);
      this.skyUniforms.uHorizonColor.value.setHex(horizonHex);
      this.skyUniforms.uSunColor.value.setHex(0xfff5e0);
    } else if (mood === 'alpenglow') {
      this.skyUniforms.uZenithColor.value.setHex(0x1f1938);
      this.skyUniforms.uHorizonColor.value.setHex(horizonHex);
      this.skyUniforms.uSunColor.value.setHex(0xff925c);
    } else {
      this.skyUniforms.uZenithColor.value.setHex(0x030712);
      this.skyUniforms.uHorizonColor.value.setHex(horizonHex);
      this.skyUniforms.uSunColor.value.setHex(0x93c5fd);
    }

    // Spindrift plume strength scales with summit wind speed
    const windTop = weatherState?.windSpeedTop ?? 18;
    const spinStrength = Math.min(1.0, Math.max(0.18, (windTop - 8) / 48));
    this.spinMat.opacity = mood === 'night' ? spinStrength * 0.25 : spinStrength * 0.52;
    this.spinMat.color.setHex(mood === 'alpenglow' ? 0xffe4d6 : mood === 'night' ? 0x93c5fd : 0xffffff);

    // Snowfall intensity driven by live snowfall / weather code
    const sf = weatherState?.snowfall ?? 0;
    const isSnowWeather = sf > 0.05 || [71, 73, 75, 77, 85, 86].includes(weatherState?.weatherCode);
    if (isSnowWeather) {
      this.snowPoints.visible = true;
      this.snowMat.opacity = Math.min(0.88, 0.28 + sf * 0.18);
    } else {
      this.snowPoints.visible = false;
      this.snowMat.opacity = 0;
    }

    // Cloud / Mist deck density driven by cloudLow & cloudMid & visibility
    const lowFrac = (weatherState?.cloudLow ?? 0) / 100;
    const midFrac = (weatherState?.cloudMid ?? 0) / 100;
    const visFactor = weatherState?.visibilityM < 2500 ? 0.35 : 0.0;

    for (const m of this.mistSprites) {
      const f = m.isLow ? lowFrac : Math.max(midFrac, visFactor);
      m.mat.opacity = Math.max(0, Math.min(0.55, f * 0.45));
      m.mat.color.setHex(mood === 'night' ? 0x334155 : mood === 'alpenglow' ? 0xd6b4b8 : 0xf1f5f9);
    }
  }

  update(dt) {
    const windSpeed = this.weatherState?.windSpeedTop ?? 18;
    // Meteorological windDirDeg = direction wind blows FROM; plume blows TOWARD (deg + 180)
    const fromRad = ((this.weatherState?.windDirDeg ?? 250) * Math.PI) / 180;
    const toRad = fromRad + Math.PI;
    // North = -Z, East = +X
    const wx = Math.sin(toRad);
    const wz = -Math.cos(toRad);
    const speedScale = 0.22 + (windSpeed / 40) * 0.85;

    // Update Summit Spindrift Plumes
    if (this.ridgeSeeds.length > 0) {
      const pos = this.spindriftPoints.geometry.attributes.position;
      for (let i = 0; i < this.spinCount; i++) {
        this.spinAges[i] += dt * (0.28 + (i % 5) * 0.06) * speedScale;
        if (this.spinAges[i] > 1.0) this.spinAges[i] -= 1.0;

        const age = this.spinAges[i];
        const anchor = this.ridgeSeeds[this.spinSeeds[i] % this.ridgeSeeds.length];
        const jitterX = Math.sin(i * 12.7) * 0.9;
        const jitterZ = Math.cos(i * 7.3) * 0.9;
        const travel = age * (3.5 + speedScale * 9.5);
        const lift = Math.sin(age * Math.PI) * 1.15 - age * 0.45;

        pos.setXYZ(
          i,
          anchor.x + jitterX + wx * travel,
          anchor.y + 0.3 + lift,
          anchor.z + jitterZ + wz * travel
        );
      }
      pos.needsUpdate = true;
    }

    // Update Falling Snow
    if (this.snowPoints.visible) {
      const pos = this.snowPoints.geometry.attributes.position;
      const fallRate = 4.2 + (this.weatherState?.snowfall ?? 1) * 1.4;
      const driftRate = speedScale * 4.5;
      for (let i = 0; i < this.snowCount; i++) {
        let x = pos.getX(i) + wx * driftRate * dt;
        let y = pos.getY(i) - fallRate * dt;
        let z = pos.getZ(i) + wz * driftRate * dt;
        if (y < 0) y += 58;
        if (x > 57) x -= 115;
        if (x < -57) x += 115;
        if (z > 57) z -= 115;
        if (z < -57) z += 115;
        pos.setXYZ(i, x, y, z);
      }
      pos.needsUpdate = true;
    }

    // Drift Mist / Cloud sprites slowly with live wind
    const t = performance.now() * 0.00025;
    for (const m of this.mistSprites) {
      if (m.mat.opacity <= 0.005) continue;
      m.sprite.position.x = m.basePos.x + Math.sin(t + m.phase) * 7.5 + wx * Math.sin(t * 0.7) * 5;
      m.sprite.position.z = m.basePos.z + Math.cos(t * 0.8 + m.phase) * 6.5 + wz * Math.sin(t * 0.7) * 5;
    }
  }
}
