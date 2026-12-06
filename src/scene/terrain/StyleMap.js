import * as THREE from 'three';

/**
 * Stijlkaart van een massief (zie scripts/bake_style_maps.py):
 *   R = gletsjer / eeuwige sneeuw, G = bos, B = alpenweide.
 * Beschikbaar als GPU-texture (terreinshader) én als pixeldata (bomen plaatsen).
 */
export class StyleMap {
  constructor(texture, data, width, height) {
    this.texture = texture;
    this.data = data;
    this.width = width;
    this.height = height;
  }

  static async load(url) {
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const texture = new THREE.Texture(img);
      texture.colorSpace = THREE.NoColorSpace;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      return new StyleMap(texture, data, canvas.width, canvas.height);
    } catch (err) {
      console.warn(`Stijlkaart ${url} ontbreekt; terrein valt terug op hoogte-kleuren.`, err);
      const data = new Uint8Array([0, 0, 0, 255]);
      const texture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
      texture.needsUpdate = true;
      return new StyleMap(texture, new Uint8ClampedArray(data), 1, 1);
    }
  }

  /** Kanaalwaarden (0..1) op terrein-UV (v = 1 is het noorden). */
  sample(u, v) {
    const x = Math.max(0, Math.min(this.width - 1, Math.round(u * (this.width - 1))));
    const y = Math.max(0, Math.min(this.height - 1, Math.round((1 - v) * (this.height - 1))));
    const i = (y * this.width + x) * 4;
    return { snow: this.data[i] / 255, forest: this.data[i + 1] / 255, meadow: this.data[i + 2] / 255 };
  }
}
