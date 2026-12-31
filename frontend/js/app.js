import {
  bufferQuery,
  buildMassingProposal,
  buildShadowPolygons,
  computeSolarPosition,
  filterParcels,
  generateMarkdownBrief,
} from "./spatial.js";

const LAND_USE_COLORS_MAP = {
  商业: "#d97706",
  科研办公: "#2563eb",
  商住混合: "#db2777",
  住宅: "#7c3aed",
  公园绿地: "#059669",
};

const LAND_USE_COLORS = [
  "match",
  ["get", "land_use"],
  "商业", "#d97706",
  "科研办公", "#2563eb",
  "商住混合", "#db2777",
  "住宅", "#7c3aed",
  "公园绿地", "#059669",
  "#71717a",
];

const MAP_PALETTE = {
  light: { bg: "#f3f4f6", green: "#bbf7d0", road: "#cbd5e1", bldg: "#cbd5e1", outline: "#71717a", shadow: "#18181b" },
  dark: { bg: "#09090b", green: "#065f46", road: "#27272a", bldg: "#3f3f46", outline: "#a1a1aa", shadow: "#000000" },
};

const CHECK_SVG = '<svg class="icon icon-sm" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>';

const state = {
  theme: "light",
  toolMode: "select", // select | measure
  measurePts: [],
  is3D: true,
  solar: computeSolarPosition(14, "winter"),
  dataset: null,
  metadata: null,
  parcels: [],
  transitNodes: [],
  existingBuildings: [],
  highlightedIds: [],
  selectedParcelId: null,
  bufferGeoJSON: { type: "FeatureCollection", features: [] },
  proposalBundle: null,
  layerVisibility: {
    existing_building: true,
    parcel: true,
    road: true,
    green_space: true,
    transit_node: true,
    massing_proposal: true,
    sun_shadow: true,
  },
  parcelOpacity: 0.55,
  undoStack: [],
};

let map;

function showToast(message) {
  const region = document.getElementById("toast-region");
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `${CHECK_SVG}<span>${message}</span>`;
  region.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 240);
  }, 2200);
}

function cloneSnapshot() {
  return {
    highlightedIds: [...state.highlightedIds],
    selectedParcelId: state.selectedParcelId,
    bufferGeoJSON: JSON.parse(JSON.stringify(state.bufferGeoJSON)),
    proposalBundle: state.proposalBundle ? JSON.parse(JSON.stringify(state.proposalBundle)) : null,
    layerVisibility: { ...state.layerVisibility },
    parcelOpacity: state.parcelOpacity,
    solar: { ...state.solar },
  };
}

function pushUndo() {
  state.undoStack.push(cloneSnapshot());
  if (state.undoStack.length > 25) state.undoStack.shift();
  document.getElementById("undo-count").textContent = state.undoStack.length;
  document.getElementById("btn-undo").disabled = state.undoStack.length === 0;
}

function renderLandUseBar() {
  const targetParcels =
    state.highlightedIds.length > 0
      ? state.parcels.filter((f) => state.highlightedIds.includes(f.properties.parcel_id))
      : state.parcels;
  const totals = {};
  let sum = 0;
  for (const f of targetParcels) {
    const lu = f.properties.land_use;
    const a = f.properties.site_area_sqm || 0;
    totals[lu] = (totals[lu] || 0) + a;
    sum += a;
  }
  document.getElementById("area-total-meta").textContent = `${(sum / 10000).toFixed(1)} 万㎡`;
  const bar = document.getElementById("landuse-bar");
  bar.innerHTML = Object.entries(LAND_USE_COLORS_MAP)
    .map(([lu, color]) => {
      const pct = sum > 0 ? ((totals[lu] || 0) / sum) * 100 : 0;
      return pct > 0
        ? `<div class="stacked-seg" style="width:${pct.toFixed(1)}%;background:${color}" title="${lu}: ${pct.toFixed(1)}%"></div>`
        : "";
    })
    .join("");
}

function updateShadowsAndLight() {
  if (!map || !map.isStyleLoaded()) return;
  const activeMassing = state.proposalBundle
    ? state.proposalBundle.active === "A"
      ? state.proposalBundle.schemeA.features
      : state.proposalBundle.schemeB.features
    : [];
  const shadowSources = [...activeMassing, ...state.existingBuildings.slice(0, 70)];
  const shadows = buildShadowPolygons(shadowSources, state.solar);
  map.getSource("sun-shadows").setData(shadows);
  map.setLight({
    anchor: "map",
    color: "#ffffff",
    intensity: 0.48,
    position: [1.5, state.solar.azimuthDeg, Math.max(15, 90 - state.solar.altitudeDeg)],
  });
  document.getElementById("sun-season").value = state.solar.season;
  document.getElementById("sun-hour").value = state.solar.hour;
  document.getElementById("sun-readout").textContent = `${String(Math.round(state.solar.hour)).padStart(2, "0")}:00`;
}

function syncMapTheme() {
  if (!map || !map.isStyleLoaded()) return;
  const p = MAP_PALETTE[state.theme];
  map.setPaintProperty("bg", "background-color", p.bg);
  map.setPaintProperty("greens-fill", "fill-color", p.green);
  map.setPaintProperty("roads-line", "line-color", p.road);
  map.setPaintProperty("existing-buildings-3d", "fill-extrusion-color", p.bldg);
  map.setPaintProperty("parcels-outline", "line-color", p.outline);
  map.setPaintProperty("sun-shadows-fill", "fill-color", p.shadow);
}

function applyStateToMap() {
  if (!map || !map.isStyleLoaded()) return;

  map.getSource("highlighted-parcels").setData({
    type: "FeatureCollection",
    features: state.parcels.filter((f) => state.highlightedIds.includes(f.properties.parcel_id)),
  });
  map.getSource("buffer-rings").setData(state.bufferGeoJSON);

  const massingFeatures = state.proposalBundle
    ? state.proposalBundle.active === "A"
      ? state.proposalBundle.schemeA.features
      : state.proposalBundle.schemeB.features
    : [];
  map.getSource("massing-proposals").setData({ type: "FeatureCollection", features: massingFeatures });

  const mapLayerGroups = {
    existing_building: ["existing-buildings-3d"],
    parcel: ["parcels-fill", "parcels-outline", "highlighted-fill", "highlighted-outline"],
    road: ["roads-line"],
    green_space: ["greens-fill"],
    transit_node: ["transit-circle"],
    massing_proposal: ["massing-3d"],
    sun_shadow: ["sun-shadows-fill"],
  };
  for (const [key, ids] of Object.entries(mapLayerGroups)) {
    const vis = state.layerVisibility[key] ? "visible" : "none";
    ids.forEach((id) => { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis); });
    const cb = document.querySelector(`input[data-layer="${key}"]`);
    if (cb) cb.checked = state.layerVisibility[key];
  }
  map.setPaintProperty("parcels-fill", "fill-opacity", state.parcelOpacity);
  document.getElementById("parcel-opacity").value = Math.round(state.parcelOpacity * 100);
  document.getElementById("parcel-opacity-val").textContent = `${Math.round(state.parcelOpacity * 100)}%`;

  const fhud = document.getElementById("filter-hud");
  if (state.highlightedIds.length > 0) {
    fhud.textContent = `已高亮 ${state.highlightedIds.length} 个地块：${state.highlightedIds.slice(0, 6).join(", ")}${state.highlightedIds.length > 6 ? " ..." : ""}`;
    fhud.classList.remove("hidden");
  } else {
    fhud.classList.add("hidden");
  }

  updateShadowsAndLight();
  renderLandUseBar();
  renderParcelHUD();
  renderComparisonCard();
}

function renderParcelHUD() {
  const hud = document.getElementById("parcel-hud");
  const parcel = state.parcels.find((f) => f.properties.parcel_id === state.selectedParcelId);
  if (!parcel) { hud.classList.add("hidden"); return; }
  const p = parcel.properties;
  hud.innerHTML = `
    <div class="pi-title">${p.parcel_id} · ${p.name}</div>
    <div class="pi-row"><span>用地性质</span><strong>${p.land_use}</strong></div>
    <div class="pi-row"><span>用地面积</span><strong>${p.site_area_sqm.toLocaleString()} ㎡</strong></div>
    <div class="pi-row"><span>控规上限</span><strong>FAR ≤ ${p.max_far} ｜ 限高 ${p.max_height_m}m</strong></div>
  `;
  hud.classList.remove("hidden");
}

function renderComparisonCard() {
  const card = document.getElementById("comparison-card");
  if (!state.proposalBundle) { card.classList.add("hidden"); return; }
  const { parcel, schemeA, schemeB, active } = state.proposalBundle;
  const p = parcel.properties;
  const cur = active === "A" ? schemeA : schemeB;

  const sb = (label, val) => `
    <div class="sb-item">
      <div class="sb-head"><span>${label}</span><strong>${val}</strong></div>
      <div class="sb-track"><div class="sb-fill" style="width:${val}%"></div></div>
    </div>
  `;

  card.innerHTML = `
    <div class="comp-head">
      <h3>${p.parcel_id} 方案与可行性（${p.land_use}）</h3>
      <div class="segmented" role="tablist">
        <button class="scheme-tab ${active === "A" ? "active" : ""}" type="button" data-scheme="A">方案 A</button>
        <button class="scheme-tab ${active === "B" ? "active" : ""}" type="button" data-scheme="B">方案 B</button>
      </div>
    </div>

    <div class="param-bar">
      <div class="param-field">
        <label>当前方案形态 (${active})</label>
        <select id="live-typology">
          <option value="courtyard" ${cur.typology === "courtyard" ? "selected" : ""}>围合庭院</option>
          <option value="podium_tower" ${cur.typology === "podium_tower" ? "selected" : ""}>裙房双塔</option>
          <option value="slab_rows" ${cur.typology === "slab_rows" ? "selected" : ""}>行列板楼</option>
          <option value="perimeter_block" ${cur.typology === "perimeter_block" ? "selected" : ""}>周边街区</option>
        </select>
      </div>
      <div class="param-field">
        <div class="param-field-row"><label>目标容积率</label><strong class="tabular" id="live-far-val">${cur.targetFar}</strong></div>
        <input id="live-far" type="range" min="1.0" max="4.5" step="0.1" value="${cur.targetFar}" />
      </div>
    </div>

    <div class="score-strip">
      <div class="score-big">
        <div class="score-num">${cur.scores.overall}</div>
        <div class="score-lbl">方案 ${active} 综合分</div>
      </div>
      <div class="score-bars">
        ${sb("控规合规", cur.scores.compliance)}
        ${sb("日照采光", cur.scores.daylight)}
        ${sb("TOD 可达", cur.scores.tod)}
        ${sb("经济收益", cur.scores.econ)}
      </div>
    </div>

    <table class="comp-table">
      <thead><tr><th>核心指标</th><th>A (${schemeA.typologyLabel})</th><th>B (${schemeB.typologyLabel})</th></tr></thead>
      <tbody>
        <tr><td>容积率 (FAR)</td><td class="${active === "A" ? "col-active" : ""}">${schemeA.actualFar}</td><td class="${active === "B" ? "col-active" : ""}">${schemeB.actualFar}</td></tr>
        <tr><td>总建面 / 可租售</td><td class="${active === "A" ? "col-active" : ""}">${(schemeA.gfaSqm / 1000).toFixed(1)}k / ${(schemeA.nlaSqm / 1000).toFixed(1)}k㎡</td><td class="${active === "B" ? "col-active" : ""}">${(schemeB.gfaSqm / 1000).toFixed(1)}k / ${(schemeB.nlaSqm / 1000).toFixed(1)}k㎡</td></tr>
        <tr><td>建筑密度 / 限高</td><td class="${active === "A" ? "col-active" : ""}">${schemeA.bcrPct}% / ${schemeA.maxHeightM}m</td><td class="${active === "B" ? "col-active" : ""}">${schemeB.bcrPct}% / ${schemeB.maxHeightM}m</td></tr>
        <tr><td>配建车位</td><td class="${active === "A" ? "col-active" : ""}">${schemeA.parkingSpaces} 个</td><td class="${active === "B" ? "col-active" : ""}">${schemeB.parkingSpaces} 个</td></tr>
        <tr><td>建安 / 预估货值</td><td class="${active === "A" ? "col-active" : ""}">¥${schemeA.capexMillion}亿 / ¥${schemeA.gdvMillion}亿</td><td class="${active === "B" ? "col-active" : ""}">¥${schemeB.capexMillion}亿 / ¥${schemeB.gdvMillion}亿</td></tr>
        <tr><td>控规校验</td>
          <td class="${active === "A" ? "col-active" : ""}">${schemeA.compliant ? '<span class="status-ok">合规</span>' : `<span class="status-warn">${schemeA.warnings.join("；")}</span>`}</td>
          <td class="${active === "B" ? "col-active" : ""}">${schemeB.compliant ? '<span class="status-ok">合规</span>' : `<span class="status-warn">${schemeB.warnings.join("；")}</span>`}</td>
        </tr>
      </tbody>
    </table>
  `;
  card.classList.remove("hidden");

  card.querySelectorAll(".scheme-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.proposalBundle.active = btn.dataset.scheme;
      applyStateToMap();
      showToast(`已切换至方案 ${btn.dataset.scheme}`);
    });
  });

  const rebuildActive = (newTypo, newFar) => {
    const key = state.proposalBundle.active;
    const rebuilt = buildMassingProposal(
      state.proposalBundle.parcel,
      newFar,
      key,
      newTypo,
      8,
      state.transitNodes,
      state.solar
    );
    if (key === "A") state.proposalBundle.schemeA = rebuilt;
    else state.proposalBundle.schemeB = rebuilt;
    applyStateToMap();
  };

  document.getElementById("live-typology").addEventListener("change", (e) => {
    rebuildActive(e.target.value, cur.targetFar);
    showToast(`方案 ${active} 已切换为「${e.target.options[e.target.selectedIndex].text}」`);
  });

  document.getElementById("live-far").addEventListener("input", (e) => {
    rebuildActive(cur.typology, Number(e.target.value));
  });
}

function focusFeatures(features) {
  if (!features || features.length === 0) return;
  const [minX, minY, maxX, maxY] = turf.bbox({ type: "FeatureCollection", features });
  map.fitBounds([[minX, minY], [maxX, maxY]], { padding: 95, pitch: state.is3D ? 54 : 0, duration: 700, maxZoom: 16.6 });
}

function executeToolCalls(toolCalls) {
  if (!toolCalls || toolCalls.length === 0) return;
  const skipUndo = toolCalls.every((tc) => tc.name === "undo_action" || tc.name === "export_brief");
  if (!skipUndo) pushUndo();

  for (const tc of toolCalls) {
    const args = tc.arguments || {};
    if (tc.name === "filter_parcels") {
      const matched = filterParcels(state.parcels, args);
      state.highlightedIds = matched.map((f) => f.properties.parcel_id);
      state.bufferGeoJSON = { type: "FeatureCollection", features: [] };
      if (matched.length > 0) {
        state.selectedParcelId = matched[0].properties.parcel_id;
        focusFeatures(matched);
      }
    } else if (tc.name === "buffer_query") {
      const res = bufferQuery(state.dataset, args);
      state.highlightedIds = res.matchedParcels.map((f) => f.properties.parcel_id);
      state.bufferGeoJSON = res.bufferCollection;
      if (res.matchedParcels.length > 0) {
        state.selectedParcelId = res.matchedParcels[0].properties.parcel_id;
        focusFeatures(res.matchedParcels);
      }
    } else if (tc.name === "toggle_layer") {
      if (args.layer in state.layerVisibility) state.layerVisibility[args.layer] = Boolean(args.visible);
      if (args.layer === "parcel" && typeof args.opacity === "number") state.parcelOpacity = args.opacity;
    } else if (tc.name === "generate_massing" || tc.name === "spatial_score") {
      const target =
        state.parcels.find((f) => f.properties.parcel_id === args.parcel_id) ||
        state.parcels.find((f) => f.properties.parcel_id === state.selectedParcelId) ||
        state.parcels[0];
      if (target) {
        state.selectedParcelId = target.properties.parcel_id;
        if (!state.highlightedIds.includes(target.properties.parcel_id)) state.highlightedIds = [target.properties.parcel_id];
        const schemeA = buildMassingProposal(target, args.far_a || 1.6, "A", args.typology_a || "courtyard", args.setback_m || 8, state.transitNodes, state.solar);
        const schemeB = buildMassingProposal(target, args.far_b || 2.8, "B", args.typology_b || "podium_tower", args.setback_m || 8, state.transitNodes, state.solar);
        state.proposalBundle = { parcel: target, schemeA, schemeB, active: args.active_scheme || "B" };
        state.layerVisibility.massing_proposal = true;
        focusFeatures([target]);
      }
    } else if (tc.name === "simulate_sunlight") {
      state.solar = computeSolarPosition(args.hour || 14, args.season || "winter");
      state.layerVisibility.sun_shadow = args.show_shadows !== false;
      if (state.proposalBundle) {
        // Recompute daylight scores under new solar condition
        const p = state.proposalBundle.parcel;
        state.proposalBundle.schemeA = buildMassingProposal(p, state.proposalBundle.schemeA.targetFar, "A", state.proposalBundle.schemeA.typology, 8, state.transitNodes, state.solar);
        state.proposalBundle.schemeB = buildMassingProposal(p, state.proposalBundle.schemeB.targetFar, "B", state.proposalBundle.schemeB.typology, 8, state.transitNodes, state.solar);
      }
    } else if (tc.name === "undo_action") {
      performUndo();
      return;
    } else if (tc.name === "export_brief") {
      document.getElementById("brief-text").value = generateMarkdownBrief(state);
      document.getElementById("brief-modal").classList.remove("hidden");
    }
  }
  applyStateToMap();
}

function performUndo() {
  if (state.undoStack.length === 0) return;
  Object.assign(state, state.undoStack.pop());
  document.getElementById("undo-count").textContent = state.undoStack.length;
  document.getElementById("btn-undo").disabled = state.undoStack.length === 0;
  applyStateToMap();
  showToast("已恢复至上一步地图快照");
}

function appendMessage(role, respOrText) {
  const log = document.getElementById("chat-log");
  const div = document.createElement("div");
  if (role === "user") {
    div.className = "msg msg-user";
    div.textContent = respOrText;
  } else {
    const resp = respOrText;
    div.className = `msg msg-assistant ${resp.status === "REJECT_DOMAIN" ? "msg-reject" : ""}`;
    let html = `<div class="msg-text">${resp.reply}</div>`;
    if (resp.tool_calls?.length) {
      html += `<div class="tool-tags">${resp.tool_calls.map((tc) => `<span class="tool-tag">${tc.name}(${JSON.stringify(tc.arguments)})</span>`).join("")}</div>`;
    }
    if (resp.assumptions?.length) html += `<div class="assumption-box">${resp.assumptions.join("；")}</div>`;
    if (resp.override_chips?.length) {
      html += `<div class="override-row">${resp.override_chips.map((c) => `<button class="override-chip" type="button" data-prompt="${c.prompt}">${c.label}</button>`).join("")}</div>`;
    }
    div.innerHTML = html;
    div.querySelectorAll(".override-chip").forEach((b) => b.addEventListener("click", () => sendPrompt(b.dataset.prompt)));
  }
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

async function sendPrompt(text) {
  const msg = text.trim();
  if (!msg) return;
  appendMessage("user", msg);
  try {
    const r = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: msg, selected_parcel_id: state.selectedParcelId, active_mode: "auto" }),
    });
    const data = await r.json();
    document.getElementById("engine-badge").textContent = data.engine === "openai_compatible" ? "LLM API" : "离线确定性引擎";
    appendMessage("assistant", data);
    if (data.status === "EXECUTE") executeToolCalls(data.tool_calls);
  } catch (err) {
    appendMessage("assistant", { status: "REJECT_DOMAIN", reply: `请求后端失败：${err.message}`, tool_calls: [] });
  }
}

async function init() {
  const res = await fetch("/api/dataset");
  state.dataset = await res.json();
  state.metadata = state.dataset.metadata;
  state.parcels = state.dataset.features.filter((f) => f.properties.layer === "parcel");
  state.transitNodes = state.dataset.features.filter((f) => f.properties.layer === "transit_node");
  state.existingBuildings = state.dataset.features.filter((f) => f.properties.layer === "existing_building");

  document.getElementById("dataset-badge").innerHTML =
    `<span class="status-dot" aria-hidden="true"></span><span>OSM 真实快照 · ${state.existingBuildings.length} 栋建筑 · ${state.parcels.length} 地块</span>`;

  const byLayer = (name) => ({
    type: "FeatureCollection",
    features: state.dataset.features.filter((f) => f.properties.layer === name),
  });

  const pal = MAP_PALETTE[state.theme];
  const initialShadows = buildShadowPolygons(state.existingBuildings.slice(0, 70), state.solar);

  map = new maplibregl.Map({
    container: "map",
    center: state.metadata.center || [121.3996, 31.1686],
    zoom: 15.35,
    pitch: 54,
    bearing: -18,
    preserveDrawingBuffer: true,
    style: {
      version: 8,
      light: { anchor: "map", color: "#ffffff", intensity: 0.48, position: [1.5, state.solar.azimuthDeg, 90 - state.solar.altitudeDeg] },
      sources: {
        greens: { type: "geojson", data: byLayer("green_space") },
        roads: { type: "geojson", data: byLayer("road") },
        parcels: { type: "geojson", data: byLayer("parcel") },
        "highlighted-parcels": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
        "buffer-rings": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
        "sun-shadows": { type: "geojson", data: initialShadows },
        "existing-buildings": { type: "geojson", data: byLayer("existing_building") },
        "massing-proposals": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
        "transit-nodes": { type: "geojson", data: byLayer("transit_node") },
        "measure-line": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": pal.bg } },
        { id: "greens-fill", type: "fill", source: "greens", paint: { "fill-color": pal.green, "fill-opacity": 0.72 } },
        { id: "roads-line", type: "line", source: "roads", paint: { "line-color": pal.road, "line-width": 2.2 } },
        { id: "buffer-fill", type: "fill", source: "buffer-rings", paint: { "fill-color": "#1d4ed8", "fill-opacity": 0.08 } },
        { id: "buffer-line", type: "line", source: "buffer-rings", paint: { "line-color": "#1d4ed8", "line-width": 2, "line-dasharray": [3, 2] } },
        { id: "parcels-fill", type: "fill", source: "parcels", paint: { "fill-color": LAND_USE_COLORS, "fill-opacity": state.parcelOpacity } },
        { id: "parcels-outline", type: "line", source: "parcels", paint: { "line-color": pal.outline, "line-width": 1.1, "line-opacity": 0.7 } },
        { id: "highlighted-fill", type: "fill", source: "highlighted-parcels", paint: { "fill-color": "#facc15", "fill-opacity": 0.42 } },
        { id: "highlighted-outline", type: "line", source: "highlighted-parcels", paint: { "line-color": "#ca8a04", "line-width": 2.8 } },
        { id: "sun-shadows-fill", type: "fill", source: "sun-shadows", paint: { "fill-color": pal.shadow, "fill-opacity": 0.16 } },
        { id: "existing-buildings-3d", type: "fill-extrusion", source: "existing-buildings", paint: { "fill-extrusion-color": pal.bldg, "fill-extrusion-height": ["get", "height_m"], "fill-extrusion-opacity": 0.85 } },
        { id: "massing-3d", type: "fill-extrusion", source: "massing-proposals", paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-base": ["coalesce", ["get", "base_m"], 0], "fill-extrusion-height": ["get", "height_m"], "fill-extrusion-opacity": 0.94 } },
        { id: "transit-circle", type: "circle", source: "transit-nodes", paint: { "circle-radius": 6.5, "circle-color": "#dc2626", "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } },
        { id: "measure-stroke", type: "line", source: "measure-line", paint: { "line-color": "#1d4ed8", "line-width": 3, "line-dasharray": [2, 2] } },
      ],
    },
  });

  map.addControl(new maplibregl.NavigationControl(), "top-right");
  renderLandUseBar();

  map.on("load", () => {
    map.on("click", (e) => {
      if (state.toolMode === "measure") {
        state.measurePts.push([e.lngLat.lng, e.lngLat.lat]);
        if (state.measurePts.length > 2) state.measurePts = [[e.lngLat.lng, e.lngLat.lat]];
        const mhud = document.getElementById("measure-hud");
        if (state.measurePts.length === 2) {
          const line = turf.lineString(state.measurePts);
          const distM = Math.round(turf.length(line, { units: "meters" }));
          map.getSource("measure-line").setData({ type: "FeatureCollection", features: [line] });
          mhud.textContent = `两点测距：${distM} m（步行约 ${Math.max(1, Math.round(distM / 75))} 分钟）`;
          mhud.classList.remove("hidden");
        } else {
          map.getSource("measure-line").setData({ type: "FeatureCollection", features: [] });
          mhud.textContent = "已选起点，请点击地图上第二个点...";
          mhud.classList.remove("hidden");
        }
        return;
      }
      const hits = map.queryRenderedFeatures(e.point, { layers: ["parcels-fill"] });
      if (hits.length > 0) {
        state.selectedParcelId = hits[0].properties.parcel_id;
        renderParcelHUD();
      }
    });
    map.on("mouseenter", "parcels-fill", () => { if (state.toolMode === "select") map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "parcels-fill", () => { if (state.toolMode === "select") map.getCanvas().style.cursor = ""; });
  });

  // Toolbar bindings
  document.getElementById("tool-select").addEventListener("click", () => {
    state.toolMode = "select";
    state.measurePts = [];
    map.getSource("measure-line").setData({ type: "FeatureCollection", features: [] });
    document.getElementById("measure-hud").classList.add("hidden");
    document.getElementById("tool-select").classList.add("active");
    document.getElementById("tool-measure").classList.remove("active");
    map.getCanvas().style.cursor = "";
  });
  document.getElementById("tool-measure").addEventListener("click", () => {
    state.toolMode = "measure";
    state.measurePts = [];
    document.getElementById("tool-measure").classList.add("active");
    document.getElementById("tool-select").classList.remove("active");
    map.getCanvas().style.cursor = "crosshair";
    showToast("测距模式：请在地图上依次点击两点");
  });
  document.getElementById("tool-pitch").addEventListener("click", () => {
    state.is3D = !state.is3D;
    map.easeTo({ pitch: state.is3D ? 54 : 0, bearing: state.is3D ? -18 : 0, duration: 500 });
    document.getElementById("pitch-label").textContent = state.is3D ? "3D" : "2D";
  });

  const onSolarChange = () => {
    const season = document.getElementById("sun-season").value;
    const hour = Number(document.getElementById("sun-hour").value);
    state.solar = computeSolarPosition(hour, season);
    state.layerVisibility.sun_shadow = true;
    applyStateToMap();
  };
  document.getElementById("sun-season").addEventListener("change", onSolarChange);
  document.getElementById("sun-hour").addEventListener("input", onSolarChange);

  document.querySelectorAll('input[data-layer]').forEach((cb) => {
    cb.addEventListener("change", () => { pushUndo(); state.layerVisibility[cb.dataset.layer] = cb.checked; applyStateToMap(); });
  });
  document.getElementById("parcel-opacity").addEventListener("input", (e) => { state.parcelOpacity = Number(e.target.value) / 100; applyStateToMap(); });
  document.querySelectorAll(".prompt-btn").forEach((b) => b.addEventListener("click", () => sendPrompt(b.dataset.prompt)));
  document.getElementById("chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("chat-input");
    const v = input.value;
    input.value = "";
    sendPrompt(v);
  });

  document.getElementById("btn-undo").addEventListener("click", performUndo);
  document.getElementById("btn-brief").addEventListener("click", () => {
    document.getElementById("brief-text").value = generateMarkdownBrief(state);
    document.getElementById("brief-modal").classList.remove("hidden");
  });
  document.getElementById("btn-close-modal").addEventListener("click", () => document.getElementById("brief-modal").classList.add("hidden"));
  document.getElementById("btn-copy-brief").addEventListener("click", () => {
    navigator.clipboard.writeText(document.getElementById("brief-text").value);
    showToast("已复制 Markdown 简报");
  });
  document.getElementById("btn-download-brief").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([document.getElementById("brief-text").value], { type: "text/markdown" }));
    a.download = "caohejing_spatial_brief.md";
    a.click();
    showToast("已导出 caohejing_spatial_brief.md");
  });
  document.getElementById("btn-reset").addEventListener("click", () => {
    pushUndo();
    state.highlightedIds = [];
    state.selectedParcelId = null;
    state.bufferGeoJSON = { type: "FeatureCollection", features: [] };
    state.proposalBundle = null;
    applyStateToMap();
    map.flyTo({ center: state.metadata.center || [121.3996, 31.1686], zoom: 15.35, pitch: 54, bearing: -18 });
    showToast("已重置地图视角与筛选状态");
  });
  document.getElementById("btn-theme").addEventListener("click", () => {
    state.theme = state.theme === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    syncMapTheme();
    showToast(state.theme === "light" ? "已切换至浅色建筑工作室主题" : "已切换至深色工作室主题");
  });
}

init();
