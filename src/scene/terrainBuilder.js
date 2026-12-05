import * as THREE from 'three';

/**
 * Fotorealistische 1:1 terrein-engine op basis van:
 * - echt z14 satellietbeeld (Esri World Imagery, 2048×2048)
 * - echt z14 satelliet-DEM (380×320 voor uitgebreide vallei tot Saint-Gervais & Chamonix)
 * - gebakken 1280×1280 z14 Normal + Cavity-AO kaart
 * - live sneeuwafzetting per hoogte/helling + warme dorpslichtjes in nachtmodus
 */

const texLoader = new THREE.TextureLoader();

export class TerrainModel {
  constructor(sceneKey, demEntry) {
    this.sceneKey = sceneKey;
    this.dem = demEntry;
    this.cols = demEntry.cols;
    this.rows = demEntry.rows;
    this.bounds = demEntry.bounds;
    this.minElev = demEntry.minElev;
    this.maxElev = demEntry.maxElev;

    const bin = atob(demEntry.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const u16 = new Uint16Array(bytes.buffer);
    this.elev = new Float32Array(u16.length);
    for (let i = 0; i < u16.length; i++) {
      this.elev[i] = u16[i] * 0.1;
    }

    const maxDim = Math.max(demEntry.widthMeters, demEntry.depthMeters);
    this.metersToWorld = 128.0 / maxDim;
    this.worldW = demEntry.widthMeters * this.metersToWorld;
    this.worldD = demEntry.depthMeters * this.metersToWorld;

    const detailTex = texLoader.load(demEntry.detailMap || `./data/detail-${sceneKey}.png`);
    detailTex.colorSpace = THREE.NoColorSpace;
    detailTex.minFilter = THREE.LinearMipmapLinearFilter;
    detailTex.magFilter = THREE.LinearFilter;
    detailTex.anisotropy = 8;

    const satTex = texLoader.load(demEntry.satMap || `./data/sat-${sceneKey}.jpg`);
    satTex.colorSpace = THREE.SRGBColorSpace;
    satTex.minFilter = THREE.LinearMipmapLinearFilter;
    satTex.magFilter = THREE.LinearFilter;
    satTex.anisotropy = 8;

    this.group = new THREE.Group();
    this.mesh = null;
    this.shaderUniforms = {
      uSatMap: { value: satTex },
      uDetailMap: { value: detailTex },
      uSnowLow: { value: 5.0 },
      uSnowMidLow: { value: 40.0 },
      uSnowTete: { value: 65.0 },
      uSnowGouter: { value: 290.0 },
      uSnowTop: { value: 350.0 },
      uOvercast: { value: 0.0 },
      uNightFactor: { value: 0.0 },
      uAlpenglowFactor: { value: 0.0 },
      uHalfSize: { value: new THREE.Vector2(this.worldW * 0.5, this.worldD * 0.5) },
      uContours: { value: 0.0 },
    };

    this._buildTerrainMesh();
  }

  sampleElevation(lat, lon) {
    const { latMin, latMax, lonMin, lonMax } = this.bounds;
    let u = ((lon - lonMin) / (lonMax - lonMin)) * (this.cols - 1);
    let v = ((latMax - lat) / (latMax - latMin)) * (this.rows - 1);
    u = Math.max(0, Math.min(this.cols - 1.0001, u));
    v = Math.max(0, Math.min(this.rows - 1.0001, v));

    const c0 = Math.floor(u);
    const r0 = Math.floor(v);
    const c1 = Math.min(c0 + 1, this.cols - 1);
    const r1 = Math.min(r0 + 1, this.rows - 1);
    const wu = u - c0;
    const wv = v - r0;

    const e00 = this.elev[r0 * this.cols + c0];
    const e10 = this.elev[r0 * this.cols + c1];
    const e01 = this.elev[r1 * this.cols + c0];
    const e11 = this.elev[r1 * this.cols + c1];

    return (e00 * (1 - wu) + e10 * wu) * (1 - wv) + (e01 * (1 - wu) + e11 * wu) * wv;
  }

  latLonToWorld(lat, lon, yOffset = 0) {
    const { latMin, latMax, lonMin, lonMax } = this.bounds;
    const nx = (lon - lonMin) / (lonMax - lonMin) - 0.5;
    const nz = (latMax - lat) / (latMax - latMin) - 0.5;
    const x = nx * this.worldW;
    const z = nz * this.worldD;
    const elev = this.sampleElevation(lat, lon);
    const y = (elev - this.minElev) * this.metersToWorld + yOffset;
    return new THREE.Vector3(x, y, z);
  }

  worldToSurfaceY(x, z) {
    const { latMin, latMax, lonMin, lonMax } = this.bounds;
    const nx = x / this.worldW + 0.5;
    const nz = z / this.worldD + 0.5;
    const lon = lonMin + Math.max(0, Math.min(1, nx)) * (lonMax - lonMin);
    const lat = latMax - Math.max(0, Math.min(1, nz)) * (latMax - latMin);
    const elev = this.sampleElevation(lat, lon);
    return (elev - this.minElev) * this.metersToWorld;
  }

  setSnowDepths(snowArr) {
    if (!Array.isArray(snowArr) || snowArr.length < 5) return;
    this.shaderUniforms.uSnowLow.value = snowArr[0];
    this.shaderUniforms.uSnowMidLow.value = snowArr[1];
    this.shaderUniforms.uSnowTete.value = snowArr[2];
    this.shaderUniforms.uSnowGouter.value = snowArr[3];
    this.shaderUniforms.uSnowTop.value = snowArr[4];
  }

  setOvercast(overcastFrac) {
    this.shaderUniforms.uOvercast.value = Math.max(0, Math.min(1, overcastFrac));
  }

  setNightFactor(val) {
    this.shaderUniforms.uNightFactor.value = Math.max(0, Math.min(1, val));
  }

  setAlpenglowFactor(val) {
    this.shaderUniforms.uAlpenglowFactor.value = Math.max(0, Math.min(1, val));
  }

  setShowContours(show) {
    this.shaderUniforms.uContours.value = show ? 1.0 : 0.0;
  }

  _buildTerrainMesh() {
    const geom = new THREE.PlaneGeometry(this.worldW, this.worldD, this.cols - 1, this.rows - 1);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    const count = this.cols * this.rows;
    const aElevM = new Float32Array(count);

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        const eC = this.elev[idx];
        pos.setY(idx, (eC - this.minElev) * this.metersToWorld);
        aElevM[idx] = eC;
      }
    }

    geom.setAttribute('aElevM', new THREE.BufferAttribute(aElevM, 1));
    geom.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.02,
    });

    const uniforms = this.shaderUniforms;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aElevM;
          varying float vElevM;
          varying vec2 vTerrainUv;
          varying vec3 vTerrainWorldPos;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vElevM = aElevM;
          vTerrainUv = uv;
          vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uSatMap;
          uniform sampler2D uDetailMap;
          uniform float uSnowLow;
          uniform float uSnowMidLow;
          uniform float uSnowTete;
          uniform float uSnowGouter;
          uniform float uSnowTop;
          uniform float uOvercast;
          uniform float uNightFactor;
          uniform float uAlpenglowFactor;
          uniform vec2 uHalfSize;
          uniform float uContours;
          varying float vElevM;
          varying vec2 vTerrainUv;
          varying vec3 vTerrainWorldPos;

          float hash21(vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.23);
            return fract(p.x * p.y);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
              mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          float fbm(vec2 p) {
            float v = 0.0;
            float a = 0.5;
            for (int i = 0; i < 4; i++) {
              v += a * vnoise(p);
              p = p * 2.06 + vec2(11.3, 7.1);
              a *= 0.5;
            }
            return v;
          }

          float ridgedRock(vec2 p) {
            float sum = 0.0;
            float amp = 0.55;
            float freq = 1.0;
            for (int i = 0; i < 3; i++) {
              float n = 1.0 - abs(vnoise(p * freq) * 2.0 - 1.0);
              sum += n * n * amp;
              freq *= 2.15;
              amp *= 0.48;
            }
            return sum;
          }

          float sampleSnowCm(float elev) {
            if (elev <= 1035.0) return uSnowLow;
            if (elev <= 2372.0) return mix(uSnowLow, uSnowMidLow, (elev - 1035.0) / 1337.0);
            if (elev <= 3167.0) return mix(uSnowMidLow, uSnowTete, (elev - 2372.0) / 795.0);
            if (elev <= 3835.0) return mix(uSnowTete, uSnowGouter, (elev - 3167.0) / 668.0);
            if (elev <= 4806.0) return mix(uSnowGouter, uSnowTop, (elev - 3835.0) / 971.0);
            return uSnowTop;
          }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec3 satCol = texture2D(uSatMap, vTerrainUv).rgb;
          vec3 detailSample = texture2D(uDetailMap, vTerrainUv).rgb;
          float dnx = detailSample.r * 2.0 - 1.0;
          float dnz = detailSample.g * 2.0 - 1.0;
          float dny = sqrt(max(0.001, 1.0 - clamp(dnx * dnx + dnz * dnz, 0.0, 0.999)));
          vec3 nReal = normalize(vec3(dnx, dny, dnz));
          float cavityAO = detailSample.b;

          float slopeDeg = acos(clamp(nReal.y, 0.0, 1.0)) * 57.29578;
          vec2 wp = vTerrainWorldPos.xz;
          float nLarge = fbm(wp * 0.14);
          float rockStrata = ridgedRock(wp * 1.6 + vec2(vElevM * 0.004, 0.0));
          float fineRock = ridgedRock(wp * 4.4 - vec2(0.0, vElevM * 0.003));
          float microGrain = vnoise(wp * 11.5);
          float sastrugi = vnoise(vec2(wp.x * 2.1 + wp.y * 0.8, wp.y * 3.8));

          // Enhance crispness & micro-texture of summer satellite terrain
          float satLuma = dot(satCol, vec3(0.299, 0.587, 0.114));
          vec3 satVivid = mix(vec3(satLuma), satCol, 1.24);
          satVivid = clamp(pow(max(satVivid, vec3(0.001)), vec3(0.95)), 0.0, 1.0);
          float graniteDetail = mix(0.84, 1.18, fineRock * 0.65 + microGrain * 0.35);
          satVivid *= mix(1.0, graniteDetail, smoothstep(20.0, 44.0, slopeDeg));

          // Live Open-Meteo snow accumulation over satellite terrain
          float snowCm = sampleSnowCm(vElevM + (nLarge - 0.5) * 130.0);
          float depthCover = smoothstep(5.0, 46.0, snowCm);
          float maxHoldSlope = mix(32.0, 58.0, clamp(snowCm / 260.0, 0.0, 1.0));
          float slopeHold = 1.0 - smoothstep(maxHoldSlope - 7.5, maxHoldSlope + 4.5, slopeDeg + (rockStrata - 0.5) * 9.5);
          float southAspect = clamp(nReal.z * 0.5 + 0.5, 0.0, 1.0);
          float aspectMelt = smoothstep(8.0, 54.0, snowCm - southAspect * 16.0);
          float freshSnowMask = clamp(depthCover * slopeHold * (0.46 + 0.54 * aspectMelt), 0.0, 1.0);

          // Keep dark steep satellite rock exposed even in deep snow
          float rockProtect = smoothstep(37.0, 52.0, slopeDeg) * (1.0 - smoothstep(0.45, 0.75, satLuma));
          freshSnowMask *= (1.0 - rockProtect * 0.68);

          // Subtle glacial blue ice exposure in mid-high crevasse & serac zones (2200m - 4150m)
          float glacierElevMask = smoothstep(2050.0, 2550.0, vElevM) * (1.0 - smoothstep(3850.0, 4350.0, vElevM));
          float seracZone = smoothstep(0.56, 0.34, cavityAO) * smoothstep(18.0, 40.0, slopeDeg);
          float glacierIceMask = glacierElevMask * seracZone * smoothstep(0.32, 0.68, satLuma);

          vec3 snowTint = mix(vec3(0.79, 0.87, 0.96), vec3(0.975, 0.988, 1.0), clamp(0.48 + nReal.y * 0.52, 0.0, 1.0));
          snowTint = mix(snowTint, vec3(0.46, 0.73, 0.91), glacierIceMask * 0.55);
          vec3 finalAlbedo = mix(satVivid, snowTint, freshSnowMask * 0.92);

          // Sculptural topographic cavity AO from z14 DEM
          float aoFactor = mix(0.66, 1.08, cavityAO);
          finalAlbedo *= aoFactor;
          finalAlbedo = mix(finalAlbedo, finalAlbedo * vec3(0.90, 0.92, 0.95), uOvercast * 0.42);

          // Estimate snow/ice roughness factor
          float satSnowLikelihood = smoothstep(0.42, 0.72, satLuma) * (1.0 - smoothstep(35.0, 52.0, slopeDeg));
          float snowSurf = max(freshSnowMask, satSnowLikelihood);

          // Subtle crisp alpenglow rose-gold kiss on sunlit upper peaks above 2800m
          if (uAlpenglowFactor > 0.02) {
            float glowAlt = smoothstep(2600.0, 3900.0, vElevM);
            float sunFacing = clamp(dot(nReal, normalize(vec3(0.72, 0.32, 0.55))), 0.0, 1.0);
            vec3 glowTint = mix(finalAlbedo, finalAlbedo * vec3(1.16, 0.86, 0.80) + vec3(0.09, 0.03, 0.025), glowAlt * sunFacing);
            finalAlbedo = mix(finalAlbedo, glowTint, uAlpenglowFactor * 0.85);
          }

          if (uContours > 0.5) {
            float f100 = abs(fract(vElevM / 100.0 + 0.5) - 0.5) / max(0.0001, fwidth(vElevM / 100.0));
            float f500 = abs(fract(vElevM / 500.0 + 0.5) - 0.5) / max(0.0001, fwidth(vElevM / 500.0));
            float l100 = 1.0 - smoothstep(0.0, 1.15, f100);
            float l500 = 1.0 - smoothstep(0.0, 1.55, f500);
            finalAlbedo = mix(finalAlbedo, vec3(0.08, 0.25, 0.38), clamp(l100 * 0.14 + l500 * 0.30, 0.0, 0.42));
          }

          diffuseColor.rgb *= finalAlbedo;`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          // Crisp sunlit snow micro-glint (clear days)
          if (snowSurf > 0.45 && uOvercast < 0.65 && uNightFactor < 0.5) {
            float glintNoise = hash21(floor(wp * 26.0));
            float sparkleMask = smoothstep(0.965, 0.996, glintNoise) * clamp(nReal.y, 0.0, 1.0);
            totalEmissiveRadiance += vec3(0.95, 0.98, 1.0) * sparkleMask * (1.0 - uOvercast) * 0.22;
          }
          // Warm village lights in valley towns (Saint-Gervais, Les Houches, Chamonix) at night/alpenglow
          if (uNightFactor > 0.02 && vElevM < 1320.0 && slopeDeg < 15.0) {
            float roofOrRoad = smoothstep(0.20, 0.52, satLuma);
            float townPatch = smoothstep(0.45, 0.72, fbm(wp * 0.42));
            float sparkle = smoothstep(0.74, 0.94, vnoise(wp * 4.8));
            float lightAmt = roofOrRoad * townPatch * sparkle * uNightFactor;
            totalEmissiveRadiance += vec3(1.0, 0.70, 0.30) * lightAmt * 1.55;
          }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          float baseRough = mix(0.84, 0.68, uOvercast * 0.5);
          roughnessFactor = mix(baseRough, 0.38, snowSurf);`
        )
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
          float eps = 0.04;
          float rockFn0 = ridgedRock(wp * 1.6) * 0.36 + ridgedRock(wp * 4.4) * 0.24;
          float rockFnx = ridgedRock((wp + vec2(eps, 0.0)) * 1.6) * 0.36 + ridgedRock((wp + vec2(eps, 0.0)) * 4.4) * 0.24;
          float rockFnz = ridgedRock((wp + vec2(0.0, eps)) * 1.6) * 0.36 + ridgedRock((wp + vec2(0.0, eps)) * 4.4) * 0.24;
          float snowFn0 = sastrugi * 0.16;
          float snowFnx = vnoise(vec2((wp.x + eps) * 2.1 + wp.y * 0.8, wp.y * 3.8)) * 0.16;
          float snowFnz = vnoise(vec2(wp.x * 2.1 + (wp.y + eps) * 0.8, (wp.y + eps) * 3.8)) * 0.16;
          float h0 = mix(rockFn0, snowFn0, snowSurf);
          float hx = mix(rockFnx, snowFnx, snowSurf);
          float hz = mix(rockFnz, snowFnz, snowSurf);
          float gx = (hx - h0) / eps;
          float gz = (hz - h0) / eps;
          float bumpStrength = mix(0.18, 0.042, snowSurf);
          vec3 worldNormalBumped = normalize(nReal - vec3(gx, 0.0, gz) * bumpStrength);
          normal = normalize(mat3(viewMatrix) * worldNormalBumped);`
        )
        .replace(
          '#include <fog_fragment>',
          `#include <fog_fragment>
          #ifdef USE_FOG
            vec2 normEdge = abs(vTerrainWorldPos.xz) / max(uHalfSize, vec2(1.0));
            float edgeDist = max(normEdge.x, normEdge.y);
            float edgeFade = smoothstep(0.85, 0.995, edgeDist);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, edgeFade);
          #endif`
        );
    };

    this.mesh = new THREE.Mesh(geom, mat);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.group.add(this.mesh);
  }
}
