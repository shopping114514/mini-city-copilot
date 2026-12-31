# ADR-0001: Client-Side Spatial Computation with Turf.js

- **Status**: Accepted
- **Date**: 2026-12-31

## Context

`mini-city-copilot` must run real deterministic spatial operations (attribute/area filtering, transit buffer intersections, footprint coverage, FAR/BCR/GFA calculations) in response to natural-language tool calls, while remaining effortless for reviewers and interviewers to run locally on Windows or macOS.

## Decision

Execute all deterministic spatial geometry and indicator calculations in the browser using **Turf.js** directly against the loaded GeoJSON layers. Keep the Python **FastAPI** backend strictly responsible for lightweight LLM intent routing (Tool Calling + offline deterministic fallback) and running the automated evaluation suite.

## Alternatives Considered

1. **Backend Python spatial engine (GeoPandas / Shapely / PostGIS)**:
   - Pros: Scales to very large datasets and complex server-side GIS pipelines.
   - Cons: Heavy native binary dependencies (GDAL/GEOS/Fiona often fail on fresh Windows machines), requires round-tripping large GeoJSON payloads over HTTP on every map action, and adds setup friction for a 1 km × 1 km portfolio demo.

## Consequences

- **Positive**: Zero native GIS binary install issues; sub-50ms spatial feedback on the MapLibre canvas; single source of truth between rendered GeoJSON and computed metrics; clear separation between AI intent parsing (backend) and deterministic geometry math (frontend).
- **Negative**: Not suited for city-wide multi-million-feature datasets without introducing vector tiles or a spatial database later. Acceptable for a 1 km × 1 km urban district workspace prototype.
