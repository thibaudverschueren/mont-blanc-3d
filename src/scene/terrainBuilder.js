import * as THREE from 'three';

/**
 * AAA-detail 1:1 terrein-engine op basis van zoom-14 DEM-hoogtegrid +
 * gebakken 1024×1024 Normal/Cavity-AO detailmap + GPU PBR-shader met:
 * - analytische ridged-rock & sastrugi micro-normaalverstoring (zonder quad-blokjes)
 * - fysieke sneeuwafzetting per hoogte & helling uit live Open-Meteo sneeuwhoogtes
 * - dynamische PBR-ruwheid (glanzend gletsjerijs, sneeuwkorst, mat graniet)
 * - live overcast/natheid + naadloze horizon-overgang
 */

const detailTextureLoader = new THREE.TextureLoader();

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
    this.metersToWorld = 120.0 / maxDim;
    this.worldW = demEntry.widthMeters * this.metersToWorld;
    this.worldD = demEntry.depthMeters * this.metersToWorld;

    // Load full-res z14 normal + cavity/AO map (RGB)
    const detailTex = detailTextureLoader.load(demEntry.detailMap || `./data/detail-${sceneKey}.png`);
    detailTex.colorSpace = THREE.NoColorSpace;
    detailTex.minFilter = THREE.LinearMipmapLinearFilter;
    detailTex.magFilter = THREE.LinearFilter;
    detailTex.anisotropy = 8;

    this.group = new THREE.Group();
    this.mesh = null;
    this.shaderUniforms = {
      uDetailMap: { value: detailTex },
      uSnowLow: { value: 5.0 },
      uSnowMidLow: { value: 40.0 },
      uSnowTete: { value: 65.0 },
      uSnowGouter: { value: 290.0 },
      uSnowTop: { value: 350.0 },
      uOvercast: { value: 0.0 },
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

  setShowContours(show) {
    this.shaderUniforms.uContours.value = show ? 1.0 : 0.0;
  }

  _buildTerrainMesh() {
    const geom = new THREE.PlaneGeometry(this.worldW, this.worldD, this.cols - 1, this.rows - 1);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    const count = this.cols * this.rows;
    const aElevM = new Float32Array(count);
    const aGlacier = new Float32Array(count);

    const dxMeters = this.dem.widthMeters / (this.cols - 1);
    const dyMeters = this.dem.depthMeters / (this.rows - 1);
    const { latMin, latMax, lonMin, lonMax } = this.bounds;

    for (let r = 0; r < this.rows; r++) {
      const lat = latMax - (r / (this.rows - 1)) * (latMax - latMin);
      for (let c = 0; c < this.cols; c++) {
        const lon = lonMin + (c / (this.cols - 1)) * (lonMax - lonMin);
        const idx = r * this.cols + c;
        const eC = this.elev[idx];
        pos.setY(idx, (eC - this.minElev) * this.metersToWorld);
        aElevM[idx] = eC;

        const cL = Math.max(0, c - 1);
        const cR = Math.min(this.cols - 1, c + 1);
        const rU = Math.max(0, r - 1);
        const rD = Math.min(this.rows - 1, r + 1);
        const eW = this.elev[r * this.cols + cL];
        const eE = this.elev[r * this.cols + cR];
        const eN = this.elev[rU * this.cols + c];
        const eS = this.elev[rD * this.cols + c];

        const dzdx = (eE - eW) / (2 * dxMeters);
        const dzdy = (eS - eN) / (2 * dyMeters);
        const slopeDeg = (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
        const laplacian = (eE + eW + eN + eS) * 0.25 - eC;

        let gScore = 0;
        if (this.sceneKey === 'montblanc') {
          if (lon > 6.91 && lat > 45.875 && lat < 45.934 && eC > 1650 && eC < 2850 && slopeDeg < 22 && laplacian > 0.7) {
            gScore = 1.0;
          }
        }
        if (gScore < 1.0 && eC > 2250 && slopeDeg < 25 && laplacian > 1.2) {
          gScore = Math.min(1.0, ((laplacian - 1.2) / 3.8) * ((25 - slopeDeg) / 9.0));
        }
        aGlacier[idx] = gScore;
      }
    }

    geom.setAttribute('aElevM', new THREE.BufferAttribute(aElevM, 1));
    geom.setAttribute('aGlacier', new THREE.BufferAttribute(aGlacier, 1));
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
          attribute float aGlacier;
          varying float vElevM;
          varying float vGlacier;
          varying vec2 vTerrainUv;
          varying vec3 vTerrainWorldPos;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vElevM = aElevM;
          vGlacier = aGlacier;
          vTerrainUv = uv;
          vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uDetailMap;
          uniform float uSnowLow;
          uniform float uSnowMidLow;
          uniform float uSnowTete;
          uniform float uSnowGouter;
          uniform float uSnowTop;
          uniform float uOvercast;
          uniform vec2 uHalfSize;
          uniform float uContours;
          varying float vElevM;
          varying float vGlacier;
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
          vec3 detailSample = texture2D(uDetailMap, vTerrainUv).rgb;
          float dnx = detailSample.r * 2.0 - 1.0;
          float dnz = detailSample.g * 2.0 - 1.0;
          float dny = sqrt(max(0.001, 1.0 - clamp(dnx * dnx + dnz * dnz, 0.0, 0.999)));
          vec3 nReal = normalize(vec3(dnx, dny, dnz));
          float cavityAO = detailSample.b; // darker in couloirs/gullies, bright on ridges

          float slopeDeg = acos(clamp(nReal.y, 0.0, 1.0)) * 57.29578;
          vec2 wp = vTerrainWorldPos.xz;
          float nLarge = fbm(wp * 0.16);
          float nDetail = fbm(wp * 0.85);
          float rockStrata = ridgedRock(wp * 1.45 + vec2(vElevM * 0.004, 0.0));
          float sastrugi = vnoise(vec2(wp.x * 1.6 + wp.y * 0.7, wp.y * 3.1));

          float elevJit = vElevM + (nLarge - 0.5) * 165.0 + (nDetail - 0.5) * 55.0;

          // Realistic alpine rock, moraine, subalpine meadow, forest palette
          vec3 colForest = mix(vec3(0.08, 0.17, 0.12), vec3(0.15, 0.26, 0.16), nDetail);
          vec3 colMeadow = mix(vec3(0.24, 0.30, 0.19), vec3(0.36, 0.37, 0.27), nLarge);
          vec3 colMoraine = mix(vec3(0.29, 0.28, 0.26), vec3(0.41, 0.38, 0.35), nDetail);
          vec3 colGranite = mix(vec3(0.16, 0.19, 0.24), vec3(0.36, 0.39, 0.45), rockStrata * 0.75 + nDetail * 0.25);

          vec3 baseCol = colForest;
          baseCol = mix(baseCol, colMeadow, smoothstep(1620.0, 2060.0, elevJit));
          baseCol = mix(baseCol, colMoraine, smoothstep(2100.0, 2620.0, elevJit));
          baseCol = mix(baseCol, colGranite, smoothstep(2620.0, 3100.0, elevJit));

          float cliffMask = smoothstep(28.0, 41.0, slopeDeg + (rockStrata - 0.5) * 7.5);
          baseCol = mix(baseCol, colGranite, cliffMask);

          // Bare glacier ice channels
          float crevasseWave = sin(vElevM * 0.13 + nLarge * 7.5) * 0.5 + 0.5;
          vec3 colIce = mix(vec3(0.38, 0.65, 0.84), vec3(0.70, 0.87, 0.96), crevasseWave * 0.7 + 0.15);
          float iceMask = clamp(vGlacier * 1.18, 0.0, 1.0) * (1.0 - cliffMask);
          baseCol = mix(baseCol, colIce, iceMask * 0.86);

          // Live Open-Meteo snow depth deposition
          float snowCm = sampleSnowCm(vElevM + (nLarge - 0.5) * 125.0);
          float depthCover = smoothstep(4.0, 44.0, snowCm);
          float maxHoldSlope = mix(32.5, 60.5, clamp(snowCm / 260.0, 0.0, 1.0));
          float slopeHold = 1.0 - smoothstep(maxHoldSlope - 7.0, maxHoldSlope + 4.5, slopeDeg + (rockStrata - 0.5) * 9.5);
          float southAspect = clamp(nReal.z * 0.5 + 0.5, 0.0, 1.0);
          float aspectMelt = smoothstep(7.0, 52.0, snowCm - southAspect * 17.0);
          float snowMask = clamp(depthCover * slopeHold * (0.45 + 0.55 * aspectMelt), 0.0, 1.0);

          vec3 snowShade = mix(vec3(0.79, 0.87, 0.96), vec3(0.97, 0.985, 1.0), clamp(0.5 + nReal.y * 0.5, 0.0, 1.0));
          vec3 effectiveSnow = mix(colIce * 0.82 + snowShade * 0.18, snowShade, smoothstep(14.0, 80.0, snowCm));
          vec3 finalAlbedo = mix(baseCol, effectiveSnow, snowMask);

          // Apply z14 topographic cavity AO & slight darkening when overcast
          float aoFactor = mix(0.62, 1.05, cavityAO);
          finalAlbedo *= aoFactor;
          finalAlbedo = mix(finalAlbedo, finalAlbedo * vec3(0.90, 0.92, 0.95), uOvercast * 0.45);

          if (uContours > 0.5) {
            float f100 = abs(fract(vElevM / 100.0 + 0.5) - 0.5) / max(0.0001, fwidth(vElevM / 100.0));
            float f500 = abs(fract(vElevM / 500.0 + 0.5) - 0.5) / max(0.0001, fwidth(vElevM / 500.0));
            float l100 = 1.0 - smoothstep(0.0, 1.15, f100);
            float l500 = 1.0 - smoothstep(0.0, 1.55, f500);
            finalAlbedo = mix(finalAlbedo, vec3(0.07, 0.25, 0.38), clamp(l100 * 0.14 + l500 * 0.32, 0.0, 0.45));
          }

          diffuseColor.rgb *= finalAlbedo;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          float baseRough = mix(0.88, 0.68, uOvercast * 0.5);
          float snowRough = mix(0.48, 0.28, iceMask * (1.0 - snowMask * 0.65));
          roughnessFactor = mix(baseRough, snowRough, max(snowMask, iceMask * 0.8));`
        )
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
          // Perturb normal with baked 1024x1024 z14 detail normal + analytic micro-strata/sastrugi
          float eps = 0.045;
          float h0 = mix(ridgedRock(wp * 1.45) * 0.55, sastrugi * 0.22, snowMask);
          float hx = mix(ridgedRock((wp + vec2(eps, 0.0)) * 1.45) * 0.55, vnoise(vec2((wp.x + eps) * 1.6 + wp.y * 0.7, wp.y * 3.1)) * 0.22, snowMask);
          float hz = mix(ridgedRock((wp + vec2(0.0, eps)) * 1.45) * 0.55, vnoise(vec2(wp.x * 1.6 + (wp.y + eps) * 0.7, (wp.y + eps) * 3.1)) * 0.22, snowMask);
          float gx = (hx - h0) / eps;
          float gz = (hz - h0) / eps;
          float bumpStrength = mix(0.18, 0.045, snowMask);
          vec3 worldNormalBumped = normalize(nReal - vec3(gx, 0.0, gz) * bumpStrength);
          normal = normalize(mat3(viewMatrix) * worldNormalBumped);`
        )
        .replace(
          '#include <fog_fragment>',
          `#include <fog_fragment>
          #ifdef USE_FOG
            vec2 normEdge = abs(vTerrainWorldPos.xz) / max(uHalfSize, vec2(1.0));
            float edgeDist = max(normEdge.x, normEdge.y);
            float edgeFade = smoothstep(0.84, 0.995, edgeDist);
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
