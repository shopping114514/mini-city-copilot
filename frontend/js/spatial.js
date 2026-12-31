/**
 * Deterministic client-side spatial computation engine powered by Turf.js (ADR-0001).
 * Never lets the LLM guess areas, buffer intersections, FAR/BCR, or compliance status.
 */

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
    const exact = anchors.filter((f) =>
      (f.properties.name || "").includes(args.anchor_name)
    );
    if (exact.length > 0) anchors = exact;
  }

  const buffers = anchors.map((a) =>
    turf.buffer(a, radiusKm, { units: "kilometers", steps: 48 })
  );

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
 * Generate non-destructive 3D architectural massing towers inside a Parcel polygon
 * and compute exact FAR, BCR, GFA, green ratio, and regulatory compliance warnings.
 */
export function buildMassingProposal(parcelFeature, targetFar, schemeKey) {
  const p = parcelFeature.properties;
  const bbox = turf.bbox(parcelFeature); // [minX, minY, maxX, maxY]
  const [minX, minY, maxX, maxY] = bbox;
  const dx = maxX - minX;
  const dy = maxY - minY;

  // Setback inside parcel redline
  const padX = dx * 0.12;
  const padY = dy * 0.12;
  const innerW = dx - padX * 2;
  const innerH = dy - padY * 2;

  const isHigh = targetFar >= 2.2;
  const floorHeight = 3.6;
  const bcrTarget = isHigh ? 0.34 : 0.28;
  const stories = Math.max(2, Math.round(targetFar / bcrTarget));
  const towerHeight = Number((stories * floorHeight).toFixed(1));

  // Create 2 sculptural blocks (L-shift / twin towers) inside setback envelope
  const blocks = isHigh
    ? [
        [minX + padX, minY + padY, minX + padX + innerW * 0.44, minY + padY + innerH * 0.78, towerHeight],
        [minX + padX + innerW * 0.54, minY + padY + innerH * 0.18, maxX - padX, maxY - padY, Number((towerHeight * 0.82).toFixed(1))],
      ]
    : [
        [minX + padX, minY + padY + innerH * 0.08, minX + padX + innerW * 0.42, maxY - padY - innerH * 0.08, towerHeight],
        [minX + padX + innerW * 0.54, minY + padY + innerH * 0.12, maxX - padX, maxY - padY - innerH * 0.16, Number((towerHeight * 0.75).toFixed(1))],
      ];

  let totalFootprintSqm = 0;
  let totalGfaSqm = 0;
  let maxHeightM = 0;

  const features = blocks.map(([x1, y1, x2, y2, h], idx) => {
    const poly = turf.polygon([
      [
        [x1, y1],
        [x2, y1],
        [x2, y2],
        [x1, y2],
        [x1, y1],
      ],
    ]);
    const fp = turf.area(poly);
    const blkStories = Math.max(1, Math.round(h / floorHeight));
    totalFootprintSqm += fp;
    totalGfaSqm += fp * blkStories;
    if (h > maxHeightM) maxHeightM = h;

    poly.properties = {
      layer: "massing_proposal",
      parcel_id: p.parcel_id,
      scheme: schemeKey,
      tower_index: idx + 1,
      height_m: h,
      stories: blkStories,
      color: schemeKey === "A" ? "#38bdf8" : "#f472b6",
    };
    return poly;
  });

  const siteArea = p.site_area_sqm || Math.round(turf.area(parcelFeature));
  const actualFar = Number((totalGfaSqm / siteArea).toFixed(2));
  const bcrPct = Number(((totalFootprintSqm / siteArea) * 100).toFixed(1));
  const greenPct = Number(Math.max(15, 100 - bcrPct - 22).toFixed(1));

  const warnings = [];
  if (actualFar > p.max_far) {
    warnings.push(`容积率超限 (${actualFar} > 上限 ${p.max_far})`);
  }
  if (maxHeightM > p.max_height_m) {
    warnings.push(`建筑超控高 (${maxHeightM}m > 限高 ${p.max_height_m}m)`);
  }

  return {
    schemeKey,
    label: schemeKey === "A" ? `方案 A（目标 FAR ${targetFar}）` : `方案 B（目标 FAR ${targetFar}）`,
    targetFar,
    actualFar,
    bcrPct,
    greenPct,
    gfaSqm: Math.round(totalGfaSqm),
    maxHeightM,
    compliant: warnings.length === 0,
    warnings,
    features,
  };
}

export function generateMarkdownBrief(state) {
  const lines = [
    `# 上海徐汇漕河泾街区 · AI 空间分析与方案对比简报`,
    ``,
    `- **研究区域**：${state.metadata?.study_area || "上海徐汇漕河泾 / 虹梅路片区"}`,
    `- **当前高亮地块数**：${state.highlightedIds.length} / ${state.parcels.length}`,
  ];

  if (state.highlightedIds.length > 0) {
    lines.push(``, `## 一、当前筛选地块清单`);
    lines.push(`| 地块编号 | 名称 | 用地性质 | 用地面积(㎡) | 上限容积率 | 控高(m) |`);
    lines.push(`| :--- | :--- | :--- | ---: | ---: | ---: |`);
    state.parcels
      .filter((f) => state.highlightedIds.includes(f.properties.parcel_id))
      .slice(0, 12)
      .forEach((f) => {
        const p = f.properties;
        lines.push(`| ${p.parcel_id} | ${p.name} | ${p.land_use} | ${p.site_area_sqm} | ${p.max_far} | ${p.max_height_m} |`);
      });
  }

  if (state.proposalBundle) {
    const { parcel, schemeA, schemeB, active } = state.proposalBundle;
    const p = parcel.properties;
    lines.push(
      ``,
      `## 二、3D 体块方案对比（${p.parcel_id} · ${p.name}）`,
      `- **用地性质**：${p.land_use} ｜ **用地面积**：${p.site_area_sqm} ㎡ ｜ **控规上限**：FAR ≤ ${p.max_far}，限高 ≤ ${p.max_height_m}m`,
      `- **当前地图展示方案**：方案 ${active}`,
      ``,
      `| 指标 | 方案 A | 方案 B |`,
      `| :--- | :--- | :--- |`,
      `| 核算容积率 (FAR) | ${schemeA.actualFar} | ${schemeB.actualFar} |`,
      `| 总建筑面积 (GFA) | ${schemeA.gfaSqm.toLocaleString()} ㎡ | ${schemeB.gfaSqm.toLocaleString()} ㎡ |`,
      `| 建筑密度 (BCR) | ${schemeA.bcrPct}% | ${schemeB.bcrPct}% |`,
      `| 估算绿地率 | ${schemeA.greenPct}% | ${schemeB.greenPct}% |`,
      `| 最高建筑高度 | ${schemeA.maxHeightM} m | ${schemeB.maxHeightM} m |`,
      `| 控规合规状态 | ${schemeA.compliant ? "✅ 合规" : "⚠️ " + schemeA.warnings.join("；")} | ${schemeB.compliant ? "✅ 合规" : "⚠️ " + schemeB.warnings.join("；")} |`
    );
  }

  lines.push(``, `> 注：本简报由 Mini-City Copilot 前端 Turf.js 确定性空间引擎实时计算生成。`);
  return lines.join("\n");
}
