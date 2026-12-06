#!/usr/bin/env python3
"""
Fetch real satellite DEM elevation tiles (AWS Mapzen Terrarium) AND real z=14 Esri
World Imagery satellite tiles, baking:
1) public/data/dem-pack.json (high-res Uint16 elevation grids)
2) public/data/detail-{scene}.png (full z14 world normal X/Z + multi-scale cavity AO)
3) public/data/sat-{scene}.jpg (real orthographic satellite imagery cropped to exact DEM bounds)

Items 2 and 3 drive the satellite map style. Afterwards run scripts/bake_style_maps.py
to refresh the cartoon style maps (public/data/style-{scene}.png) from the new imagery.
"""

import base64
import io
import json
import math
import os
import struct
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

TERRARIUM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
ESRI_SAT_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"

SCENES = {
    "montblanc": {
        "latMin": 45.808,
        "latMax": 45.946,
        "lonMin": 6.705,
        "lonMax": 6.952,
        "cols": 380,
        "rows": 320,
        "detailSize": 1280,
        "satSize": 2048,
        "zoom": 14,
        "satZoom": 14,
        "landmarks": {
            "saint_gervais": (45.8924, 6.7135),
            "bellevue": (45.8707, 6.7745),
            "nid_daigle": (45.8560, 6.7995),
            "baraque_rognes": (45.8576, 6.8078),
            "tete_rousse": (45.8549, 6.8175),
            "grand_couloir": (45.8543, 6.8260),
            "gouter": (45.8511, 6.8301),
            "dome_du_gouter": (45.8426, 6.8435),
            "vallot": (45.8391, 6.8522),
            "mont_blanc": (45.8327, 6.8652),
            "bionnassay": (45.8361, 6.8183),
            "aiguille_du_midi": (45.8786, 6.8872),
            "montenvers": (45.9331, 6.9172),
            "mer_de_glace": (45.9150, 6.9320),
            "chamonix": (45.9237, 6.8694),
        },
        "snap_peaks": {
            "mont_blanc": 250.0,
            "bionnassay": 250.0,
            "aiguille_du_midi": 250.0,
        },
    },
    "granparadiso": {
        "latMin": 45.495,
        "latMax": 45.545,
        "lonMin": 7.185,
        "lonMax": 7.290,
        "cols": 220,
        "rows": 220,
        "detailSize": 768,
        "satSize": 1024,
        "zoom": 14,
        "satZoom": 14,
        "landmarks": {
            "pont": (45.5268, 7.2009),
            "vittorio": (45.5127, 7.2296),
            "glacier_gp": (45.5150, 7.2500),
            "schiena": (45.5168, 7.2605),
            "gran_paradiso": (45.5178, 7.2672),
        },
        "snap_peaks": {
            "gran_paradiso": 300.0,
        },
    },
    "aiguilledutour": {
        "latMin": 45.975,
        "latMax": 46.028,
        "lonMin": 6.935,
        "lonMax": 7.030,
        "cols": 220,
        "rows": 220,
        "detailSize": 768,
        "satSize": 1024,
        "zoom": 14,
        "satZoom": 14,
        "landmarks": {
            "le_tour": (46.0085, 6.9520),
            "charamillon": (46.0065, 6.9705),
            "albert_1er": (45.9987, 6.9894),
            "glacier_tour": (45.9965, 7.0010),
            "col_tour": (45.9928, 7.0110),
            "aiguille_du_tour": (45.9962, 7.0092),
        },
        "snap_peaks": {
            "aiguille_du_tour": 400.0,
        },
    },
}


def latlon_to_tile_xy(lat: float, lon: float, z: int):
    n = 2 ** z
    lat_rad = math.radians(lat)
    xtile = (lon + 180.0) / 360.0 * n
    ytile = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n
    return xtile, ytile


def download_tile(url_template: str, z: int, x: int, y: int):
    url = url_template.format(z=z, x=x, y=y)
    req = urllib.request.Request(url, headers={"User-Agent": "MontBlanc3DPlanner/3.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        data = resp.read()
    return Image.open(io.BytesIO(data)).convert("RGB")


def get_tile_mosaic(url_template, lat_min, lat_max, lon_min, lon_max, zoom, label):
    x_min_f, y_min_f = latlon_to_tile_xy(lat_max, lon_min, zoom)
    x_max_f, y_max_f = latlon_to_tile_xy(lat_min, lon_max, zoom)
    tx0, tx1 = int(math.floor(x_min_f)), int(math.floor(x_max_f))
    ty0, ty1 = int(math.floor(y_min_f)), int(math.floor(y_max_f))

    coords = [(tx, ty) for tx in range(tx0, tx1 + 1) for ty in range(ty0, ty1 + 1)]
    print(f"  Downloading {len(coords)} {label} tiles at z={zoom} ...")

    tiles = {}

    def fetch_one(xy):
        tx, ty = xy
        return xy, download_tile(url_template, zoom, tx, ty)

    with ThreadPoolExecutor(max_workers=16) as pool:
        for xy, img in pool.map(fetch_one, coords):
            tiles[xy] = img

    mosaic_w = (tx1 - tx0 + 1) * 256
    mosaic_h = (ty1 - ty0 + 1) * 256
    mosaic = Image.new("RGB", (mosaic_w, mosaic_h))
    for (tx, ty), img in tiles.items():
        mosaic.paste(img, ((tx - tx0) * 256, (ty - ty0) * 256))

    return mosaic, mosaic_w, mosaic_h, tx0, ty0


def decode_mosaic_float_image(mosaic, mosaic_w, mosaic_h):
    raw = mosaic.tobytes()
    n_pix = mosaic_w * mosaic_h
    elevs = [0.0] * n_pix
    for i in range(n_pix):
        j = i * 3
        elevs[i] = (raw[j] * 256.0 + raw[j + 1] + raw[j + 2] / 256.0) - 32768.0
    img_f = Image.new("F", (mosaic_w, mosaic_h))
    img_f.putdata(elevs)
    return img_f


def crop_and_resample(img, zoom, tx0, ty0, lat_min, lat_max, lon_min, lon_max, out_w, out_h, method):
    fx0, fy0 = latlon_to_tile_xy(lat_max, lon_min, zoom)
    fx1, fy1 = latlon_to_tile_xy(lat_min, lon_max, zoom)
    px0 = (fx0 - tx0) * 256.0
    py0 = (fy0 - ty0) * 256.0
    px1 = (fx1 - tx0) * 256.0
    py1 = (fy1 - ty0) * 256.0
    return img.transform((out_w, out_h), Image.Transform.EXTENT, (px0, py0, px1, py1), resample=method)


def sample_grid_bilinear(elev_grid, cols, rows, lat_min, lat_max, lon_min, lon_max, lat, lon):
    u = (lon - lon_min) / (lon_max - lon_min) * (cols - 1)
    v = (lat_max - lat) / (lat_max - lat_min) * (rows - 1)
    u = max(0.0, min(cols - 1.0001, u))
    v = max(0.0, min(rows - 1.0001, v))
    c0, r0 = int(u), int(v)
    c1, r1 = min(c0 + 1, cols - 1), min(r0 + 1, rows - 1)
    wu, wv = u - c0, v - r0
    e00 = elev_grid[r0 * cols + c0]
    e10 = elev_grid[r0 * cols + c1]
    e01 = elev_grid[r1 * cols + c0]
    e11 = elev_grid[r1 * cols + c1]
    return (e00 * (1 - wu) + e10 * wu) * (1 - wv) + (e01 * (1 - wu) + e11 * wu) * wv


def snap_to_local_max(lat, lon, radius_m, elev_grid, cols, rows, lat_min, lat_max, lon_min, lon_max):
    mid_lat_rad = math.radians((lat_min + lat_max) * 0.5)
    m_per_lat = 111320.0
    m_per_lon = 111320.0 * math.cos(mid_lat_rad)

    best_lat, best_lon = lat, lon
    best_elev = sample_grid_bilinear(elev_grid, cols, rows, lat_min, lat_max, lon_min, lon_max, lat, lon)

    for r in range(rows):
        glat = lat_max - (r / (rows - 1)) * (lat_max - lat_min)
        dy = (glat - lat) * m_per_lat
        if abs(dy) > radius_m:
            continue
        for c in range(cols):
            glon = lon_min + (c / (cols - 1)) * (lon_max - lon_min)
            dx = (glon - lon) * m_per_lon
            if dx * dx + dy * dy <= radius_m * radius_m:
                e = elev_grid[r * cols + c]
                if e > best_elev:
                    best_elev = e
                    best_lat, best_lon = glat, glon

    return best_lat, best_lon, best_elev


def separable_box_blur(data, w, h, r):
    tmp = [0.0] * (w * h)
    out = [0.0] * (w * h)
    denom = 2 * r + 1
    for y in range(h):
        off = y * w
        acc = 0.0
        for x in range(-r, r + 1):
            acc += data[off + max(0, min(w - 1, x))]
        tmp[off] = acc / denom
        for x in range(1, w):
            rem = max(0, x - r - 1)
            add = min(w - 1, x + r)
            acc += data[off + add] - data[off + rem]
            tmp[off + x] = acc / denom
    for x in range(w):
        acc = 0.0
        for y in range(-r, r + 1):
            acc += tmp[max(0, min(h - 1, y)) * w + x]
        out[x] = acc / denom
        for y in range(1, h):
            rem = max(0, y - r - 1)
            add = min(h - 1, y + r)
            acc += tmp[add * w + x] - tmp[rem * w + x]
            out[y * w + x] = acc / denom
    return out


def bake_detail_png(detail_img_f, detail_size, width_m, depth_m, out_png_path):
    elev_data = list(detail_img_f.get_flattened_data() if hasattr(detail_img_f, "get_flattened_data") else detail_img_f.getdata())
    blur_small = separable_box_blur(elev_data, detail_size, detail_size, 3)
    blur_large = separable_box_blur(elev_data, detail_size, detail_size, 10)

    dx_m = width_m / (detail_size - 1)
    dz_m = depth_m / (detail_size - 1)
    two_dx = 2.0 * dx_m
    two_dz = 2.0 * dz_m

    rgb_bytes = bytearray(detail_size * detail_size * 3)

    for r in range(detail_size):
        ru = max(0, r - 1)
        rd = min(detail_size - 1, r + 1)
        row_off = r * detail_size
        row_u = ru * detail_size
        row_d = rd * detail_size
        for c in range(detail_size):
            cl = max(0, c - 1)
            cr = min(detail_size - 1, c + 1)
            idx = row_off + c

            e_l = elev_data[row_off + cl]
            e_r = elev_data[row_off + cr]
            e_u = elev_data[row_u + c]
            e_d = elev_data[row_d + c]
            e_c = elev_data[idx]

            dedx = (e_r - e_l) / two_dx
            dedz = (e_d - e_u) / two_dz
            inv_len = 1.0 / math.sqrt(dedx * dedx + 1.0 + dedz * dedz)
            nx = -dedx * inv_len
            nz = -dedz * inv_len

            diff_small = e_c - blur_small[idx]
            diff_large = e_c - blur_large[idx]
            cavity = 0.78 + diff_small * 0.011 + diff_large * 0.0045
            cavity = max(0.28, min(1.0, cavity))

            j = idx * 3
            rgb_bytes[j] = max(0, min(255, int(round((nx * 0.5 + 0.5) * 255.0))))
            rgb_bytes[j + 1] = max(0, min(255, int(round((nz * 0.5 + 0.5) * 255.0))))
            rgb_bytes[j + 2] = max(0, min(255, int(round(cavity * 255.0))))

    out_img = Image.frombytes("RGB", (detail_size, detail_size), bytes(rgb_bytes))
    out_img.save(out_png_path, format="PNG", optimize=True)
    png_kb = os.path.getsize(out_png_path) / 1024.0
    print(f"  Baked {out_png_path} ({detail_size}x{detail_size}, {png_kb:.1f} KB)")


def build_scene(name, cfg, out_dir):
    print(f"\n=== Processing scene: {name} ===")
    lat_min, lat_max = cfg["latMin"], cfg["latMax"]
    lon_min, lon_max = cfg["lonMin"], cfg["lonMax"]
    cols, rows = cfg["cols"], cfg["rows"]

    mid_lat = 0.5 * (lat_min + lat_max)
    width_m = round((lon_max - lon_min) * 111320.0 * math.cos(math.radians(mid_lat)), 2)
    depth_m = round((lat_max - lat_min) * 111320.0, 2)

    # 1. Terrarium DEM tiles
    dem_zoom = cfg["zoom"]
    try:
        mosaic, mosaic_w, mosaic_h, tx0, ty0 = get_tile_mosaic(
            TERRARIUM_URL, lat_min, lat_max, lon_min, lon_max, dem_zoom, "Terrarium DEM"
        )
    except Exception as exc:
        print(f"  DEM zoom {dem_zoom} failed ({exc}), falling back to z=13 ...")
        dem_zoom = 13
        mosaic, mosaic_w, mosaic_h, tx0, ty0 = get_tile_mosaic(
            TERRARIUM_URL, lat_min, lat_max, lon_min, lon_max, dem_zoom, "Terrarium DEM"
        )

    elev_img_f = decode_mosaic_float_image(mosaic, mosaic_w, mosaic_h)

    grid_img = crop_and_resample(
        elev_img_f, dem_zoom, tx0, ty0, lat_min, lat_max, lon_min, lon_max, cols, rows, Image.Resampling.BILINEAR
    )
    raw_elevs = list(grid_img.get_flattened_data() if hasattr(grid_img, "get_flattened_data") else grid_img.getdata())

    elev_grid = []
    min_elev = 99999.0
    max_elev = -99999.0
    for e in raw_elevs:
        e_clamped = max(0.0, min(6553.5, e))
        elev_grid.append(e_clamped)
        if e_clamped < min_elev:
            min_elev = e_clamped
        if e_clamped > max_elev:
            max_elev = e_clamped

    # 2. Detail normal + cavity AO PNG
    detail_size = cfg["detailSize"]
    detail_img = crop_and_resample(
        elev_img_f, dem_zoom, tx0, ty0, lat_min, lat_max, lon_min, lon_max, detail_size, detail_size, Image.Resampling.BILINEAR
    )
    detail_png_path = os.path.join(out_dir, f"detail-{name}.png")
    bake_detail_png(detail_img, detail_size, width_m, depth_m, detail_png_path)

    # 3. Real Esri Satellite World Imagery JPEG
    sat_zoom = cfg["satZoom"]
    try:
        sat_mosaic, _, _, stx0, sty0 = get_tile_mosaic(
            ESRI_SAT_URL, lat_min, lat_max, lon_min, lon_max, sat_zoom, "Esri Satellite"
        )
    except Exception as exc:
        print(f"  Sat zoom {sat_zoom} failed ({exc}), falling back to z=13 ...")
        sat_zoom = 13
        sat_mosaic, _, _, stx0, sty0 = get_tile_mosaic(
            ESRI_SAT_URL, lat_min, lat_max, lon_min, lon_max, sat_zoom, "Esri Satellite"
        )

    sat_size = cfg["satSize"]
    sat_img = crop_and_resample(
        sat_mosaic, sat_zoom, stx0, sty0, lat_min, lat_max, lon_min, lon_max, sat_size, sat_size, Image.Resampling.BICUBIC
    )
    sat_jpg_path = os.path.join(out_dir, f"sat-{name}.jpg")
    sat_img.save(sat_jpg_path, format="JPEG", quality=86, optimize=True)
    sat_kb = os.path.getsize(sat_jpg_path) / 1024.0
    print(f"  Baked {sat_jpg_path} ({sat_size}x{sat_size}, {sat_kb:.1f} KB)")

    u16_vals = [int(round(e * 10.0)) for e in elev_grid]
    raw_bytes = struct.pack(f"<{len(u16_vals)}H", *u16_vals)
    b64_data = base64.b64encode(raw_bytes).decode("ascii")

    snapped_peaks = {}
    print(f"  Extent: {width_m:.0f}m (E-W) x {depth_m:.0f}m (N-S) | Elev range: {min_elev:.1f}m .. {max_elev:.1f}m")
    for lm_key, (lm_lat, lm_lon) in cfg["landmarks"].items():
        e_orig = sample_grid_bilinear(elev_grid, cols, rows, lat_min, lat_max, lon_min, lon_max, lm_lat, lm_lon)
        if lm_key in cfg.get("snap_peaks", {}):
            rad = cfg["snap_peaks"][lm_key]
            slat, slon, selev = snap_to_local_max(
                lm_lat, lm_lon, rad, elev_grid, cols, rows, lat_min, lat_max, lon_min, lon_max
            )
            snapped_peaks[lm_key] = {"lat": round(slat, 6), "lon": round(slon, 6), "elev": round(selev, 1)}
            print(f"    {lm_key:18s}: orig {e_orig:6.1f}m -> snapped ({slat:.5f},{slon:.5f}) {selev:6.1f}m")
        else:
            print(f"    {lm_key:18s}: {e_orig:6.1f}m")

    return {
        "bounds": {
            "latMin": lat_min,
            "latMax": lat_max,
            "lonMin": lon_min,
            "lonMax": lon_max,
        },
        "cols": cols,
        "rows": rows,
        "widthMeters": width_m,
        "depthMeters": depth_m,
        "minElev": round(min_elev, 1),
        "maxElev": round(max_elev, 1),
        "zoom": dem_zoom,
        "detailMap": f"./data/detail-{name}.png",
        "satMap": f"./data/sat-{name}.jpg",
        "encoding": "uint16-le-decimeters-base64",
        "snappedPeaks": snapped_peaks,
        "data": b64_data,
    }


def main():
    out_dir = os.path.join(os.path.dirname(__file__), "..", "public", "data")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "dem-pack.json")

    pack = {}
    for name, cfg in SCENES.items():
        pack[name] = build_scene(name, cfg, out_dir)

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(pack, f, separators=(",", ":"))

    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"\nWrote {out_path} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
