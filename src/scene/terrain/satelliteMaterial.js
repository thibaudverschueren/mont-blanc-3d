import * as THREE from 'three';
import { VERTICAL_EXAGGERATION } from './TerrainModel.js';

/**
 * Satelliet-terreinmateriaal: echt Esri-satellietbeeld met fijn reliëf uit de z14-normaalkaart.
 *
 * De foto bevat al zonlicht en schaduw. Daarom belichten we zacht (meer hemellicht, minder
 * directe zon), tillen we diepe schaduwen in de foto wat op en geven we kleur en contrast een
 * duwtje. Live sneeuw, bewolking, alpengloed, maanlicht, dorpslichtjes en hoogtelijnen werken
 * zoals in de cartoonstijl.
 */

const MAX_VILLAGES = 8;

export function createSatelliteMaterial({ satTexture, detailTexture, villages = [] }) {
  const villageData = Array.from({ length: MAX_VILLAGES }, (_, i) => {
    const v = villages[i];
    return v ? new THREE.Vector3(v.x, v.z, v.r) : new THREE.Vector3(0, 0, 0);
  });

  const uniforms = {
    uSatMap: { value: satTexture },
    uDetailMap: { value: detailTexture },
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
    // directe zon zwakker, hemellicht sterker: de foto heeft zijn eigen schaduwen al
    uSunScale: { value: 0.6 },
    uSkyScale: { value: 1.45 },
    uVillages: { value: villageData },
    uVillageCount: { value: Math.min(MAX_VILLAGES, villages.length) },
  };

  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute float aElev;
        varying float vElev;
        varying vec2 vSatUv;
        varying vec3 vWorldPosS;`
      )
      .replace(
        '#include <fog_vertex>',
        /* glsl */ `#include <fog_vertex>
        vElev = aElev;
        vSatUv = uv;
        vWorldPosS = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D uSatMap;
        uniform sampler2D uDetailMap;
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
        uniform float uSunScale;
        uniform float uSkyScale;
        uniform vec3 uVillages[${MAX_VILLAGES}];
        uniform int uVillageCount;
        varying float vElev;
        varying vec2 vSatUv;
        varying vec3 vWorldPosS;

        float sHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        float sNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), u.x),
                     mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        float sFbm(vec2 p) {
          return sNoise(p) * 0.55 + sNoise(p * 2.03 + 7.1) * 0.3 + sNoise(p * 4.1 - 3.7) * 0.15;
        }
        float snowDepthCmS(float e) {
          if (e <= uSnowElev[0]) return uSnowCm[0];
          for (int i = 0; i < 4; i++) {
            if (e <= uSnowElev[i + 1]) {
              float t = (e - uSnowElev[i]) / max(1.0, uSnowElev[i + 1] - uSnowElev[i]);
              return mix(uSnowCm[i], uSnowCm[i + 1], t);
            }
          }
          return uSnowCm[4];
        }
        float inkLineS(float field, float level, float widthPx) {
          float d = abs(field - level) / max(fwidth(field) * widthPx, 1e-4);
          return 1.0 - smoothstep(0.0, 1.0, d);
        }`
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec2 wp = vWorldPosS.xz;
        float e = vElev;

        // ── fijn reliëf uit de z14-normaalkaart (R = nx, G = nz, B = holte) ──
        vec3 dSample = texture2D(uDetailMap, vSatUv).rgb;
        float dnx = dSample.r * 2.0 - 1.0;
        float dnz = dSample.g * 2.0 - 1.0;
        float dny = sqrt(max(0.001, 1.0 - clamp(dnx * dnx + dnz * dnz, 0.0, 0.999)));
        vec3 nReal = normalize(vec3(dnx, dny, dnz));                 // echte helling (sneeuw)
        vec3 satN = normalize(vec3(dnx * uVE, dny, dnz * uVE));      // overdreven reliëf (licht)
        float slopeReal = degrees(acos(clamp(nReal.y, 0.0, 1.0)));
        float cavity = dSample.b;

        // ── satellietfoto, licht bijgekleurd (in ~sRGB) ──
        vec3 photoLin = texture2D(uSatMap, vSatUv).rgb;
        vec3 p = pow(max(photoLin, vec3(0.0)), vec3(1.0 / 2.2));
        float pl = dot(p, vec3(0.299, 0.587, 0.114));
        // diepe schaduwen in de foto optillen: onze eigen zon tekent het reliëf
        p = mix(p, sqrt(p), 0.34 * (1.0 - smoothstep(0.1, 0.5, pl)));
        // wat meer kleur, warmere witbalans en een zachte S-curve
        float pl2 = dot(p, vec3(0.299, 0.587, 0.114));
        p = clamp(mix(vec3(pl2), p, 1.2) * vec3(1.02, 1.0, 0.965), 0.0, 1.0);
        p = mix(p, p * p * (3.0 - 2.0 * p), 0.2);
        vec3 col = pow(p, vec3(2.2));
        float chroma = max(p.r, max(p.g, p.b)) - min(p.r, min(p.g, p.b));

        // subtiele holte-schaduw uit het hoogtemodel
        col *= mix(0.86, 1.04, smoothstep(0.35, 1.0, cavity));

        // ── live sneeuw bovenop de foto (hoogte, helling, zonzijde) ──
        float n1 = sFbm(wp * 0.21);
        float n2 = sNoise(wp * 1.7);
        float cm = snowDepthCmS(e + (n1 - 0.5) * 160.0);
        float holdSlope = mix(32.0, 56.0, clamp(cm / 260.0, 0.0, 1.0));
        float hold = 1.0 - smoothstep(holdSlope - 7.0, holdSlope + 4.0, slopeReal + (n2 - 0.5) * 9.0);
        float southFacing = clamp(nReal.z * 0.5 + 0.5, 0.0, 1.0);
        float cover = smoothstep(16.0, 70.0, cm - southFacing * 14.0); // dunne laag: de foto blijft zichtbaar
        float snowMask = cover * hold;
        // donkere steile rotswanden blijven zichtbaar
        snowMask *= 1.0 - smoothstep(37.0, 52.0, slopeReal) * (1.0 - smoothstep(0.35, 0.65, pl)) * 0.7;
        vec3 snowCol = vec3(0.8, 0.84, 0.9) * mix(0.84, 1.05, smoothstep(0.15, 0.85, pl)) * mix(0.93, 1.0, nReal.y);
        col = mix(col, snowCol, snowMask * 0.9);

        // sneeuw in de foto zelf (helder en kleurloos) of door het weer
        float snowLike = smoothstep(0.52, 0.8, pl) * (1.0 - smoothstep(0.08, 0.24, chroma));
        float snowSurf = max(snowMask, snowLike);

        // ── bewolkt: koeler en minder verzadigd ──
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(col, vec3(lum) * vec3(0.95, 0.97, 1.03), uOvercast * 0.4);

        // ── hoogtelijnen (100 m fijn, 500 m dik): licht op donker, donker op sneeuw ──
        if (uContours > 0.5) {
          float c100 = inkLineS(fract(e / 100.0 + 0.5), 0.5, 0.9);
          float c500 = inkLineS(fract(e / 500.0 + 0.5), 0.5, 1.6);
          vec3 lineCol = mix(vec3(1.0, 0.97, 0.88), vec3(0.06, 0.16, 0.27), smoothstep(0.45, 0.7, pl));
          col = mix(col, lineCol, clamp(c100 * 0.3 + c500 * 0.55, 0.0, 0.65));
        }

        // ── hoogte-weerzones + gloeiende 0°C vriesgrens-lijn op de satellietkaart ──
        vec3 zoneEmissiveS = vec3(0.0);
        if (uZonesOn > 0.5) {
          float zIdx = e < 1800.0 ? 0.0 : (e < 2800.0 ? 1.0 : (e < 3900.0 ? 2.0 : 3.0));
          vec3 zCol = zIdx < 0.5 ? vec3(0.03, 0.42, 0.18)
            : (zIdx < 1.5 ? vec3(0.02, 0.36, 0.72)
            : (zIdx < 2.5 ? vec3(0.88, 0.38, 0.02) : vec3(0.95, 0.15, 0.08)));
          float isSel = (uActiveZone < -0.5 || abs(zIdx - uActiveZone) < 0.5) ? 1.0 : 0.0;
          float tintAmt = uActiveZone < -0.5 ? 0.30 : (isSel > 0.5 ? 0.48 : 0.12);
          col = mix(col, zCol, tintAmt);
          zoneEmissiveS += zCol * (uActiveZone < -0.5 ? 0.12 : (isSel > 0.5 ? 0.22 : 0.03));

          float b1 = inkLineS(e, 1800.0, 2.4);
          float b2 = inkLineS(e, 2800.0, 2.4);
          float b3 = inkLineS(e, 3900.0, 2.4);
          float bLine = clamp(b1 + b2 + b3, 0.0, 1.0);
          col = mix(col, vec3(1.0), bLine * 0.85);
          zoneEmissiveS += vec3(0.45) * bLine;

          float freezeCore = inkLineS(e, uFreezingElev, 3.6);
          float freezeHalo = 1.0 - smoothstep(18.0, 68.0, abs(e - uFreezingElev));
          col = mix(col, vec3(0.04, 0.85, 1.0), clamp(freezeCore + freezeHalo * 0.35, 0.0, 1.0));
          zoneEmissiveS += vec3(0.08, 0.82, 1.0) * (freezeCore * 1.15 + freezeHalo * 0.25);
        }

        diffuseColor.rgb *= col;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.95, 0.72, snowSurf);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        normal = normalize(mat3(viewMatrix) * satN);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        // maanlicht op sneeuw en alpengloed op de hoge toppen
        totalEmissiveRadiance += vec3(0.035, 0.05, 0.09) * snowSurf * uNight;
        totalEmissiveRadiance += vec3(1.0, 0.58, 0.5) * uAlpenglow * snowSurf * smoothstep(2600.0, 4300.0, e) * 0.14;
        totalEmissiveRadiance += zoneEmissiveS;
        // 's nachts: warme lichtjes in de dorpen (daken en straten in de foto)
        if (uNight > 0.02) {
          float town = 0.0;
          for (int i = 0; i < ${MAX_VILLAGES}; i++) {
            if (i >= uVillageCount) break;
            vec3 v = uVillages[i];
            town = max(town, 1.0 - smoothstep(0.55, 1.0, length(wp - v.xy) / max(v.z, 0.01)));
          }
          vec2 cell = wp * 7.0;
          float lit = step(0.78, sHash(floor(cell)));
          float dotShape = 1.0 - smoothstep(0.12, 0.42, length(fract(cell) - 0.5));
          float level = 1.0 - smoothstep(14.0, 24.0, slopeReal); // 'flat' is een GLSL-sleutelwoord
          totalEmissiveRadiance += vec3(1.0, 0.7, 0.34) * town * lit * dotShape * level * uNight * 1.8;
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
        reflectedLight.directDiffuse *= uSunScale;
        reflectedLight.directSpecular *= uSunScale;
        reflectedLight.indirectDiffuse *= uSkyScale;`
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
