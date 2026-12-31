/**
 * Deterministic Client-Side Urban Spatial, Environmental & Feasibility Engine (Turf.js).
 * Inspired by Autodesk Forma (sunlight/shadows), Giraffe (live feasibility), and Digital Blue Foam (typologies).
 */

export const TYPOLOGY_LABELS = {
  podium_tower: "裙房双塔",
  courtyard: "围合庭院",
  slab_rows: "行列板楼",
  perimeter_block: "周边街区",
};

const LAND_USE_ECONOMICS = {
  商业: { efficiency: 0.72, costPerSqm: 7800, valuePerSqm: 38000, parkingPer100: 0.85 },
  科研办公: { efficiency: 0.78, costPerSqm: 6800, valuePerSqm: 31000, parkingPer100: 0.75 },
  商住混合: { efficiency: 0.76, costPerSqm: 7200, valuePerSqm: 44000, parkingPer100: 0.90 },
  住宅: { efficiency: 0.82, costPerSqm: 5900, valuePerSqm: 56000, parkingPer100: 1.05 },
  公园绿地: { efficiency: 0.65, costPerSqm: 3200, valuePerSqm: 12000, parkingPer100: 0.20 },
};

export function filterParcels(parcels, args = {}) {
  return parcels.filter((f) => {
    const p = f.properties;
    if (args.land_use && p.land_use !== args.land_use) return false;
    if (args.min_area_sqm && p.site_area_sqm < args.min_area_sqm) return false;
    if (args.min_max_far && p.max_far < args.min_max_far) return false;
    return true;
  });
}

export function bufferQuery(dataset, args = {}) {
  const anchorType = args.anchor_type || "transit_node";
  const radiusKm = (args.radius_m || 500) / 1000.0;

  let anchors = dataset.features.filter((f) => f.properties.layer === anchorType);
  if (args.anchor_name) {
    const exact = anchors.filter((f) => (f.properties.name || "").includes(args.anchor_name));
    if (exact.length > 0) anchors = exact;
  }

  const buffers = anchors.map((a) => turf.buffer(a, radiusKm, { units: "kilometers", steps: 48 }));
  const parcels = dataset.features.filter((f) => f.properties.layer === "parcel");
  const matched = parcels.filter((parcel) => {
    const p = parcel.properties;
    if (args.land_use && p.land_use !== args.land_use) return false;
    if (args.min_area_sqm && p.site_area_sqm < args.min_area_sqm) return false;
    return buffers.some((buf) => turf.booleanIntersects(parcel, buf));
  });

  return {
    matchedParcels: matched,
    bufferCollection: { type: "FeatureCollection", features: buffers },
    anchorCount: anchors.length,
  };
}

/**
 * Compute solar altitude & azimuth for Shanghai Xuhui (latitude 31.17°N).
 */
export function computeSolarPosition(hour = 14, season = "winter") {
  const latRad = (31.17 * Math.PI) / 180;
  const declDeg = season === "summer" ? 23.44 : season === "equinox" ? 0.0 : -23.44;
  const declRad = (declDeg * Math.PI) / 180;
  const hourAngleRad = ((hour - 12.0) * 15.0 * Math.PI) / 180;

  const sinAlt =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  const altRad = Math.asin(Math.max(0.12, Math.min(0.99, sinAlt)));
  const altDeg = (altRad * 180) / Math.PI;

  const cosAz =
    (Math.sin(declRad) - Math.sin(altRad) * Math.sin(latRad)) /
    (Math.cos(altRad) * Math.cos(latRad));
  let azDeg = (Math.acos(Math.max(-1, Math.min(1, cosAz))) * 180) / Math.PI;
  if (hour > 12) azDeg = 360 - azDeg;

  // Shadow direction is opposite the sun azimuth
  const shadowBearingDeg = (azDeg + 180) % 360;
  const shadowLenFactor = Math.min(2.6, 1.0 / Math.tan(altRad));
  return {
    hour,
    season,
    altitudeDeg: Number(altDeg.toFixed(1)),
    azimuthDeg: Number(azDeg.toFixed(1)),
    shadowBearingDeg: Number(shadowBearingDeg.toFixed(1)),
    shadowLenFactor: Number(shadowLenFactor.toFixed(2)),
  };
}

/**
 * Project deterministic ground shadow polygons from 3D building features.
 */
export function buildShadowPolygons(buildingFeatures, solar) {
  const bearingRad = (solar.shadowBearingDeg * Math.PI) / 180;
  const latScale = 110540.0;
  const lonScale = 111320.0 * Math.cos((31.17 * Math.PI) / 180);

  const shadows = [];
  for (const f of buildingFeatures) {
    const h = Number(f.properties?.height_m || 15);
    const lenM = Math.min(130, h * solar.shadowLenFactor);
    const dxLon = (Math.sin(bearingRad) * lenM) / lonScale;
    const dyLat = (Math.cos(bearingRad) * lenM) / latScale;

    const ring = f.geometry?.coordinates?.[0];
    if (!ring || ring.length < 4) continue;
    const shifted = ring.map(([x, y]) => [x + dxLon, y + dyLat]);
    // Convex hull of footprint + shifted roof projection gives accurate extruded shadow silhouette
    const pts = turf.featureCollection(
      [...ring, ...shifted].map((c) => turf.point(c))
    );
    const hull = turf.convex(pts);
    if (hull) {
      hull.properties = { layer: "sun_shadow", height_m: h };
      shadows.push(hull);
    }
  }
  return { type: "FeatureCollection", features: shadows };
}

function makeBox(x1, y1, x2, y2, baseM, heightM, color, parcelId, schemeKey, partLabel) {
  const poly = turf.polygon([[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]]);
  poly.properties = {
    layer: "massing_proposal",
    parcel_id: parcelId,
    scheme: schemeKey,
    part: partLabel,
    base_m: baseM,
    height_m: heightM,
    color,
  };
  return poly;
}

/**
 * Generate rich 3D architectural massing according to 4 urban typologies + setback,
 * and compute FAR, BCR, GFA, NLA, Parking, CapEx, GDV, Daylight Score & 4D Spatial Score.
 */
export function buildMassingProposal(
  parcelFeature,
  targetFar,
  schemeKey,
  typology = "podium_tower",
  setbackM = 8,
  transitNodes = [],
  solar = { shadowLenFactor: 1.4 }
) {
  const p = parcelFeature.properties;
  const [minX, minY, maxX, maxY] = turf.bbox(parcelFeature);
  const lonScale = 111320.0 * Math.cos((31.17 * Math.PI) / 180);
  const latScale = 110540.0;

  const padX = Math.min((maxX - minX) * 0.24, setbackM / lonScale);
  const padY = Math.min((maxY - minY) * 0.24, setbackM / latScale);
  const ix1 = minX + padX;
  const iy1 = minY + padY;
  const ix2 = maxX - padX;
  const iy2 = maxY - padY;
  const iw = ix2 - ix1;
  const ih = iy2 - iy1;

  const floorH = 3.6;
  const primaryCol = schemeKey === "A" ? "#2563eb" : "#db2777";
  const podiumCol = schemeKey === "A" ? "#93c5fd" : "#f9a8d4";

  const volumes = [];
  if (typology === "podium_tower") {
    // 2-story commercial podium + twin setback sculptural towers
    const podiumH = 8.4;
    const towerTargetFar = Math.max(0.6, targetFar - 0.85);
    const tStories = Math.max(3, Math.round(towerTargetFar / 0.22));
    const t1H = Number((podiumH + tStories * floorH).toFixed(1));
    const t2H = Number((podiumH + Math.max(2, tStories - 2) * floorH).toFixed(1));
    volumes.push(makeBox(ix1, iy1, ix2, iy2, 0, podiumH, podiumCol, p.parcel_id, schemeKey, "裙房"));
    volumes.push(makeBox(ix1 + iw * 0.06, iy1 + ih * 0.12, ix1 + iw * 0.44, iy1 + ih * 0.78, podiumH, t1H, primaryCol, p.parcel_id, schemeKey, "主塔"));
    volumes.push(makeBox(ix1 + iw * 0.56, iy1 + ih * 0.22, ix1 + iw * 0.94, iy1 + ih * 0.88, podiumH, t2H, primaryCol, p.parcel_id, schemeKey, "副塔"));
  } else if (typology === "courtyard") {
    // 4-wing perimeter courtyard leaving central green pocket
    const stories = Math.max(2, Math.round(targetFar / 0.36));
    const hMain = Number((stories * floorH).toFixed(1));
    const hLow = Number((Math.max(2, stories - 1) * floorH).toFixed(1));
    const t = 0.24;
    volumes.push(makeBox(ix1, iy1, ix2, iy1 + ih * t, 0, hLow, podiumCol, p.parcel_id, schemeKey, "南翼"));
    volumes.push(makeBox(ix1, iy2 - ih * t, ix2, iy2, 0, hMain, primaryCol, p.parcel_id, schemeKey, "北翼"));
    volumes.push(makeBox(ix1, iy1 + ih * t, ix1 + iw * t, iy2 - ih * t, 0, hLow, primaryCol, p.parcel_id, schemeKey, "西翼"));
    volumes.push(makeBox(ix2 - iw * t, iy1 + ih * t, ix2, iy2 - ih * t, 0, hMain, primaryCol, p.parcel_id, schemeKey, "东翼"));
  } else if (typology === "slab_rows") {
    // 3 south-facing parallel solar slabs
    const stories = Math.max(2, Math.round(targetFar / 0.30));
    const h = Number((stories * floorH).toFixed(1));
    for (let i = 0; i < 3; i++) {
      const yStart = iy1 + ih * (i * 0.36);
      const yEnd = Math.min(iy2, yStart + ih * 0.22);
      volumes.push(makeBox(ix1 + iw * 0.04, yStart, ix2 - iw * 0.04, yEnd, 0, i === 2 ? Number((h * 1.1).toFixed(1)) : h, i === 1 ? podiumCol : primaryCol, p.parcel_id, schemeKey, `板楼${i + 1}`));
    }
  } else {
    // perimeter_block: L-shaped anchor + corner accent block
    const stories = Math.max(2, Math.round(targetFar / 0.34));
    const h1 = Number((stories * floorH).toFixed(1));
    const h2 = Number((Math.max(2, Math.round(stories * 0.72)) * floorH).toFixed(1));
    volumes.push(makeBox(ix1, iy2 - ih * 0.32, ix2, iy2, 0, h1, primaryCol, p.parcel_id, schemeKey, "北向主楼"));
    volumes.push(makeBox(ix1, iy1, ix1 + iw * 0.32, iy2 - ih * 0.32, 0, h2, podiumCol, p.parcel_id, schemeKey, "西向连廊"));
    volumes.push(makeBox(ix1 + iw * 0.56, iy1 + ih * 0.06, ix2 - iw * 0.04, iy1 + ih * 0.44, 0, h2, primaryCol, p.parcel_id, schemeKey, "角部独栋"));
  }

  let footprintSqm = 0;
  let totalGfaSqm = 0;
  let maxHeightM = 0;

  for (const v of volumes) {
    const area = turf.area(v);
    const base = v.properties.base_m || 0;
    const top = v.properties.height_m || 0;
    const volStories = Math.max(1, Math.round((top - base) / floorH));
    if (base === 0) footprintSqm += area;
    totalGfaSqm += area * volStories;
    if (top > maxHeightM) maxHeightM = top;
  }

  const siteArea = p.site_area_sqm || Math.round(turf.area(parcelFeature));
  const actualFar = Number((totalGfaSqm / siteArea).toFixed(2));
  const bcrPct = Number(Math.min(72, (footprintSqm / siteArea) * 100).toFixed(1));
  const greenPct = Number(Math.max(12, 100 - bcrPct - 18).toFixed(1));

  // Feasibility economics (Giraffe / Delve style)
  const econ = LAND_USE_ECONOMICS[p.land_use] || LAND_USE_ECONOMICS["商业"];
  const nlaSqm = Math.round(totalGfaSqm * econ.efficiency);
  const parkingSpaces = Math.round((totalGfaSqm / 100) * econ.parkingPer100);
  const capexMillion = Number(((totalGfaSqm * econ.costPerSqm) / 1e8).toFixed(2)); // 亿元
  const gdvMillion = Number(((nlaSqm * econ.valuePerSqm) / 1e8).toFixed(2)); // 亿元

  // Nearest transit distance for TOD score
  let minTransitM = 850;
  if (transitNodes.length > 0) {
    const centerPt = turf.centerOfMass(parcelFeature);
    minTransitM = Math.round(
      Math.min(...transitNodes.map((t) => turf.distance(centerPt, t, { units: "meters" })))
    );
  }

  const warnings = [];
  if (actualFar > p.max_far) warnings.push(`容积率超限 (${actualFar} > ${p.max_far})`);
  if (maxHeightM > p.max_height_m) warnings.push(`超控高 (${maxHeightM}m > ${p.max_height_m}m)`);

  // 4D Spatial Score (0-100)
  const complianceScore = warnings.length === 0 ? 100 : Math.max(35, 100 - warnings.length * 32);
  const daylightScore = Math.max(
    45,
    Math.min(98, Math.round(96 - (maxHeightM / 3.2) - (bcrPct - 25) * 0.45 - (solar.shadowLenFactor - 1) * 5))
  );
  const todScore = Math.max(40, Math.min(98, Math.round(100 - (minTransitM / 1200) * 55)));
  const econScore = Math.max(50, Math.min(98, Math.round(62 + (gdvMillion / Math.max(0.1, capexMillion)) * 7.5)));
  const overallScore = Math.round(
    complianceScore * 0.30 + daylightScore * 0.25 + todScore * 0.20 + econScore * 0.25
  );

  return {
    schemeKey,
    typology,
    typologyLabel: TYPOLOGY_LABELS[typology] || typology,
    setbackM,
    targetFar,
    actualFar,
    bcrPct,
    greenPct,
    gfaSqm: Math.round(totalGfaSqm),
    nlaSqm,
    parkingSpaces,
    capexMillion,
    gdvMillion,
    minTransitM,
    maxHeightM,
    compliant: warnings.length === 0,
    warnings,
    scores: { overall: overallScore, compliance: complianceScore, daylight: daylightScore, tod: todScore, econ: econScore },
    features: volumes,
  };
}

export function generateMarkdownBrief(state) {
  const lines = [
    `# 上海徐汇漕河泾街区 · AI 城市空间分析与可行性简报`,
    ``,
    `- **研究区域**：${state.metadata?.study_area || "上海徐汇漕河泾 / 虹梅路片区"}`,
    `- **日照模拟工况**：${state.solar.season} ${state.solar.hour}:00（太阳高度角 ${state.solar.altitudeDeg}°，方位角 ${state.solar.azimuthDeg}°）`,
    `- **当前高亮地块**：${state.highlightedIds.length} / ${state.parcels.length}`,
  ];

  if (state.proposalBundle) {
    const { parcel, schemeA, schemeB, active } = state.proposalBundle;
    const p = parcel.properties;
    lines.push(
      ``,
      `## 一、3D 建筑体块与开发可行性对比（${p.parcel_id} · ${p.name}）`,
      `- **用地性质**：${p.land_use} ｜ **面积**：${p.site_area_sqm} ㎡ ｜ **控规上限**：FAR ≤ ${p.max_far}，限高 ≤ ${p.max_height_m}m`,
      ``,
      `| 核心维度 | 方案 A（${schemeA.typologyLabel}） | 方案 B（${schemeB.typologyLabel}） |`,
      `| :--- | :--- | :--- |`,
      `| 核算容积率 (FAR) | ${schemeA.actualFar} | ${schemeB.actualFar} |`,
      `| 总建面 / 可租售 (GFA/NLA) | ${schemeA.gfaSqm.toLocaleString()} / ${schemeA.nlaSqm.toLocaleString()} ㎡ | ${schemeB.gfaSqm.toLocaleString()} / ${schemeB.nlaSqm.toLocaleString()} ㎡ |`,
      `| 建筑密度 / 绿地率 | ${schemeA.bcrPct}% / ${schemeA.greenPct}% | ${schemeB.bcrPct}% / ${schemeB.greenPct}% |`,
      `| 最高建筑高度 | ${schemeA.maxHeightM} m | ${schemeB.maxHeightM} m |`,
      `| 配建车位 | ${schemeA.parkingSpaces} 个 | ${schemeB.parkingSpaces} 个 |`,
      `| 预估建安 / 货值 | ¥${schemeA.capexMillion} 亿 / ¥${schemeA.gdvMillion} 亿 | ¥${schemeB.capexMillion} 亿 / ¥${schemeB.gdvMillion} 亿 |`,
      `| 综合空间评分（满分100） | **${schemeA.scores.overall}**（日照 ${schemeA.scores.daylight} / TOD ${schemeA.scores.tod}） | **${schemeB.scores.overall}**（日照 ${schemeB.scores.daylight} / TOD ${schemeB.scores.tod}） |`,
      `| 控规合规状态 | ${schemeA.compliant ? "合规" : schemeA.warnings.join("；")} | ${schemeB.compliant ? "合规" : schemeB.warnings.join("；")} |`
    );
  }
  lines.push(``, `> 注：由 Mini-City Copilot v1.2 前端 Turf.js 确定性空间与日照引擎实时计算生成。`);
  return lines.join("\n");
}
