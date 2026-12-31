"""
Fetch real OpenStreetMap urban fabric around Shanghai Xuhui Caohejing / Hongmei Rd 1900
(~1 km x 1 km bounding box) and build a curated GeoJSON dataset for Mini-City Copilot.

Outputs:
  data/caohejing_district.geojson  (FeatureCollection with layer tags:
      existing_building, road, green_space, transit_node, parcel)
"""

import json
import math
import pathlib
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

# Centered near Hongmei Rd 1900 (SenseTime Shanghai Xuhui / Caohejing Hi-Tech Park)
SOUTH, WEST, NORTH, EAST = 31.1635, 121.3935, 31.1735, 121.4060


def fetch_overpass() -> dict | None:
    query = f"""
[out:json][timeout:30];
(
  way["building"]({SOUTH},{WEST},{NORTH},{EAST});
  way["highway"~"primary|secondary|tertiary|residential|unclassified"]({SOUTH},{WEST},{NORTH},{EAST});
  way["leisure"="park"]({SOUTH},{WEST},{NORTH},{EAST});
  way["landuse"~"grass|recreation_ground|forest|park|meadow"]({SOUTH},{WEST},{NORTH},{EAST});
  node["railway"="station"]({SOUTH-0.006},{WEST-0.006},{NORTH+0.006},{EAST+0.006});
  node["station"="subway"]({SOUTH-0.006},{WEST-0.006},{NORTH+0.006},{EAST+0.006});
);
out body;
>;
out skel qt;
"""
    endpoints = [
        "https://overpass-api.de/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter",
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    ]
    for ep in endpoints:
        try:
            req = urllib.request.Request(
                ep,
                data=urllib.parse.urlencode({"data": query}).encode("utf-8"),
                headers={"User-Agent": "mini-city-copilot/1.0"},
            )
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                print(f"[OSM] Fetched {len(data.get('elements', []))} elements from {ep}")
                return data
        except Exception as exc:
            print(f"[OSM] Endpoint {ep} failed: {exc}")
    return None


def approx_area_sqm(coords: list[list[float]]) -> float:
    """Approximate polygon area in square meters using local equirectangular projection."""
    if len(coords) < 3:
        return 0.0
    lat0 = math.radians(sum(c[1] for c in coords) / len(coords))
    kx = 111320.0 * math.cos(lat0)
    ky = 110540.0
    pts = [(c[0] * kx, c[1] * ky) for c in coords]
    area = 0.0
    for i in range(len(pts) - 1):
        area += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1]
    return abs(area) * 0.5


def parse_height(tags: dict) -> float:
    raw_h = tags.get("height")
    if raw_h:
        try:
            return max(6.0, min(160.0, float(str(raw_h).replace("m", "").strip())))
        except ValueError:
            pass
    raw_l = tags.get("building:levels")
    if raw_l:
        try:
            return max(6.0, min(150.0, float(raw_l) * 3.6))
        except ValueError:
            pass
    btype = tags.get("building", "yes")
    if btype in ("office", "commercial", "industrial"):
        return 28.0
    if btype in ("apartments", "residential"):
        return 36.0
    return 18.0


def rect_polygon(lon: float, lat: float, w_m: float, h_m: float) -> list[list[float]]:
    dlon = (w_m / 2.0) / (111320.0 * math.cos(math.radians(lat)))
    dlat = (h_m / 2.0) / 110540.0
    return [
        [round(lon - dlon, 6), round(lat - dlat, 6)],
        [round(lon + dlon, 6), round(lat - dlat, 6)],
        [round(lon + dlon, 6), round(lat + dlat, 6)],
        [round(lon - dlon, 6), round(lat + dlat, 6)],
        [round(lon - dlon, 6), round(lat - dlat, 6)],
    ]


def build_curated_parcels() -> list[dict]:
    """
    24 curated regulatory planning parcels overlaid across the Caohejing / Hongmei Rd study area.
    Attributes are illustrative demo zoning controls (clearly labeled in UI & README).
    """
    specs = [
        # id, name, land_use, lon, lat, w_m, h_m, max_far, max_height
        ("CHJ-01", "虹梅科创核心地块A", "科研办公", 121.3992, 31.1688, 125, 95, 3.2, 80),
        ("CHJ-02", "漕河泾商业门户地块B", "商业", 121.4010, 31.1695, 115, 85, 3.5, 90),
        ("CHJ-03", "宜山路商住综合地块", "商住混合", 121.4028, 31.1704, 130, 90, 2.8, 72),
        ("CHJ-04", "古美东侧商业广场地块", "商业", 121.3968, 31.1672, 110, 82, 3.0, 65),
        ("CHJ-05", "田林科创研发南地块", "科研办公", 121.4005, 31.1665, 140, 88, 2.6, 60),
        ("CHJ-06", "虹梅路品质住宅地块A", "住宅", 121.3960, 31.1705, 120, 95, 2.2, 54),
        ("CHJ-07", "桂平路商务商业地块", "商业", 121.4036, 31.1680, 105, 85, 3.2, 85),
        ("CHJ-08", "漕宝北侧商住更新地块", "商住混合", 121.3985, 31.1652, 118, 86, 2.5, 60),
        ("CHJ-09", "莲花北研发孵化地块", "科研办公", 121.3952, 31.1688, 95, 78, 2.4, 50),
        ("CHJ-10", "桂林西商业街区地块", "商业", 121.4042, 31.1712, 92, 74, 2.8, 60),
        ("CHJ-11", "虹梅绿廊北侧住宅地块", "住宅", 121.3980, 31.1720, 135, 85, 2.0, 48),
        ("CHJ-12", "桂箐路总部办公地块", "科研办公", 121.4020, 31.1660, 128, 84, 3.0, 75),
        ("CHJ-13", "漕河泾TOD商业中心", "商业", 121.3998, 31.1710, 130, 92, 3.8, 100),
        ("CHJ-14", "虹梅南侧社区商业地块", "商业", 121.3974, 31.1646, 80, 68, 2.2, 40),
        ("CHJ-15", "桂平南居住更新地块", "住宅", 121.4038, 31.1650, 110, 82, 2.3, 55),
        ("CHJ-16", "合川东商住活力地块", "商住混合", 121.3948, 31.1660, 105, 80, 2.6, 60),
        ("CHJ-17", "宜山北科创展厅地块", "科研办公", 121.4015, 31.1724, 100, 76, 2.5, 55),
        ("CHJ-18", "虹梅滨水生态公园地块", "公园绿地", 121.3956, 31.1722, 115, 80, 0.2, 12),
        ("CHJ-19", "桂箐商业文创地块", "商业", 121.4008, 31.1678, 88, 72, 2.6, 55),
        ("CHJ-20", "田林西宜居社区地块", "住宅", 121.3946, 31.1700, 96, 76, 2.0, 45),
        ("CHJ-21", "桂林南科创研发地块", "科研办公", 121.4046, 31.1694, 98, 82, 2.9, 70),
        ("CHJ-22", "虹梅中轴商住混合地块", "商住混合", 121.3988, 31.1672, 102, 78, 2.7, 65),
        ("CHJ-23", "漕河泾微更新商业角地", "商业", 121.4024, 31.1646, 72, 62, 2.0, 36),
        ("CHJ-24", "虹梅中央口袋绿地", "公园绿地", 121.3994, 31.1698, 78, 60, 0.15, 10),
    ]
    features = []
    for pid, name, land_use, lon, lat, w_m, h_m, max_far, max_h in specs:
        ring = rect_polygon(lon, lat, w_m, h_m)
        area = round(approx_area_sqm(ring))
        features.append(
            {
                "type": "Feature",
                "id": pid,
                "properties": {
                    "layer": "parcel",
                    "parcel_id": pid,
                    "name": name,
                    "land_use": land_use,
                    "site_area_sqm": area,
                    "max_far": max_far,
                    "max_height_m": max_h,
                    "center": [lon, lat],
                    "zoning_source": "illustrative_demo_overlay",
                },
                "geometry": {"type": "Polygon", "coordinates": [ring]},
            }
        )
    return features


def main() -> None:
    osm = fetch_overpass()
    features: list[dict] = []
    osm_source = "fallback"

    if osm and osm.get("elements"):
        osm_source = "openstreetmap_overpass"
        (DATA_DIR / "osm_raw_caohejing.json").write_text(
            json.dumps(osm, ensure_ascii=False), encoding="utf-8"
        )
        nodes = {
            el["id"]: (el["lon"], el["lat"])
            for el in osm["elements"]
            if el["type"] == "node"
        }

        b_count = r_count = g_count = t_count = 0
        seen_stations = set()

        for el in osm["elements"]:
            tags = el.get("tags", {})
            if el["type"] == "node" and (
                tags.get("railway") == "station" or tags.get("station") == "subway"
            ):
                sname = tags.get("name:zh") or tags.get("name") or f"地铁站-{el['id']}"
                if sname in seen_stations:
                    continue
                seen_stations.add(sname)
                t_count += 1
                features.append(
                    {
                        "type": "Feature",
                        "properties": {
                            "layer": "transit_node",
                            "station_id": f"METRO-{t_count:02d}",
                            "name": sname,
                            "line": tags.get("line", "9号线/12号线"),
                        },
                        "geometry": {
                            "type": "Point",
                            "coordinates": [round(el["lon"], 6), round(el["lat"], 6)],
                        },
                    }
                )
            elif el["type"] == "way" and "nodes" in el:
                coords = [list(nodes[nid]) for nid in el["nodes"] if nid in nodes]
                if len(coords) < 2:
                    continue
                if "building" in tags and len(coords) >= 4:
                    if coords[0] != coords[-1]:
                        coords.append(coords[0])
                    b_count += 1
                    features.append(
                        {
                            "type": "Feature",
                            "properties": {
                                "layer": "existing_building",
                                "osm_id": el["id"],
                                "name": tags.get("name", ""),
                                "building_type": tags.get("building", "yes"),
                                "height_m": round(parse_height(tags), 1),
                            },
                            "geometry": {"type": "Polygon", "coordinates": [coords]},
                        }
                    )
                elif (
                    tags.get("leisure") == "park"
                    or tags.get("landuse")
                    in ("grass", "recreation_ground", "forest", "park", "meadow")
                ) and len(coords) >= 4:
                    if coords[0] != coords[-1]:
                        coords.append(coords[0])
                    g_count += 1
                    features.append(
                        {
                            "type": "Feature",
                            "properties": {
                                "layer": "green_space",
                                "osm_id": el["id"],
                                "name": tags.get("name", f"绿地-{g_count}"),
                                "area_sqm": round(approx_area_sqm(coords)),
                            },
                            "geometry": {"type": "Polygon", "coordinates": [coords]},
                        }
                    )
                elif "highway" in tags:
                    r_count += 1
                    features.append(
                        {
                            "type": "Feature",
                            "properties": {
                                "layer": "road",
                                "osm_id": el["id"],
                                "name": tags.get("name", ""),
                                "highway": tags.get("highway"),
                            },
                            "geometry": {"type": "LineString", "coordinates": coords},
                        }
                    )
        print(
            f"[OSM] Parsed buildings={b_count}, roads={r_count}, greens={g_count}, transit={t_count}"
        )

    # Guarantee key Caohejing transit anchors exist even if Overpass misses station tags
    existing_transit_names = {
        f["properties"]["name"]
        for f in features
        if f["properties"].get("layer") == "transit_node"
    }
    anchor_stations = [
        ("漕河泾开发区站", "9号线", 121.3976, 31.1704),
        ("虹梅路站", "12号线", 121.3979, 31.1604),
        ("桂林公园站", "12号线/15号线", 121.4180, 31.1665),
        ("合川路站", "9号线", 121.3827, 31.1666),
    ]
    for idx, (sname, line, lon, lat) in enumerate(anchor_stations, start=1):
        if not any(sname.replace("站", "") in en for en in existing_transit_names):
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "layer": "transit_node",
                        "station_id": f"METRO-ANCHOR-{idx:02d}",
                        "name": sname,
                        "line": line,
                    },
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                }
            )

    # Add curated zoning parcels
    parcels = build_curated_parcels()
    features.extend(parcels)

    fc = {
        "type": "FeatureCollection",
        "metadata": {
            "study_area": "上海徐汇漕河泾 / 虹梅路片区 (~1km x 1km)",
            "center": [121.3996, 31.1686],
            "crs": "EPSG:4326 (WGS84)",
            "osm_source": osm_source,
            "parcel_count": len(parcels),
            "note": "物理建筑/路网/绿地/轨交节点来自公开 OSM 快照；地块规划控高与容积率为教学演示叠加指标。",
        },
        "features": features,
    }

    out_path = DATA_DIR / "caohejing_district.geojson"
    out_path.write_text(json.dumps(fc, ensure_ascii=False), encoding="utf-8")
    print(f"[DONE] Wrote {out_path} ({len(features)} total features, source={osm_source})")


if __name__ == "__main__":
    main()
