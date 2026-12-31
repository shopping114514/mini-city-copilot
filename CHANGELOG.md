# Changelog

All notable changes, live E2E test results, and real-world bug fixes for **Mini-City Copilot** are documented in this file.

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
