#!/usr/bin/env python3
"""
Fetch real OpenStreetMap railway & hiking/mountaineering path geometries around:
- Saint-Gervais / Le Fayet -> Nid d'Aigle (Tramway du Mont-Blanc OSM Relation 1050530)
- Nid d'Aigle -> Baraque des Rognes -> Tête Rousse -> Grand Couloir -> Goûter -> Bosses Ridge -> Mont Blanc
- Chamonix -> Montenvers -> Mer de Glace
- Gran Paradiso (Pont -> Rif. Vittorio Emanuele II -> Summit)
- Aiguille du Tour (Le Tour -> Refuge Albert 1er -> Summit)
"""

import heapq
import json
import math
import os
import urllib.request

OSM_MAP_URL = "https://api.openstreetmap.org/api/0.6/map.json?bbox={lon_min},{lat_min},{lon_max},{lat_max}"
OSM_REL_URL = "https://api.openstreetmap.org/api/0.6/relation/{rel_id}/full.json"


def haversine_m(lat1, lon1, lat2, lon2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def fetch_json(url):
    print(f"  Fetching {url} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "MontBlanc3DPlanner/3.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.load(resp)


def fetch_osm_bbox(lon_min, lat_min, lon_max, lat_max):
    return fetch_json(OSM_MAP_URL.format(lon_min=lon_min, lat_min=lat_min, lon_max=lon_max, lat_max=lat_max))


def fetch_osm_relation(rel_id):
    return fetch_json(OSM_REL_URL.format(rel_id=rel_id))


def build_graph(osm_json, way_filter, max_bridge_m=220.0):
    nodes = {}
    ways = []
    for el in osm_json.get("elements", []):
        if el["type"] == "node":
            nodes[el["id"]] = (el["lat"], el["lon"])
        elif el["type"] == "way" and way_filter(el.get("tags", {})):
            ways.append(el)

    adj = {}
    used_nodes = set()

    def add_edge(u, v, weight):
        adj.setdefault(u, []).append((v, weight))
        adj.setdefault(v, []).append((u, weight))

    for w in ways:
        nds = [nid for nid in w.get("nodes", []) if nid in nodes]
        for i in range(len(nds) - 1):
            u, v = nds[i], nds[i + 1]
            lat1, lon1 = nodes[u]
            lat2, lon2 = nodes[v]
            d = haversine_m(lat1, lon1, lat2, lon2)
            add_edge(u, v, d)
            used_nodes.add(u)
            used_nodes.add(v)

    used_list = list(used_nodes)
    comp_id = {}
    cid = 0
    for start in used_list:
        if start in comp_id:
            continue
        stack = [start]
        comp_id[start] = cid
        while stack:
            cur = stack.pop()
            for nb, _ in adj.get(cur, []):
                if nb not in comp_id:
                    comp_id[nb] = cid
                    stack.append(nb)
        cid += 1

    if cid > 1 and max_bridge_m > 0:
        for i in range(len(used_list)):
            u = used_list[i]
            lat1, lon1 = nodes[u]
            cu = comp_id[u]
            best_v = None
            best_d = max_bridge_m
            for j in range(i + 1, len(used_list)):
                v = used_list[j]
                if comp_id[v] == cu:
                    continue
                lat2, lon2 = nodes[v]
                if abs(lat1 - lat2) > 0.005 or abs(lon1 - lon2) > 0.007:
                    continue
                d = haversine_m(lat1, lon1, lat2, lon2)
                if d < best_d:
                    best_d = d
                    best_v = v
            if best_v is not None:
                add_edge(u, best_v, best_d * 2.2)

    return nodes, adj, used_list


def nearest_node(nodes, used_list, lat, lon, max_snap_m=650.0):
    best_id = None
    best_d = max_snap_m
    for nid in used_list:
        nlat, nlon = nodes[nid]
        d = haversine_m(lat, lon, nlat, nlon)
        if d < best_d:
            best_d = d
            best_id = nid
    return best_id, best_d


def shortest_path(nodes, adj, start_id, goal_id):
    if start_id is None or goal_id is None:
        return None
    pq = [(0.0, start_id)]
    dist = {start_id: 0.0}
    prev = {}
    while pq:
        d, u = heapq.heappop(pq)
        if u == goal_id:
            path = []
            cur = goal_id
            while cur in prev:
                path.append(nodes[cur])
                cur = prev[cur]
            path.append(nodes[start_id])
            path.reverse()
            return path
        if d > dist.get(u, float("inf")):
            continue
        for v, w in adj.get(u, []):
            nd = d + w
            if nd < dist.get(v, float("inf")):
                dist[v] = nd
                prev[v] = u
                heapq.heappush(pq, (nd, v))
    return None


def douglas_peucker_m(pts, tol_m=8.0):
    if len(pts) <= 2:
        return pts
    mid_lat = sum(p[0] for p in pts) / len(pts)
    m_lat = 111320.0
    m_lon = 111320.0 * math.cos(math.radians(mid_lat))

    def perp_dist(p, a, b):
        ax, ay = a[1] * m_lon, a[0] * m_lat
        bx, by = b[1] * m_lon, b[0] * m_lat
        px, py = p[1] * m_lon, p[0] * m_lat
        dx, dy = bx - ax, by - ay
        if dx == 0 and dy == 0:
            return math.hypot(px - ax, py - ay)
        t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        return math.hypot(px - (ax + t * dx), py - (ay + t * dy))

    max_d = 0.0
    idx = 0
    for i in range(1, len(pts) - 1):
        d = perp_dist(pts[i], pts[0], pts[-1])
        if d > max_d:
            max_d = d
            idx = i
    if max_d > tol_m:
        left = douglas_peucker_m(pts[: idx + 1], tol_m)
        right = douglas_peucker_m(pts[idx:], tol_m)
        return left[:-1] + right
    return [pts[0], pts[-1]]


def clean_route_spikes(pts):
    """Remove V-shaped out-and-back spurs or off-trail sideways detours while preserving switchbacks."""
    if len(pts) <= 2:
        return pts
    cleaned = [pts[0]]
    for pt in pts[1:]:
        if haversine_m(cleaned[-1][0], cleaned[-1][1], pt[0], pt[1]) > 3.0:
            cleaned.append(pt)

    changed = True
    while changed and len(cleaned) > 3:
        changed = False
        for k in (1, 2, 3, 4):
            i = 1
            while i + k < len(cleaned):
                p_prev = cleaned[i - 1]
                p_next = cleaned[i + k]
                path_len = sum(
                    haversine_m(cleaned[j][0], cleaned[j][1], cleaned[j + 1][0], cleaned[j + 1][1])
                    for j in range(i - 1, i + k)
                )
                direct = haversine_m(p_prev[0], p_prev[1], p_next[0], p_next[1])
                if path_len > 75.0 and direct < 0.38 * path_len:
                    del cleaned[i : i + k]
                    changed = True
                    break
                i += 1
            if changed:
                break
    return cleaned


def chain_checkpoints(nodes, adj, used_list, checkpoints, fallback, snap_m=650.0, tol_m=8.0):
    full_pts = []
    last_idx = len(checkpoints) - 2
    for i in range(len(checkpoints) - 1):
        a_lat, a_lon = checkpoints[i]
        b_lat, b_lon = checkpoints[i + 1]
        n_a, da = nearest_node(nodes, used_list, a_lat, a_lon, max_snap_m=snap_m)
        n_b, db = nearest_node(nodes, used_list, b_lat, b_lon, max_snap_m=snap_m)
        seg = shortest_path(nodes, adj, n_a, n_b)
        if seg and len(seg) >= 2:
            if i == 0 and 40 < da < 350:
                seg = [(a_lat, a_lon)] + seg
            if i == last_idx and 40 < db < 350:
                seg = seg + [(b_lat, b_lon)]
        else:
            seg = [(a_lat, a_lon), (b_lat, b_lon)]

        for pt in seg:
            if not full_pts or haversine_m(full_pts[-1][0], full_pts[-1][1], pt[0], pt[1]) > 3.0:
                full_pts.append(pt)

    if len(full_pts) < 2:
        full_pts = list(fallback)

    full_pts = clean_route_spikes(full_pts)
    simplified = clean_route_spikes(douglas_peucker_m(full_pts, tol_m=tol_m))
    total_km = (
        sum(
            haversine_m(simplified[i][0], simplified[i][1], simplified[i + 1][0], simplified[i + 1][1])
            for i in range(len(simplified) - 1)
        )
        / 1000.0
    )
    return [[round(p[0], 6), round(p[1], 6)] for p in simplified], total_km


def main():
    routes_out = {}

    # 1. TMB Tramway du Mont-Blanc via OSM Relation 1050530
    print("\n=== TMB Tramway du Mont-Blanc (Rel 1050530) ===")
    osm_tmb = fetch_osm_relation(1050530)
    nodes, adj, used = build_graph(
        osm_tmb,
        lambda t: t.get("railway") == "narrow_gauge" or "tramway" in t.get("name", "").lower(),
        max_bridge_m=220.0,
    )
    tmb_pts, tmb_km = chain_checkpoints(
        nodes,
        adj,
        used,
        [
            (45.8995, 6.7125),  # Le Fayet / Saint-Gervais valley start
            (45.8924, 6.7135),  # Saint-Gervais village
            (45.8768, 6.7620),  # Col de Voza
            (45.8707, 6.7745),  # Bellevue
            (45.8625, 6.7860),  # Mont Lachat
            (45.8560, 6.7995),  # Nid d'Aigle
        ],
        [(45.8995, 6.7125), (45.8924, 6.7135), (45.8768, 6.7620), (45.8707, 6.7745), (45.8560, 6.7995)],
        snap_m=800.0,
        tol_m=10.0,
    )
    print(f"  tmb_train: {len(tmb_pts)} pts, {tmb_km:.2f} km")
    routes_out["tmb_train"] = tmb_pts

    # 2. Mont Blanc Goûter Climb
    print("\n=== Mont Blanc Goûter Climb ===")
    osm_mb = fetch_osm_bbox(6.795, 45.830, 6.868, 45.862)
    nodes, adj, used = build_graph(
        osm_mb,
        lambda t: t.get("highway") in ("path", "footway", "steps", "track"),
        max_bridge_m=340.0,
    )

    dag1_pts, dag1_km = chain_checkpoints(
        nodes,
        adj,
        used,
        [(45.8560, 6.7995), (45.8576, 6.8078), (45.8549, 6.8175)],
        [(45.8560, 6.7995), (45.8576, 6.8078), (45.8549, 6.8175)],
    )
    dag2_pts, dag2_km = chain_checkpoints(
        nodes,
        adj,
        used,
        [(45.8549, 6.8175), (45.8543, 6.8260), (45.8511, 6.8301)],
        [(45.8549, 6.8175), (45.8543, 6.8260), (45.8511, 6.8301)],
    )
    dag3_pts, dag3_km = chain_checkpoints(
        nodes,
        adj,
        used,
        [(45.8511, 6.8301), (45.8426, 6.8435), (45.8391, 6.8522), (45.8355, 6.8592), (45.83236, 6.86441)],
        [(45.8511, 6.8301), (45.8426, 6.8435), (45.8391, 6.8522), (45.83236, 6.86441)],
    )
    print(f"  mb_dag1: {len(dag1_pts)} pts ({dag1_km:.2f} km) | mb_dag2: {len(dag2_pts)} pts ({dag2_km:.2f} km) | mb_dag3: {len(dag3_pts)} pts ({dag3_km:.2f} km)")
    routes_out["mb_dag1"] = dag1_pts
    routes_out["mb_dag2"] = dag2_pts
    routes_out["mb_dag3"] = dag3_pts

    # 2b. Mont Blanc Trois Monts & Grands Mulets (exact alpine OSM ways from focused bbox)
    print("\n=== Mont Blanc Trois Monts & Grands Mulets ===")
    osm_mb_east = fetch_osm_bbox(6.845, 45.830, 6.898, 45.905)
    nodes_raw = {el["id"]: (el["lat"], el["lon"]) for el in osm_mb_east.get("elements", []) if el["type"] == "node"}
    ways_by_id = {el["id"]: el for el in osm_mb_east.get("elements", []) if el["type"] == "way"}

    def extract_way(wid, reverse=False):
        w = ways_by_id.get(wid)
        if not w:
            return []
        pts = [nodes_raw[n] for n in w.get("nodes", []) if n in nodes_raw]
        return list(reversed(pts)) if reverse else pts

    def stitch_ways(way_specs, tol_m=8.0):
        pts = []
        for wid, rev in way_specs:
            seg = extract_way(wid, rev)
            for p in seg:
                if not pts or haversine_m(pts[-1][0], pts[-1][1], p[0], p[1]) > 2.5:
                    pts.append(p)
        pts = clean_route_spikes(pts)
        simp = clean_route_spikes(douglas_peucker_m(pts, tol_m=tol_m))
        km = sum(haversine_m(simp[i][0], simp[i][1], simp[i + 1][0], simp[i + 1][1]) for i in range(len(simp) - 1)) / 1000.0
        return [[round(p[0], 6), round(p[1], 6)] for p in simp], km

    tm_lift = [
        [45.918136, 6.870138],
        [45.9098, 6.8777],
        [45.901276, 6.885407],
        [45.8902, 6.8865],
        [45.878643, 6.887351],
    ]
    # Aiguille du Midi -> Arête Équipée (1365542198) -> upper Col du Midi basin -> Cosmiques
    midi_arete = extract_way(1365542198, False)
    trois_monts_all = extract_way(244441181, False)  # (45.88018, 6.88998) -> Col du Mont Maudit
    # Cosmiques sits right alongside Col du Midi spur between point ~15 and Refuge des Cosmiques (45.87323, 6.88559)
    tm_dag1_raw = clean_route_spikes([(45.878643, 6.887351)] + midi_arete + trois_monts_all[:10] + [(45.873232, 6.885593)])
    tm_dag1_simp = clean_route_spikes(douglas_peucker_m(tm_dag1_raw, tol_m=7.0))
    tm_dag1_pts = [[round(p[0], 6), round(p[1], 6)] for p in tm_dag1_simp]
    tm_dag1_km = sum(haversine_m(tm_dag1_simp[i][0], tm_dag1_simp[i][1], tm_dag1_simp[i + 1][0], tm_dag1_simp[i + 1][1]) for i in range(len(tm_dag1_simp) - 1)) / 1000.0

    # Cosmiques -> join way 244441181 from idx 10 -> Col du Mont Maudit -> Brenva -> Mur de la Côte -> Summit
    tm_dag2_raw = [(45.873232, 6.885593)] + trois_monts_all[10:]
    for wid in (130671452, 130671453, 130574539, 130574534, 130574537, 130574543):
        tm_dag2_raw.extend(extract_way(wid, False))
    tm_dag2_raw.append((45.83236, 6.86441))
    tm_dag2_raw = clean_route_spikes(tm_dag2_raw)
    tm_dag2_simp = clean_route_spikes(douglas_peucker_m(tm_dag2_raw, tol_m=8.0))
    tm_dag2_pts = [[round(p[0], 6), round(p[1], 6)] for p in tm_dag2_simp]
    tm_dag2_km = sum(haversine_m(tm_dag2_simp[i][0], tm_dag2_simp[i][1], tm_dag2_simp[i + 1][0], tm_dag2_simp[i + 1][1]) for i in range(len(tm_dag2_simp) - 1)) / 1000.0

    # Grands Mulets: Plan de l'Aiguille -> Accès aux Grand Mulets (117544137 reversed) -> Refuge (45.86657, 6.86125)
    gm_lift = [
        [45.918136, 6.870138],
        [45.9098, 6.8777],
        [45.901276, 6.885407],
    ]
    gm_dag1_raw = clean_route_spikes([(45.901276, 6.885407)] + extract_way(37728989, True) + extract_way(117544137, True) + [(45.866568, 6.861247)])
    gm_dag1_simp = clean_route_spikes(douglas_peucker_m(gm_dag1_raw, tol_m=8.0))
    gm_dag1_pts = [[round(p[0], 6), round(p[1], 6)] for p in gm_dag1_simp]
    gm_dag1_km = sum(haversine_m(gm_dag1_simp[i][0], gm_dag1_simp[i][1], gm_dag1_simp[i + 1][0], gm_dag1_simp[i + 1][1]) for i in range(len(gm_dag1_simp) - 1)) / 1000.0

    # Grands Mulets -> Petit Plateau -> Grand Plateau -> Vallot -> Les Bosses -> Mont Blanc
    gm_dag2_pts, gm_dag2_km = stitch_ways(
        [(1093643173, False), (117544159, False), (117544187, False), (117544194, False), (130574559, False), (117544153, False)],
        tol_m=8.0,
    )
    gm_dag2_pts.append([45.83236, 6.86441])

    print(
        f"  tm_dag1: {len(tm_dag1_pts)} pts ({tm_dag1_km:.2f} km) | tm_dag2: {len(tm_dag2_pts)} pts ({tm_dag2_km:.2f} km) | "
        f"gm_dag1: {len(gm_dag1_pts)} pts ({gm_dag1_km:.2f} km) | gm_dag2: {len(gm_dag2_pts)} pts ({gm_dag2_km:.2f} km)"
    )
    routes_out["tm_lift"] = tm_lift
    routes_out["tm_dag1"] = tm_dag1_pts
    routes_out["tm_dag2"] = tm_dag2_pts
    routes_out["gm_lift"] = gm_lift
    routes_out["gm_dag1"] = gm_dag1_pts
    routes_out["gm_dag2"] = gm_dag2_pts

    # 3. École de Glace (Montenvers railway + Mer de Glace)
    print("\n=== Montenvers & Mer de Glace ===")
    try:
        osm_mdg = fetch_osm_bbox(6.885, 45.908, 6.942, 45.938)
        nodes, adj, used = build_graph(
            osm_mdg,
            lambda t: t.get("railway") == "narrow_gauge" or t.get("highway") in ("path", "footway", "steps"),
            max_bridge_m=500.0,
        )
        mdg_pts, mdg_km = chain_checkpoints(
            nodes,
            adj,
            used,
            [(45.9237, 6.8860), (45.9331, 6.9172), (45.9150, 6.9320)],
            [(45.9237, 6.8730), (45.9331, 6.9172), (45.9150, 6.9320)],
            snap_m=700.0,
        )
        # Anchor start cleanly at Chamonix center
        mdg_pts = [[45.9237, 6.8730]] + mdg_pts
    except Exception as exc:
        print(f"  Montenvers fallback ({exc})")
        mdg_pts = [[45.9237, 6.8730], [45.9331, 6.9172], [45.9150, 6.9320]]
        mdg_km = 5.5
    print(f"  ecole_glace: {len(mdg_pts)} pts ({mdg_km:.2f} km)")
    routes_out["ecole_glace"] = mdg_pts

    # 4. Gran Paradiso
    print("\n=== Gran Paradiso ===")
    osm_gp = fetch_osm_bbox(7.195, 45.508, 7.272, 45.530)
    nodes, adj, used = build_graph(
        osm_gp,
        lambda t: t.get("highway") in ("path", "footway", "track", "steps"),
        max_bridge_m=420.0,
    )
    gp1_pts, gp1_km = chain_checkpoints(
        nodes,
        adj,
        used,
        [(45.5268, 7.2009), (45.5195, 7.2130), (45.5127, 7.2296)],
        [(45.5268, 7.2009), (45.5127, 7.2296)],
    )
    gp2_pts, gp2_km = chain_checkpoints(
        nodes,
        adj,
        used,
        [(45.5127, 7.2296), (45.5150, 7.2500), (45.5168, 7.2605), (45.51669, 7.26842)],
        [(45.5127, 7.2296), (45.5150, 7.2500), (45.51669, 7.26842)],
    )
    print(f"  gp_dag1: {len(gp1_pts)} pts ({gp1_km:.2f} km) | gp_dag2: {len(gp2_pts)} pts ({gp2_km:.2f} km)")
    routes_out["gp_dag1"] = gp1_pts
    routes_out["gp_dag2"] = gp2_pts

    # 5. Aiguille du Tour
    print("\n=== Aiguille du Tour ===")
    osm_at = fetch_osm_bbox(6.945, 45.988, 7.018, 46.015)
    nodes, adj, used = build_graph(
        osm_at,
        lambda t: t.get("highway") in ("path", "footway", "track") or t.get("aerialway") in ("gondola", "chair_lift"),
        max_bridge_m=450.0,
    )
    at1_pts, at1_km = chain_checkpoints(
        nodes,
        adj,
        used,
        [(46.0085, 6.9520), (46.0065, 6.9705), (45.9987, 6.9894)],
        [(46.0085, 6.9520), (46.0065, 6.9705), (45.9987, 6.9894)],
    )
    at2_pts, at2_km = chain_checkpoints(
        nodes,
        adj,
        used,
        [(45.9987, 6.9894), (45.9965, 7.0010), (45.99436, 7.01135)],
        [(45.9987, 6.9894), (45.9965, 7.0010), (45.99436, 7.01135)],
    )
    print(f"  at_dag1: {len(at1_pts)} pts ({at1_km:.2f} km) | at_dag2: {len(at2_pts)} pts ({at2_km:.2f} km)")
    routes_out["at_dag1"] = at1_pts
    routes_out["at_dag2"] = at2_pts

    out_path = os.path.join(os.path.dirname(__file__), "..", "public", "data", "real-routes.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(routes_out, f, separators=(",", ":"))
    print(f"\nWrote {out_path} ({os.path.getsize(out_path)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
