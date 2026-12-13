import * as THREE from 'three';
import { GRADIENT } from '../toon.js';
import { VERTICAL_EXAGGERATION } from './TerrainModel.js';

/**
 * Cartoon-terreinmateriaal: MeshToonMaterial (cel-shading, schaduwen, mist) met een
 * procedureel "geschilderde" kleur per pixel op basis van hoogte, helling, de stijlkaart
 * (echte gletsjers/bossen) en live sneeuwhoogte. Sneeuw- en bosranden krijgen een inktlijntje.
 */

const PALETTE = {
  valley: '#a9d66e',
  grass: '#92c65c',
  meadow: '#bfd97a',
  forest: '#3f9454',
  forestDark: '#2c7746',
  forestLine: '#245c3a',
  scree: '#cdbca4',
  rock: '#aaa0b0',
  rockDark: '#8a7f95',
  snow: '#f8fbff',
  snowLine: '#8ea9d2',
  ice: '#b4e2f6',
  contour: '#34405f',
  glow: '#ff9b84',
};

const color = (hex) => ({ value: new THREE.Color(hex) });

export function createTerrainMaterial(styleTexture) {
  const uniforms = {
    uStyleMap: { value: styleTexture },
    uSnowElev: { value: [1000, 2400, 3200, 3800, 4800] },
    uSnowCm: { value: [0, 20, 60, 200, 300] },
    uOvercast: { value: 0 },
    uNight: { value: 0 },
    uAlpenglow: { value: 0 },
    uContours: { value: 0 },
    uZonesOn: { value: 0 },
    uFreezingElev: { value: 3450 },
    uActiveZone: { value: -1 },
    uVE: { value: VERTICAL_EXAGGERATION },
    uCValley: color(PALETTE.valley),
    uCGrass: color(PALETTE.grass),
    uCMeadow: color(PALETTE.meadow),
    uCForest: color(PALETTE.forest),
    uCForestDark: color(PALETTE.forestDark),
    uCForestLine: color(PALETTE.forestLine),
    uCScree: color(PALETTE.scree),
    uCRock: color(PALETTE.rock),
    uCRockDark: color(PALETTE.rockDark),
    uCSnow: color(PALETTE.snow),
    uCSnowLine: color(PALETTE.snowLine),
    uCIce: color(PALETTE.ice),
    uCContour: color(PALETTE.contour),
    uCGlow: color(PALETTE.glow),
  };

  const material = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute float aElev;
        attribute float aCavity;
        varying float vElev;
        varying float vCavity;
        varying vec2 vStyleUv;
        varying vec3 vWorldPosT;
        varying vec3 vWorldNormalT;`
      )
      .replace(
        '#include <fog_vertex>',
        /* glsl */ `#include <fog_vertex>
        vElev = aElev;
        vCavity = aCavity;
        vStyleUv = uv;
        vWorldPosT = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWorldNormalT = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D uStyleMap;
        uniform float uSnowElev[5];
        uniform float uSnowCm[5];
        uniform float uOvercast;
        uniform float uNight;
        uniform float uAlpenglow;
        uniform float uContours;
        uniform float uZonesOn;
        uniform float uFreezingElev;
        uniform float uActiveZone;
        uniform float uVE;
        uniform vec3 uCValley, uCGrass, uCMeadow, uCForest, uCForestDark, uCForestLine;
        uniform vec3 uCScree, uCRock, uCRockDark, uCSnow, uCSnowLine, uCIce, uCContour, uCGlow;
        varying float vElev;
        varying float vCavity;
        varying vec2 vStyleUv;
        varying vec3 vWorldPosT;
        varying vec3 vWorldNormalT;

        float tHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        float tNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x),
                     mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        float tFbm(vec2 p) {
          return tNoise(p) * 0.55 + tNoise(p * 2.03 + 7.1) * 0.3 + tNoise(p * 4.1 - 3.7) * 0.15;
        }
        float snowDepthCm(float e) {
          if (e <= uSnowElev[0]) return uSnowCm[0];
          for (int i = 0; i < 4; i++) {
            if (e <= uSnowElev[i + 1]) {
              float t = (e - uSnowElev[i]) / max(1.0, uSnowElev[i + 1] - uSnowElev[i]);
              return mix(uSnowCm[i], uSnowCm[i + 1], t);
            }
          }
          return uSnowCm[4];
        }
        float inkLine(float field, float level, float widthPx) {
          float d = abs(field - level) / max(fwidth(field) * widthPx, 1e-4);
          return 1.0 - smoothstep(0.0, 1.0, d);
        }`
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec4 sty = texture2D(uStyleMap, vStyleUv);
        vec2 wp = vWorldPosT.xz;
        vec3 nW = normalize(vWorldNormalT);
        float tanGeom = length(nW.xz) / max(nW.y, 0.02);
        float slopeDeg = degrees(atan(tanGeom / uVE));
        float n1 = tFbm(wp * 0.21);
        float n2 = tNoise(wp * 1.7);
        float n3 = tNoise(wp * 5.3);
        float e = vElev;

        // 1. gras: groene vallei naar lichtere alpenweiden
        vec3 col = mix(uCValley, uCGrass, smoothstep(800.0, 1500.0, e + (n1 - 0.5) * 260.0));
        col = mix(col, uCMeadow, smoothstep(1500.0, 2150.0, e + (n1 - 0.5) * 300.0) * 0.85);
        col *= mix(0.94, 1.05, n2);

        // 2. puin boven de boomgrens: vlakke alpenweiden blijven langer groen dan steile
        //    hellingen, en waar de satelliet weide zag blijft het altijd gras
        float screeStart = mix(2500.0, 2050.0, smoothstep(16.0, 30.0, slopeDeg));
        float alpine = smoothstep(screeStart - 260.0, screeStart + 260.0, e + (n1 - 0.5) * 280.0);
        float meadow = smoothstep(0.35, 0.65, sty.b + (n2 - 0.5) * 0.25);
        col = mix(col, uCScree * mix(0.95, 1.05, n3), alpine * (1.0 - meadow));

        // 3. rots: hoog of steil, met cartoon-gesteentelagen
        float steep = smoothstep(31.0, 39.0, slopeDeg + (n2 - 0.5) * 8.0);
        float high = smoothstep(2650.0, 3050.0, e + (n1 - 0.5) * 320.0);
        float rockAmt = max(steep, high * 0.92);
        float strata = smoothstep(0.35, 0.65, fract(e / 260.0 + n1 * 0.9));
        vec3 rockCol = mix(uCRock, uCRockDark, strata * 0.28 + n3 * 0.22 + (1.0 - n1) * 0.2);
        col = mix(col, rockCol, rockAmt);

        // 4. bos (echte bosvlekken uit de stijlkaart)
        float forestField = sty.g + (n2 - 0.5) * 0.16;
        float forestW = fwidth(forestField) + 0.004;
        float forest = smoothstep(0.52 - forestW, 0.52 + forestW, forestField) * (1.0 - steep * 0.85);
        col = mix(col, mix(uCForest, uCForestDark, n1), forest);
        col = mix(col, uCForestLine, inkLine(forestField, 0.52, 1.1) * 0.4 * (1.0 - steep));

        // 5. sneeuw & ijs: gletsjers uit de stijlkaart + live sneeuwhoogte per hoogte/helling
        float cm = snowDepthCm(e + (n1 - 0.5) * 180.0);
        float holdSlope = mix(30.0, 50.0, clamp(cm / 260.0, 0.0, 1.0));
        float seasonal = smoothstep(4.0, 45.0, cm) * (1.0 - smoothstep(holdSlope - 5.0, holdSlope + 5.0, slopeDeg));
        float snowField = max(sty.r, seasonal) + (n2 - 0.5) * 0.16 + (n3 - 0.5) * 0.05;
        float snowW = fwidth(snowField) * 0.9 + 0.002;
        float snowAmt = smoothstep(0.5 - snowW, 0.5 + snowW, snowField);
        float iceZone = sty.r * smoothstep(1300.0, 1600.0, e) * (1.0 - smoothstep(2300.0, 3100.0, e));
        float crevasse = smoothstep(0.62, 0.78, tNoise(vec2(wp.x * 2.6 + wp.y * 1.2, wp.y * 0.8 - wp.x * 0.35)));
        vec3 snowCol = mix(uCSnow, uCIce, iceZone * (0.3 + 0.55 * crevasse));
        col = mix(col, snowCol, snowAmt);
        col = mix(col, uCSnowLine, inkLine(snowField, 0.5, 1.25) * 0.6);

        // 6. reliëf: ruggen iets lichter, geulen iets donkerder
        col *= mix(0.84, 1.07, clamp(vCavity * 0.5 + 0.5, 0.0, 1.0));

        // 7. bewolkt: koeler en minder verzadigd
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col, vec3(lum) * vec3(0.96, 0.98, 1.03), uOvercast * 0.35);

        // 8. hoogtelijnen (100 m fijn, 500 m dik)
        if (uContours > 0.5) {
          float c100 = inkLine(fract(e / 100.0 + 0.5), 0.5, 0.9);
          float c500 = inkLine(fract(e / 500.0 + 0.5), 0.5, 1.6);
          col = mix(col, uCContour, clamp(c100 * 0.22 + c500 * 0.45, 0.0, 0.55));
        }

        // 9. hoogte-weerzones + gloeiende 0°C vriesgrens-lijn op de kaart
        vec3 zoneEmissive = vec3(0.0);
        if (uZonesOn > 0.5) {
          float zIdx = e < 1800.0 ? 0.0 : (e < 2800.0 ? 1.0 : (e < 3900.0 ? 2.0 : 3.0));
          vec3 zCol = zIdx < 0.5 ? vec3(0.03, 0.42, 0.18)
            : (zIdx < 1.5 ? vec3(0.02, 0.36, 0.72)
            : (zIdx < 2.5 ? vec3(0.88, 0.38, 0.02) : vec3(0.95, 0.15, 0.08)));
          float isSel = (uActiveZone < -0.5 || abs(zIdx - uActiveZone) < 0.5) ? 1.0 : 0.0;
          float tintAmt = uActiveZone < -0.5 ? 0.32 : (isSel > 0.5 ? 0.52 : 0.14);
          col = mix(col, zCol, tintAmt);
          zoneEmissive += zCol * (uActiveZone < -0.5 ? 0.14 : (isSel > 0.5 ? 0.24 : 0.04));

          float b1 = inkLine(e, 1800.0, 2.4);
          float b2 = inkLine(e, 2800.0, 2.4);
          float b3 = inkLine(e, 3900.0, 2.4);
          float bLine = clamp(b1 + b2 + b3, 0.0, 1.0);
          col = mix(col, vec3(1.0), bLine * 0.85);
          zoneEmissive += vec3(0.45) * bLine;

          float freezeCore = inkLine(e, uFreezingElev, 3.6);
          float freezeHalo = 1.0 - smoothstep(18.0, 68.0, abs(e - uFreezingElev));
          col = mix(col, vec3(0.04, 0.85, 1.0), clamp(freezeCore + freezeHalo * 0.35, 0.0, 1.0));
          zoneEmissive += vec3(0.08, 0.82, 1.0) * (freezeCore * 1.15 + freezeHalo * 0.25);
        }

        diffuseColor.rgb *= col;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        // maanlicht laat sneeuw zacht oplichten; alpengloed kleurt de hoge toppen roze
        totalEmissiveRadiance += vec3(0.045, 0.06, 0.11) * snowAmt * uNight;
        totalEmissiveRadiance += uCGlow * uAlpenglow * snowAmt * smoothstep(2700.0, 4300.0, e) * 0.16;
        totalEmissiveRadiance += zoneEmissive;`
      );
  };

  return {
    material,
    uniforms,
    setSnowProfile({ elevs, cm }) {
      uniforms.uSnowElev.value = elevs;
      uniforms.uSnowCm.value = cm;
    },
    setAtmosphere({ overcast = 0, night = 0, alpenglow = 0 }) {
      uniforms.uOvercast.value = overcast;
      uniforms.uNight.value = night;
      uniforms.uAlpenglow.value = alpenglow;
    },
    setContours(on) {
      uniforms.uContours.value = on ? 1 : 0;
    },
    setWeatherZones({ show = false, freezingLevel = 3450, activeZone = -1 } = {}) {
      uniforms.uZonesOn.value = show ? 1 : 0;
      uniforms.uFreezingElev.value = freezingLevel;
      uniforms.uActiveZone.value = activeZone;
    },
  };
}
