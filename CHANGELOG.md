# Changelog

All notable changes, live E2E test results, and real-world bug fixes for **Mini-City Copilot** are documented in this file.

## [v1.2.0] - 2026-12-31

### Added (Benchmarked Against Autodesk Forma, Giraffe, Digital Blue Foam, Delve & Felt)
- **4 Parametric Architectural Typologies + Live Sliders (`frontend/js/spatial.js`, `app.js`)**: Upgraded massing generation from simple twin blocks to 4 real urban typologies — `podium_tower` (commercial podium + setback twin towers), `courtyard` (4-wing courtyard enclosure), `slab_rows` (solar-oriented parallel slabs), and `perimeter_block` — with live in-panel typology selector and FAR slider updating 3D geometry and feasibility metrics in real time.
- **Shanghai 31.17°N Solar Azimuth & Real-Time Ground Shadow Projection**: Added `simulate_sunlight` tool and floating solar toolbar (`冬至 / 春分 / 夏至`, `08:00–17:00`) projecting deterministic convex-hull ground shadow polygons across buildings and syncing MapLibre 3D viewport lighting.
- **Real-Time Development Feasibility & 4D Spatial Scoring (`spatial_score`)**: Added Giraffe/Delve-style live NLA (net lettable area), parking space requirements, estimated CapEx & GDV (亿元), and a 0–100 four-dimensional score strip (Zoning Compliance, Daylight Access, TOD Transit Accessibility, Economic Return).
- **Floating Pro GIS Toolbar & Land-Use Breakdown Chart**: Added interactive two-point Turf.js distance measurement with walking-time readout, 3D/2D pitch toggle, and a live stacked land-use area proportion bar synchronized with active filters.
- **Expanded Tool Whitelist & Eval Suite (6 → 8 Tools, 20 → 26 Cases)**: Added `simulate_sunlight` and `spatial_score` tools plus 6 new evaluation cases (`E21`–`E26`).

### Fixed (Caught During 26-Case Eval Regression)
- **Typology A/B Ordering (`E21`)**: Fixed `_extract_typologies` to sort matched typologies by appearance position in the user's prompt rather than dictionary order.
- **Buffer Keyword Collision (`E22`)**: Excluded `"周边街区"` / `"周边式"` before checking buffer keywords so perimeter-block massing prompts do not falsely trigger `buffer_query`.

### Verified
- `python evals/run_eval.py offline`: **26/26 (100.0%)** passed (avg latency 0.39 ms).
- `pytest -v`: **4/4** passed.
- Playwright + Chrome 1440×900 interactive E2E (`CHJ-02 围合庭院 vs 裙房双塔` + `冬至 15:00 日照阴影`): **0 console/page errors**, updated `docs/preview_3d_workspace.png`.

## [v1.1.0] - 2026-12-31

### Changed (UI Design Workflow Refactor)
- **Pure Neutral Architectural Studio Theme + Dark Toggle**: Replaced generic dark-slate neon styling with a crisp architectural studio light palette (`#fafafa` / `#ffffff` / `#18181b`) and a one-click Light/Dark toggle that synchronizes the MapLibre 3D basemap palette.
- **Unified Lucide Inline SVG Iconography**: Removed all Unicode emojis across buttons, quick prompts, and alerts; replaced with consistent 1.65px stroke SVG icons.
- **Emil Design Eng Motion & Sonner Toasts**: Eliminated `transition: all`; standardized explicit-property transitions (`cubic-bezier(0.23, 1, 0.32, 1)`, `140ms/220ms`), tactile `:active` press scale, `prefers-reduced-motion` support, and Sonner-style toast notifications for Undo/Brief/Reset/Theme actions.
- **Flat A/B Comparison Ledger & Frame-0 Map Rendering**: Refactored the Massing Proposal comparison panel from nested cards into a flat tabular-numerals ledger table with segmented A/B tabs, and moved all 8 GeoJSON sources & 11 layers into the initial MapLibre `style` object for instant first-frame 3D rendering.

### Verified
- Verified end-to-end interactive click workflow (`CHJ-02` A/B 3D massing generation) via Playwright + Chrome at 1440×900 (`docs/preview_3d_workspace.png`).

## [v1.0.0] - 2026-12-31

### Added
- **Real OSM District Snapshot (`data/caohejing_district.geojson`)**: Fetched real OpenStreetMap urban fabric around Shanghai Xuhui Caohejing / Hongmei Road (~1 km × 1 km): 189 extruded 3D existing buildings, 63 roads, 4 green spaces, 5 transit nodes, plus 24 curated regulatory planning parcels.
- **3D Urban Spatial Workspace (`frontend/`)**: MapLibre GL JS 3D extruded canvas + Turf.js client-side deterministic spatial computation covering 6 whitelisted tools (`filter_parcels`, `buffer_query`, `toggle_layer`, `generate_massing`, `undo_action`, `export_brief`).
- **Dual-Track AI Intent Router (`backend/llm_router.py`)**: Supports OpenAI-compatible Tool Calling via `.env` with seamless Zero-Key offline deterministic fallback, Smart Defaults with one-click override chips (e.g., 500m → 300m/800m/1000m), and strict redline/domain rejection (`REDLINE_IMMUTABLE`, `OUT_OF_SPATIAL_DOMAIN`).
- **Product Portfolio & Living Architecture Docs**: Added `GLOSSARY.md`, 3 ADRs (`docs/adr/0001`–`0003`), competitive analysis, core PRD, and 20-case Eval review (`docs/01`–`03`).

### Fixed (Caught During Live E2E & Visual Testing)
- **Eliminated External CDN Blocking**: Live visual testing revealed `unpkg.com` timed out in China networks and stalled 3D map initialization. Vendored `maplibre-gl.js` (784 KB), `maplibre-gl.css` (64 KB), and `turf.min.js` (531 KB) locally into `frontend/vendor/` so the app loads 100% offline in <100 ms.
- **Fixed Windows ES Module MIME Rejection**: On Windows, Python's `mimetypes` registry mapping caused FastAPI `StaticFiles` to serve `.js` as `text/plain`, triggering strict browser ES Module rejection on `app.js`. Explicitly registered `application/javascript` for `.js` and `text/css` for `.css` in `backend/main.py`.
- **Enhanced 3D Rendering & Screenshot Stability**: Enabled `preserveDrawingBuffer: true` and viewport directional lighting in `frontend/js/app.js` for crisp 3D building shading and reliable canvas captures (`docs/preview_3d_workspace.png`).
- **Eval Edge-Case Fixes (17/20 → 20/20)**: Fixed whitespace handling in `"1万平方米 以上"` (`E04`), stripped buffer anchor phrases before land-use extraction (`E10`), and widened redline-mutation interception patterns (`E18`).

### Verification
- `python evals/run_eval.py offline`: **20/20 (100.0%)** passed (avg latency 0.2 ms).
- `pytest -v`: **4/4** passed.
- Live HTTP E2E & GPU browser visual QA on `http://127.0.0.1:8000`: All 8 live API checks (`GET /`, `/api/health`, `/api/dataset`, 5 `/api/chat` scenarios) returned HTTP 200 and full 3D urban scene rendered cleanly.
