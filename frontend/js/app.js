import {
  bufferQuery,
  buildMassingProposal,
  filterParcels,
  generateMarkdownBrief,
} from "./spatial.js";

const LAND_USE_COLORS = [
  "match",
  ["get", "land_use"],
  "商业", "#f59e0b",
  "科研办公", "#3b82f6",
  "商住混合", "#ec4899",
  "住宅", "#a855f7",
  "公园绿地", "#10b981",
  "#64748b",
];

const state = {
  dataset: null,
  metadata: null,
  parcels: [],
  highlightedIds: [],
  selectedParcelId: null,
  bufferGeoJSON: { type: "FeatureCollection", features: [] },
  proposalBundle: null, // { parcel, schemeA, schemeB, active }
  layerVisibility: {
    existing_building: true,
    parcel: true,
    road: true,
    green_space: true,
    transit_node: true,
    massing_proposal: true,
  },
  parcelOpacity: 0.55,
  undoStack: [],
};

let map;

function cloneSnapshot() {
  return {
    highlightedIds: [...state.highlightedIds],
    selectedParcelId: state.selectedParcelId,
    bufferGeoJSON: JSON.parse(JSON.stringify(state.bufferGeoJSON)),
    proposalBundle: state.proposalBundle
      ? JSON.parse(JSON.stringify(state.proposalBundle))
      : null,
    layerVisibility: { ...state.layerVisibility },
    parcelOpacity: state.parcelOpacity,
  };
}

function pushUndo() {
  state.undoStack.push(cloneSnapshot());
  if (state.undoStack.length > 25) state.undoStack.shift();
  updateUndoUI();
}

function updateUndoUI() {
  document.getElementById("undo-count").textContent = state.undoStack.length;
  document.getElementById("btn-undo").disabled = state.undoStack.length === 0;
}

function applyStateToMap() {
  if (!map || !map.isStyleLoaded()) return;

  // Update highlighted parcels layer
  const highlightedFeatures = state.parcels.filter((f) =>
    state.highlightedIds.includes(f.properties.parcel_id)
  );
  map.getSource("highlighted-parcels").setData({
    type: "FeatureCollection",
    features: highlightedFeatures,
  });

  // Update buffer ring layer
  map.getSource("buffer-rings").setData(state.bufferGeoJSON);

  // Update 3D massing proposal layer
  const massingFeatures = state.proposalBundle
    ? state.proposalBundle.active === "A"
      ? state.proposalBundle.schemeA.features
      : state.proposalBundle.schemeB.features
    : [];
  map.getSource("massing-proposals").setData({
    type: "FeatureCollection",
    features: massingFeatures,
  });

  // Sync layer visibility & opacity
  const mapLayerGroups = {
    existing_building: ["existing-buildings-3d"],
    parcel: ["parcels-fill", "parcels-outline", "parcels-label", "highlighted-fill", "highlighted-outline"],
    road: ["roads-line"],
    green_space: ["greens-fill"],
    transit_node: ["transit-circle", "transit-label"],
    massing_proposal: ["massing-3d"],
  };
  for (const [key, ids] of Object.entries(mapLayerGroups)) {
    const vis = state.layerVisibility[key] ? "visible" : "none";
    ids.forEach((id) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
    });
    const cb = document.querySelector(`input[data-layer="${key}"]`);
    if (cb) cb.checked = state.layerVisibility[key];
  }
  map.setPaintProperty("parcels-fill", "fill-opacity", state.parcelOpacity);
  document.getElementById("parcel-opacity").value = Math.round(state.parcelOpacity * 100);
  document.getElementById("parcel-opacity-val").textContent = `${Math.round(state.parcelOpacity * 100)}%`;

  // Update Filter HUD
  const fhud = document.getElementById("filter-hud");
  if (state.highlightedIds.length > 0) {
    fhud.textContent = `已高亮 ${state.highlightedIds.length} 个符合条件的地块：${state.highlightedIds.slice(0, 6).join(", ")}${state.highlightedIds.length > 6 ? "..." : ""}`;
    fhud.classList.remove("hidden");
  } else {
    fhud.classList.add("hidden");
  }

  renderParcelHUD();
  renderComparisonCard();
}

function renderParcelHUD() {
  const hud = document.getElementById("parcel-hud");
  const parcel = state.parcels.find((f) => f.properties.parcel_id === state.selectedParcelId);
  if (!parcel) {
    hud.classList.add("hidden");
    return;
  }
  const p = parcel.properties;
  hud.innerHTML = `
    <div style="font-weight:700;margin-bottom:4px;">${p.parcel_id} · ${p.name}</div>
    <div style="font-size:12px;color:#94a3b8;">用地性质：<b style="color:#e5edf7">${p.land_use}</b> ｜ 面积：<b style="color:#e5edf7">${p.site_area_sqm.toLocaleString()} ㎡</b></div>
    <div style="font-size:12px;color:#94a3b8;">控规上限：FAR ≤ <b style="color:#e5edf7">${p.max_far}</b> ｜ 控高 ≤ <b style="color:#e5edf7">${p.max_height_m}m</b></div>
  `;
  hud.classList.remove("hidden");
}

function renderComparisonCard() {
  const card = document.getElementById("comparison-card");
  if (!state.proposalBundle) {
    card.classList.add("hidden");
    return;
  }
  const { parcel, schemeA, schemeB, active } = state.proposalBundle;
  const p = parcel.properties;

  const renderBox = (s) => `
    <div class="scheme-box ${active === s.schemeKey ? "selected" : ""}">
      <div class="s-title"><span>方案 ${s.schemeKey}</span><span>FAR ${s.actualFar}</span></div>
      <div class="metric-row"><span>总建面 GFA</span><b>${s.gfaSqm.toLocaleString()} ㎡</b></div>
      <div class="metric-row"><span>建筑密度 BCR</span><b>${s.bcrPct}%</b></div>
      <div class="metric-row"><span>估算绿地率</span><b>${s.greenPct}%</b></div>
      <div class="metric-row"><span>最高建筑</span><b>${s.maxHeightM} m</b></div>
      ${
        s.compliant
          ? `<span class="badge-ok">✅ 符合控规上限</span>`
          : `<span class="badge-warn">⚠️ ${s.warnings.join("；")}</span>`
      }
    </div>
  `;

  card.innerHTML = `
    <div class="comp-head">
      <h3>3D 体块对比 · ${p.parcel_id} (${p.land_use})</h3>
      <div class="scheme-tabs">
        <button class="scheme-tab ${active === "A" ? "active" : ""}" data-scheme="A">看方案 A</button>
        <button class="scheme-tab ${active === "B" ? "active" : ""}" data-scheme="B">看方案 B</button>
      </div>
    </div>
    <div class="comp-grid">${renderBox(schemeA)}${renderBox(schemeB)}</div>
  `;
  card.classList.remove("hidden");

  card.querySelectorAll(".scheme-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.proposalBundle.active = btn.dataset.scheme;
      applyStateToMap();
    });
  });
}

function focusFeatures(features) {
  if (!features || features.length === 0) return;
  const fc = { type: "FeatureCollection", features };
  const [minX, minY, maxX, maxY] = turf.bbox(fc);
  map.fitBounds(
    [
      [minX, minY],
      [maxX, maxY],
    ],
    { padding: 90, pitch: 52, duration: 750, maxZoom: 16.6 }
  );
}

function executeToolCalls(toolCalls) {
  if (!toolCalls || toolCalls.length === 0) return;
  const hasUndoOnly = toolCalls.every((tc) => tc.name === "undo_action");
  const hasExportOnly = toolCalls.every((tc) => tc.name === "export_brief");
  if (!hasUndoOnly && !hasExportOnly) {
    pushUndo();
  }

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
      if (args.layer in state.layerVisibility) {
        state.layerVisibility[args.layer] = Boolean(args.visible);
      }
      if (args.layer === "parcel" && typeof args.opacity === "number") {
        state.parcelOpacity = args.opacity;
      }
    } else if (tc.name === "generate_massing") {
      let target =
        state.parcels.find((f) => f.properties.parcel_id === args.parcel_id) ||
        state.parcels.find((f) => f.properties.parcel_id === state.selectedParcelId) ||
        state.parcels[0];
      if (target) {
        state.selectedParcelId = target.properties.parcel_id;
        if (!state.highlightedIds.includes(target.properties.parcel_id)) {
          state.highlightedIds = [target.properties.parcel_id];
        }
        const schemeA = buildMassingProposal(target, args.far_a || 1.5, "A");
        const schemeB = buildMassingProposal(target, args.far_b || 2.8, "B");
        state.proposalBundle = {
          parcel: target,
          schemeA,
          schemeB,
          active: args.active_scheme || "B",
        };
        state.layerVisibility.massing_proposal = true;
        focusFeatures([target]);
      }
    } else if (tc.name === "undo_action") {
      performUndo();
      return;
    } else if (tc.name === "export_brief") {
      openBriefModal();
    }
  }
  applyStateToMap();
}

function performUndo() {
  if (state.undoStack.length === 0) return;
  const prev = state.undoStack.pop();
  Object.assign(state, prev);
  updateUndoUI();
  applyStateToMap();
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

    if (resp.tool_calls && resp.tool_calls.length > 0) {
      html += `<div class="tool-tags">${resp.tool_calls
        .map((tc) => `<span class="tool-tag">${tc.name}(${JSON.stringify(tc.arguments)})</span>`)
        .join("")}</div>`;
    }
    if (resp.assumptions && resp.assumptions.length > 0) {
      html += `<div class="assumption-box">💡 ${resp.assumptions.join("；")}</div>`;
    }
    if (resp.override_chips && resp.override_chips.length > 0) {
      html += `<div class="override-row">${resp.override_chips
        .map((c) => `<button class="override-chip" data-prompt="${c.prompt}">${c.label}</button>`)
        .join("")}</div>`;
    }
    div.innerHTML = html;
    div.querySelectorAll(".override-chip").forEach((btn) => {
      btn.addEventListener("click", () => sendPrompt(btn.dataset.prompt));
    });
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
      body: JSON.stringify({
        message: msg,
        selected_parcel_id: state.selectedParcelId,
        active_mode: "auto",
      }),
    });
    const data = await r.json();
    document.getElementById("engine-badge").textContent =
      data.engine === "openai_compatible" ? "LLM API" : "离线确定性引擎";
    appendMessage("assistant", data);
    if (data.status === "EXECUTE") {
      executeToolCalls(data.tool_calls);
    }
  } catch (err) {
    appendMessage("assistant", {
      status: "REJECT_DOMAIN",
      reply: `请求后端失败：${err.message}`,
      tool_calls: [],
    });
  }
}

function openBriefModal() {
  const md = generateMarkdownBrief(state);
  document.getElementById("brief-text").value = md;
  document.getElementById("brief-modal").classList.remove("hidden");
}

async function init() {
  const res = await fetch("/api/dataset");
  state.dataset = await res.json();
  state.metadata = state.dataset.metadata;
  state.parcels = state.dataset.features.filter((f) => f.properties.layer === "parcel");

  const bldgCount = state.dataset.features.filter((f) => f.properties.layer === "existing_building").length;
  document.getElementById("dataset-badge").textContent =
    `OSM 真实快照 · ${bldgCount} 栋建筑 · ${state.parcels.length} 个地块`;

  const byLayer = (name) => ({
    type: "FeatureCollection",
    features: state.dataset.features.filter((f) => f.properties.layer === name),
  });

  map = new maplibregl.Map({
    container: "map",
    center: state.metadata.center || [121.3996, 31.1686],
    zoom: 15.35,
    pitch: 52,
    bearing: -18,
    preserveDrawingBuffer: true,
    style: {
      version: 8,
      light: { anchor: "viewport", color: "#ffffff", intensity: 0.45, position: [1.5, 180, 45] },
      sources: {},
      layers: [
        {
          id: "bg",
          type: "background",
          paint: { "background-color": "#09111f" },
        },
      ],
    },
  });

  map.addControl(new maplibregl.NavigationControl(), "top-right");

  map.on("load", () => {
    map.addSource("greens", { type: "geojson", data: byLayer("green_space") });
    map.addSource("roads", { type: "geojson", data: byLayer("road") });
    map.addSource("parcels", { type: "geojson", data: byLayer("parcel") });
    map.addSource("highlighted-parcels", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("buffer-rings", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("existing-buildings", { type: "geojson", data: byLayer("existing_building") });
    map.addSource("massing-proposals", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("transit-nodes", { type: "geojson", data: byLayer("transit_node") });

    map.addLayer({
      id: "greens-fill",
      type: "fill",
      source: "greens",
      paint: { "fill-color": "#065f46", "fill-opacity": 0.55 },
    });

    map.addLayer({
      id: "roads-line",
      type: "line",
      source: "roads",
      paint: { "line-color": "#334155", "line-width": 2.2 },
    });

    map.addLayer({
      id: "buffer-fill",
      type: "fill",
      source: "buffer-rings",
      paint: { "fill-color": "#38bdf8", "fill-opacity": 0.1 },
    });
    map.addLayer({
      id: "buffer-line",
      type: "line",
      source: "buffer-rings",
      paint: { "line-color": "#38bdf8", "line-width": 2, "line-dasharray": [3, 2] },
    });

    map.addLayer({
      id: "parcels-fill",
      type: "fill",
      source: "parcels",
      paint: { "fill-color": LAND_USE_COLORS, "fill-opacity": state.parcelOpacity },
    });
    map.addLayer({
      id: "parcels-outline",
      type: "line",
      source: "parcels",
      paint: { "line-color": "#cbd5e1", "line-width": 1.1, "line-opacity": 0.65 },
    });

    map.addLayer({
      id: "highlighted-fill",
      type: "fill",
      source: "highlighted-parcels",
      paint: { "fill-color": "#facc15", "fill-opacity": 0.42 },
    });
    map.addLayer({
      id: "highlighted-outline",
      type: "line",
      source: "highlighted-parcels",
      paint: { "line-color": "#fde047", "line-width": 3 },
    });

    map.addLayer({
      id: "existing-buildings-3d",
      type: "fill-extrusion",
      source: "existing-buildings",
      paint: {
        "fill-extrusion-color": "#475569",
        "fill-extrusion-height": ["get", "height_m"],
        "fill-extrusion-opacity": 0.72,
      },
    });

    map.addLayer({
      id: "massing-3d",
      type: "fill-extrusion",
      source: "massing-proposals",
      paint: {
        "fill-extrusion-color": ["get", "color"],
        "fill-extrusion-height": ["get", "height_m"],
        "fill-extrusion-opacity": 0.92,
      },
    });

    map.addLayer({
      id: "transit-circle",
      type: "circle",
      source: "transit-nodes",
      paint: {
        "circle-radius": 7,
        "circle-color": "#ef4444",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
      },
    });

    map.on("click", "parcels-fill", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      state.selectedParcelId = f.properties.parcel_id;
      renderParcelHUD();
    });
    map.on("mouseenter", "parcels-fill", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "parcels-fill", () => (map.getCanvas().style.cursor = ""));
  });

  // Bind UI controls
  document.querySelectorAll('input[data-layer]').forEach((cb) => {
    cb.addEventListener("change", () => {
      pushUndo();
      state.layerVisibility[cb.dataset.layer] = cb.checked;
      applyStateToMap();
    });
  });

  document.getElementById("parcel-opacity").addEventListener("input", (e) => {
    state.parcelOpacity = Number(e.target.value) / 100;
    applyStateToMap();
  });

  document.querySelectorAll(".chip-btn").forEach((btn) => {
    btn.addEventListener("click", () => sendPrompt(btn.dataset.prompt));
  });

  document.getElementById("chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("chat-input");
    const val = input.value;
    input.value = "";
    sendPrompt(val);
  });

  document.getElementById("btn-undo").addEventListener("click", performUndo);
  document.getElementById("btn-brief").addEventListener("click", openBriefModal);
  document.getElementById("btn-close-modal").addEventListener("click", () =>
    document.getElementById("brief-modal").classList.add("hidden")
  );
  document.getElementById("btn-copy-brief").addEventListener("click", () => {
    navigator.clipboard.writeText(document.getElementById("brief-text").value);
  });
  document.getElementById("btn-download-brief").addEventListener("click", () => {
    const blob = new Blob([document.getElementById("brief-text").value], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "caohejing_spatial_brief.md";
    a.click();
  });
  document.getElementById("btn-reset").addEventListener("click", () => {
    pushUndo();
    state.highlightedIds = [];
    state.selectedParcelId = null;
    state.bufferGeoJSON = { type: "FeatureCollection", features: [] };
    state.proposalBundle = null;
    applyStateToMap();
    map.flyTo({ center: state.metadata.center || [121.3996, 31.1686], zoom: 15.35, pitch: 52, bearing: -18 });
  });
}

init();
