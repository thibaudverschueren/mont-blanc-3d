import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Gedeelde cartoon-bouwstenen: lichtverloop voor cel-shading, gecachte toon-materialen,
 * omlijningen (inverted hull) en een paar geometrie-helpers.
 */

/**
 * Lichtverloop voor MeshToonMaterial, geïndexeerd op dot(N, L) * 0.5 + 0.5.
 * De schaduwkant blijft vlak (alleen omgevingslicht), de lichte kant heeft 3 zachte banden.
 */
function createGradientMap(values) {
  const data = new Uint8Array(values.map((v) => Math.round(v * 255)));
  const tex = new THREE.DataTexture(data, values.length, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export const GRADIENT = createGradientMap([0, 0, 0, 0.18, 0.56, 0.78, 0.92, 1]);

const materialCache = new Map();

/** Gecachet toon-materiaal per kleur/optie-combinatie (alleen voor statische materialen). */
export function toon(color, opts = {}) {
  const key = `${color}|${JSON.stringify(opts)}`;
  if (!materialCache.has(key)) {
    materialCache.set(key, new THREE.MeshToonMaterial({ color, gradientMap: GRADIENT, ...opts }));
  }
  return materialCache.get(key);
}

/** Nieuw (niet-gedeeld) toon-materiaal, bv. voor vensters waarvan de gloed per sfeer wijzigt. */
export function toonUnique(color, opts = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: GRADIENT, ...opts });
}

export const INK = new THREE.Color(0x2b3150);

const outlineMaterials = new Map();
function outlineMaterial(width) {
  if (!outlineMaterials.has(width)) {
    outlineMaterials.set(
      width,
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: INK }, uWidth: { value: width } },
        side: THREE.BackSide,
        vertexShader: /* glsl */ `
          uniform float uWidth;
          void main() {
            vec3 p = position + normalize(normal) * uWidth;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          void main() { gl_FragColor = vec4(uColor, 1.0); }
        `,
      })
    );
  }
  return outlineMaterials.get(width);
}

const outlineGeometries = new WeakMap();
function outlineGeometry(geometry) {
  let g = outlineGeometries.get(geometry);
  if (!g) {
    const positionsOnly = new THREE.BufferGeometry();
    positionsOnly.setAttribute('position', geometry.getAttribute('position'));
    if (geometry.index) positionsOnly.setIndex(geometry.index);
    // Samenvoegen zodat harde hoeken één gemiddelde normaal krijgen: geen gaten in de lijn.
    g = mergeVertices(positionsOnly, 1e-4);
    g.computeVertexNormals();
    outlineGeometries.set(geometry, g);
  }
  return g;
}

/** Voegt een donkere cartoon-contour toe aan alle (niet-instanced) meshes onder `root`. */
export function addOutlines(root, width = 0.03) {
  const meshes = [];
  root.traverse((o) => {
    if (o.isMesh && !o.isInstancedMesh && !o.userData.noOutline && !o.userData.isOutline && o.material?.visible !== false) {
      meshes.push(o);
    }
  });
  for (const mesh of meshes) {
    const outline = new THREE.Mesh(outlineGeometry(mesh.geometry), outlineMaterial(width));
    outline.userData.isOutline = true;
    outline.raycast = () => {};
    mesh.add(outline);
  }
}

/** Mesh-fabriek: plaatst een geometrie met materiaal op een positie (+ optionele rotatie). */
export function part(geometry, material, x = 0, y = 0, z = 0, rot = null) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Zadeldak als prisma: nok langs de z-as, breedte langs x. */
export function gableGeometry(width, height, depth) {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/** Deterministische pseudo-random generator, zodat bomen/huisjes bij elke load gelijk staan. */
export function seededRandom(seed) {
  let a = typeof seed === 'string' ? [...seed].reduce((h, c) => (Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0), 7) : seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const instancedOutlineMaterials = new Map();
function instancedOutlineMaterial(width) {
  if (!instancedOutlineMaterials.has(width)) {
    instancedOutlineMaterials.set(
      width,
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: INK }, uWidth: { value: width } },
        side: THREE.BackSide,
        vertexShader: /* glsl */ `
          uniform float uWidth;
          void main() {
            vec3 p = position + normalize(normal) * uWidth;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          void main() { gl_FragColor = vec4(uColor, 1.0); }
        `,
      })
    );
  }
  return instancedOutlineMaterials.get(width);
}

/** Omlijning voor een InstancedMesh (deelt de instance-matrices). */
export function addInstancedOutline(mesh, width = 0.03) {
  const outline = new THREE.InstancedMesh(outlineGeometry(mesh.geometry), instancedOutlineMaterial(width), mesh.count);
  outline.instanceMatrix = mesh.instanceMatrix;
  outline.count = mesh.count;
  outline.userData.isOutline = true;
  outline.raycast = () => {};
  outline.frustumCulled = mesh.frustumCulled;
  mesh.add(outline);
  return outline;
}

/** Lichte toestellen (gsm, oudere laptops) krijgen minder bomen, schaduw en deeltjes. */
export const LOW_POWER =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4);
