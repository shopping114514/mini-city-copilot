# ADR-0003: Real OSM Caohejing Geometry Snapshot with Curated Zoning Overlay

- **Status**: Accepted
- **Date**: 2026-12-31

## Context

`mini-city-copilot` needs a realistic urban district for 3D map visualization, transit-buffer analysis, and massing generation. OpenStreetMap provides authentic building footprints, roads, metro stations, and parks around Shanghai Xuhui Caohejing (Hongmei Road), but does not include statutory Chinese regulatory zoning fields (Land Use Code, Max FAR, Max Height Limit) required for planning compliance checks.

## Decision

Extract a frozen, offline ~1 km × 1 km GeoJSON snapshot of **Shanghai Xuhui Caohejing / Hongmei Road** from OpenStreetMap (buildings, roads, metro nodes, green spaces) and attach a curated, clearly documented planning-parcel overlay (Parcel ID, Land Use Type, Site Area, Max FAR, Max Height Limit) committed directly into `data/`.

## Alternatives Considered

1. **Purely synthetic grid**:
   - Pros: Effortless to fabricate.
   - Cons: Looks artificial in 3D and lacks real urban-fabric credibility during product demos.
2. **Live Overpass API queries at runtime**:
   - Pros: Always fresh.
   - Cons: Fragile under network restrictions/rate limits and breaks deterministic 20-case Eval reproducibility.

## Consequences

- **Positive**: Authentic Shanghai Xuhui urban fabric; 100% offline deterministic reproducibility for demos and the 20-case Eval suite; explicit separation between real OSM physical context and simulated regulatory planning indicators (disclosed in README and UI).
- **Negative**: Regulatory attributes on parcels are illustrative rather than official municipal cadastre data, which must be clearly labeled as demo data.
