import * as THREE from 'three';
import { blurGrid } from './TerrainModel.js';
import { createTerrainMaterial } from './terrainMaterial.js';
import { createSatelliteMaterial } from './satelliteMaterial.js';
import { GRADIENT, toonUnique, addOutlines } from '../toon.js';

/**
 * Het terrein als diorama: het reliëf (echte hoogtedata) bovenop een gelaagde
 * "taartpunt"-sokkel, zodat het massief als een speelgoedmaquette in de lucht zweeft.
 * Twee kaartstijlen: cartoon (geschilderd) en satelliet (echt luchtbeeld).
 */

export const BASE_Y = -3.2;

// Sokkelkleuren per stijl: cartoon pastel, satelliet aardse rots.
const SKIRT_PALETTES = {
  cartoon: { uSoil: '#7a5a4a', uRockA: '#a08ea6', uRockB: '#8a7893', uRockC: '#b7a3a6', slab: '#39436a' },
  satellite: { uSoil: '#5e4f43', uRockA: '#7d7872', uRockB: '#69655f', uRockC: '#8d867c', slab: '#2b3038' },
};

export class Terrain {
  constructor(model, styleMap, villages = []) {
    this.model = model;
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    this.style = 'cartoon';
    this.satellite = null;
    this.state = { snow: null, atmosphere: null, contours: false, weatherZones: null };
    // dorpen als lichtbronnen voor de nachtweergave van de satellietstijl
    this.villageLights = villages.map((v) => {
      const p = model.latLonToWorld(v.lat, v.lon, 0);
      return { x: p.x, z: p.z, r: v.radius * model.metersToWorld * 1.15 };
    });

    this.surface = createTerrainMaterial(styleMap.texture);
    this.mesh = this.#buildSurface();
    this.group.add(this.mesh);

    this.skirt = this.#buildSkirt();
    this.group.add(this.skirt);

    this.base = this.#buildBase();
    this.group.add(this.base);
  }

  #buildSurface() {
    const { cols, rows, worldW, worldD, elev, heightScale } = this.model;
    const geom = new THREE.PlaneGeometry(worldW, worldD, cols - 1, rows - 1);
    geom.rotateX(-Math.PI / 2);

    const n = cols * rows;
    const pos = geom.attributes.position;
    const aElev = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.setY(i, this.model.elevToY(elev[i]));
      aElev[i] = elev[i];
    }

    // Normalen uit een zachter reliëf: grote, rustige lichtvlakken in plaats van ruis.
    const smooth = blurGrid(elev, cols, rows, 2);
    const normals = new Float32Array(n * 3);
    const dx = worldW / (cols - 1);
    const dz = worldD / (rows - 1);
    for (let r = 0; r < rows; r++) {
      const rU = Math.max(0, r - 1);
      const rD = Math.min(rows - 1, r + 1);
      for (let c = 0; c < cols; c++) {
        const cL = Math.max(0, c - 1);
        const cR = Math.min(cols - 1, c + 1);
        const gx = ((smooth[r * cols + cR] - smooth[r * cols + cL]) * heightScale) / ((cR - cL) * dx);
        const gz = ((smooth[rD * cols + c] - smooth[rU * cols + c]) * heightScale) / ((rD - rU) * dz);
        const len = Math.hypot(gx, 1, gz);
        const i = (r * cols + c) * 3;
        normals[i] = -gx / len;
        normals[i + 1] = 1 / len;
        normals[i + 2] = -gz / len;
      }
    }
    geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));

    // Holte/rug-factor: hoogte t.o.v. de wijde omgeving (geulen donker, graten licht).
    const broad = blurGrid(elev, cols, rows, 10);
    const aCavity = new Float32Array(n);
    for (let i = 0; i < n; i++) aCavity[i] = Math.max(-1, Math.min(1, (elev[i] - broad[i]) / 70));

    geom.setAttribute('aElev', new THREE.BufferAttribute(aElev, 1));
    geom.setAttribute('aCavity', new THREE.BufferAttribute(aCavity, 1));
    geom.computeBoundingSphere();

    const mesh = new THREE.Mesh(geom, this.surface.material);
    mesh.name = 'terrain-surface';
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    return mesh;
  }

  /** Zijwanden langs de vier randen, van het reliëf tot de sokkel. */
  #buildSkirt() {
    const { cols, rows, worldW, worldD, elev } = this.model;
    const hw = worldW / 2;
    const hd = worldD / 2;

    // Randpunten met de klok mee (gezien van boven): noord, oost, zuid, west.
    const ring = [];
    for (let c = 0; c < cols; c++) ring.push({ r: 0, c, nx: 0, nz: -1 });
    for (let r = 0; r < rows; r++) ring.push({ r, c: cols - 1, nx: 1, nz: 0 });
    for (let c = cols - 1; c >= 0; c--) ring.push({ r: rows - 1, c, nx: 0, nz: 1 });
    for (let r = rows - 1; r >= 0; r--) ring.push({ r, c: 0, nx: -1, nz: 0 });

    const positions = [];
    const normals = [];
    const depth = [];
    const topElev = [];
    const edgeUv = [];
    const indices = [];
    let v = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i];
      const b = ring[i + 1];
      if (a.nx !== b.nx || a.nz !== b.nz) continue; // hoekpunt: volgende wand begint
      for (const p of [a, b]) {
        const x = (p.c / (cols - 1)) * worldW - hw;
        const z = (p.r / (rows - 1)) * worldD - hd;
        const e = elev[p.r * cols + p.c];
        const y = this.model.elevToY(e);
        positions.push(x, y, z, x, BASE_Y, z);
        normals.push(p.nx, 0, p.nz, p.nx, 0, p.nz);
        depth.push(0, y - BASE_Y);
        topElev.push(e, e);
        const u = p.c / (cols - 1);
        const vv = 1 - p.r / (rows - 1);
        edgeUv.push(u, vv, u, vv);
      }
      // twee driehoeken, naar buiten gericht
      indices.push(v, v + 2, v + 1, v + 2, v + 3, v + 1);
      v += 4;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geom.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
    geom.setAttribute('aTopElev', new THREE.Float32BufferAttribute(topElev, 1));
    geom.setAttribute('aEdgeUv', new THREE.Float32BufferAttribute(edgeUv, 2));
    geom.setIndex(indices);

    const c = (hex) => ({ value: new THREE.Color(hex) });
    const uniforms = {
      uLipGrass: c('#6fae4f'),
      uLipSnow: c('#f4f8ff'),
      uSoil: c('#7a5a4a'),
      uRockA: c('#a08ea6'),
      uRockB: c('#8a7893'),
      uRockC: c('#b7a3a6'),
      uSatMap: { value: null },
      uSatOn: { value: 0 },
    };
    this.skirtUniforms = uniforms;
    const material = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRADIENT });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aDepth;
          attribute float aTopElev;
          attribute vec2 aEdgeUv;
          varying float vDepth;
          varying float vTopElev;
          varying vec2 vEdgeUv;
          varying vec3 vSkirtPos;`
        )
        .replace(
          '#include <fog_vertex>',
          `#include <fog_vertex>
          vDepth = aDepth;
          vTopElev = aTopElev;
          vEdgeUv = aEdgeUv;
          vSkirtPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec3 uLipGrass, uLipSnow, uSoil, uRockA, uRockB, uRockC;
          uniform sampler2D uSatMap;
          uniform float uSatOn;
          varying float vDepth;
          varying float vTopElev;
          varying vec2 vEdgeUv;
          varying vec3 vSkirtPos;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float along = vSkirtPos.x + vSkirtPos.z;
          float wobble = sin(along * 0.9) * 0.12 + sin(along * 2.3 + 1.7) * 0.06;
          float d = vDepth + wobble;
          vec3 lip = mix(uLipGrass, uLipSnow, smoothstep(2700.0, 3000.0, vTopElev));
          // satellietstijl: de bovenrand loopt door in de kleur van het luchtbeeld
          if (uSatOn > 0.5) lip = texture2D(uSatMap, vEdgeUv).rgb * 1.08;
          float yb = (vSkirtPos.y + wobble * 2.0) / 2.4;
          float pick = fract(sin(floor(yb) * 12.9898) * 43758.5453);
          vec3 rock = pick < 0.33 ? uRockA : (pick < 0.66 ? uRockB : uRockC);
          vec3 col = d < 0.28 ? lip : (d < 0.8 ? uSoil : rock);
          float f = fract(yb);
          float seam = (1.0 - smoothstep(0.0, 0.045, min(f, 1.0 - f))) * step(0.8, d);
          col *= 1.0 - seam * 0.22;
          diffuseColor.rgb *= col;`
        );
    };

    const mesh = new THREE.Mesh(geom, material);
    mesh.name = 'terrain-skirt';
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Donkere sokkel onder de maquette, met cartoon-omlijning. */
  #buildBase() {
    const { worldW, worldD } = this.model;
    const g = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.BoxGeometry(worldW + 1.2, 1.4, worldD + 1.2), toonUnique(SKIRT_PALETTES.cartoon.slab));
    slab.position.y = BASE_Y - 0.7;
    slab.receiveShadow = true;
    g.add(slab);
    addOutlines(g, 0.12);
    this.slab = slab;
    return g;
  }

  /**
   * Kaartstijl wisselen. Voor 'satellite' zijn `textures` ({ sat, detail }) nodig;
   * zonder textures blijft de cartoonstijl actief.
   */
  setStyle(style, textures = null) {
    const sat = style === 'satellite' && textures;
    if (sat && !this.satellite) {
      this.satellite = createSatelliteMaterial({ satTexture: textures.sat, detailTexture: textures.detail, villages: this.villageLights });
      this.#syncMaterial(this.satellite);
    }
    this.style = sat ? 'satellite' : 'cartoon';
    this.mesh.material = sat ? this.satellite.material : this.surface.material;

    const pal = SKIRT_PALETTES[this.style];
    const u = this.skirtUniforms;
    for (const key of ['uSoil', 'uRockA', 'uRockB', 'uRockC']) u[key].value.set(pal[key]);
    u.uSatMap.value = sat ? textures.sat : null;
    u.uSatOn.value = sat ? 1 : 0;
    this.slab.material.color.set(pal.slab);
    // inktrand rond de sokkel alleen in de cartoonstijl
    this.slab.traverse((o) => {
      if (o.userData.isOutline) o.visible = !sat;
    });
  }

  /** Laatst gekende sneeuw/atmosfeer/hoogtelijnen ook op een nieuw materiaal zetten. */
  #syncMaterial(m) {
    const st = this.state;
    if (st.snow) m.setSnowProfile(st.snow);
    if (st.atmosphere) m.setAtmosphere(st.atmosphere);
    m.setContours(st.contours);
    if (st.weatherZones) m.setWeatherZones(st.weatherZones);
  }

  setSnowProfile(profile) {
    this.state.snow = profile;
    this.surface.setSnowProfile(profile);
    this.satellite?.setSnowProfile(profile);
  }

  setAtmosphere(opts) {
    this.state.atmosphere = opts;
    this.surface.setAtmosphere(opts);
    this.satellite?.setAtmosphere(opts);
  }

  setContours(on) {
    this.state.contours = on;
    this.surface.setContours(on);
    this.satellite?.setContours(on);
  }

  setWeatherZones(opts) {
    this.state.weatherZones = opts;
    this.surface.setWeatherZones(opts);
    this.satellite?.setWeatherZones(opts);
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
      }
    });
    this.surface.material.dispose();
    this.satellite?.material.dispose();
    this.skirt.material.dispose();
    this.slab.material.dispose();
  }
}
