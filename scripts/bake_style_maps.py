#!/usr/bin/env python3
"""
Bake compact "style maps" for the cartoon terrain renderer.

The cartoon look is painted procedurally in the terrain shader from elevation and
slope. To keep the massif recognisable we also need to know where the real
glaciers, forests and villages are. This script derives that from the satellite
mosaics produced by fetch_dem.py and writes one small RGB PNG per scene:

  R  permanent snow & glacier ice  (Bossons, Taconnaz, Mer de Glace, ...)
  G  forest                         (darker green + where cartoon pine trees grow)
  B  alpine meadow vs. scree        (green pasture where the satellite sees grass)

All masks are softened so the shader can turn them into smooth, blobby
cartoon shapes with a single smoothstep.

Usage:
    python3 scripts/bake_style_maps.py            # bakes all scenes
    python3 scripts/bake_style_maps.py --preview  # also writes a debug preview
"""

import base64
import json
import os
import struct
import sys

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT_DIR = os.path.join(ROOT, "public", "data")
SOURCE_DIR = OUT_DIR  # sat-{scene}.jpg van fetch_dem.py (ook gebruikt door de satellietweergave)
DEM_PACK = os.path.join(OUT_DIR, "dem-pack.json")

STYLE_SIZE = {"montblanc": 1024, "granparadiso": 512, "aiguilledutour": 512}


def load_dem(entry, size):
    raw = base64.b64decode(entry["data"])
    count = entry["cols"] * entry["rows"]
    vals = struct.unpack(f"<{count}H", raw)
    grid = np.array(vals, dtype=np.float32).reshape(entry["rows"], entry["cols"]) * 0.1
    img = Image.fromarray(grid, mode="F").resize((size, size), Image.Resampling.BILINEAR)
    return np.asarray(img, dtype=np.float32)


def slope_degrees(elev, width_m, depth_m):
    h, w = elev.shape
    dx = width_m / (w - 1)
    dz = depth_m / (h - 1)
    gy, gx = np.gradient(elev, dz, dx)
    return np.degrees(np.arctan(np.hypot(gx, gy)))


def blur(mask, radius):
    img = Image.fromarray(np.clip(mask * 255.0, 0, 255).astype(np.uint8), mode="L")
    img = img.filter(ImageFilter.GaussianBlur(radius))
    return np.asarray(img, dtype=np.float32) / 255.0


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def classify(sat_rgb, elev, slope, px_m):
    r, g, b = (sat_rgb[..., i] for i in range(3))
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = (mx - mn) / np.maximum(mx, 1e-3)
    blueness = b - 0.5 * (r + g)
    greenness = g - 0.5 * (r + b)

    k = 19.0 / px_m  # blur radii below are tuned for ~19 m pixels

    # --- snow & ice -------------------------------------------------------
    # The imagery has a green cast and some smeared patches near the summit, so
    # brightness/blueness drive the low glacier tongues and elevation drives the
    # high glaciated domes.
    sunlit_snow = smoothstep(0.50, 0.62, luma) * (1.0 - smoothstep(0.18, 0.30, sat))
    shaded_snow = smoothstep(0.05, 0.11, blueness) * smoothstep(0.16, 0.28, luma)
    snow = np.maximum(sunlit_snow, shaded_snow)
    snow *= smoothstep(1300.0, 1500.0, elev)                 # glacier tongues end ~1400 m
    high_cap = smoothstep(3050.0, 3450.0, elev) * (1.0 - smoothstep(42.0, 54.0, slope))
    snow = np.maximum(snow, high_cap)
    snow *= 1.0 - smoothstep(50.0, 62.0, slope)              # vertical granite stays rock
    # cartoon cleanup: drop speckles, round the outlines
    snow = blur(snow, 2.4 * k)
    snow = smoothstep(0.40, 0.60, snow)
    snow = blur(snow, 1.3 * k)

    # --- forest ------------------------------------------------------------
    vegetated = smoothstep(0.03, 0.07, greenness) * (1.0 - smoothstep(0.40, 0.48, luma))
    forest = vegetated * (1.0 - smoothstep(0.33, 0.41, luma))
    forest *= 1.0 - smoothstep(1800.0, 2050.0, elev)          # tree line
    forest *= 1.0 - smoothstep(38.0, 46.0, slope)
    forest *= 1.0 - snow
    forest = blur(forest, 3.5 * k)
    forest = smoothstep(0.45, 0.62, forest)
    forest = blur(forest, 1.4 * k)

    # --- alpine meadow (vs. grey scree) ---------------------------------------
    meadow = smoothstep(0.05, 0.10, greenness) * smoothstep(0.12, 0.24, sat)
    meadow *= 1.0 - smoothstep(2500.0, 2850.0, elev)
    meadow *= 1.0 - snow
    meadow = blur(meadow, 3.0 * k)
    meadow = smoothstep(0.35, 0.60, meadow)
    meadow = blur(meadow, 1.5 * k)

    return snow, forest, meadow


def bake_scene(name, entry, preview):
    size = STYLE_SIZE.get(name, 512)
    sat_path = os.path.join(SOURCE_DIR, f"sat-{name}.jpg")
    sat = Image.open(sat_path).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    sat_rgb = np.asarray(sat, dtype=np.float32) / 255.0

    elev = load_dem(entry, size)
    slope = slope_degrees(elev, entry["widthMeters"], entry["depthMeters"])
    px_m = entry["widthMeters"] / size

    snow, forest, meadow = classify(sat_rgb, elev, slope, px_m)
    rgb = np.stack([snow, forest, meadow], axis=-1)
    out = Image.fromarray(np.clip(rgb * 255.0 + 0.5, 0, 255).astype(np.uint8), mode="RGB")
    out_path = os.path.join(OUT_DIR, f"style-{name}.png")
    out.save(out_path, optimize=True)
    print(f"  {name}: {out_path} ({size}x{size}, {os.path.getsize(out_path) / 1024:.0f} KB)")

    if preview:
        # rough stand-in for the terrain shader, to eyeball the masks
        grass = np.array((0.55, 0.75, 0.38))
        rock_c = np.array((0.60, 0.56, 0.62))
        scree = smoothstep(1700.0, 2300.0, elev) * (1.0 - meadow)
        scree = np.clip(scree + smoothstep(36.0, 46.0, slope), 0, 1)[..., None]
        base = grass * (1 - scree) + rock_c * scree
        base = base * (1 - forest[..., None]) + np.array((0.18, 0.45, 0.25)) * forest[..., None]
        base = base * (1 - snow[..., None]) + np.array((0.97, 0.98, 1.0)) * snow[..., None]
        prev = Image.fromarray(np.clip(base * 255, 0, 255).astype(np.uint8), mode="RGB")
        prev_path = os.path.join(preview, f"style-preview-{name}.png")
        prev.save(prev_path)
        print(f"  preview: {prev_path}")


def main():
    preview = None
    if "--preview" in sys.argv:
        idx = sys.argv.index("--preview")
        preview = sys.argv[idx + 1] if idx + 1 < len(sys.argv) else OUT_DIR
    with open(DEM_PACK, encoding="utf-8") as f:
        pack = json.load(f)
    for name, entry in pack.items():
        bake_scene(name, entry, preview)


if __name__ == "__main__":
    main()
