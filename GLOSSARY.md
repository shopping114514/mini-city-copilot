# Domain Glossary — Mini-City Copilot

> Pure domain vocabulary for the AI-native urban spatial workspace. Implementation details belong in ADRs or specs, not here.

## Spatial Entities

- **Study Area（研究街区）**: A bounded ~1 km × 1 km real-world urban district centered on **Shanghai Xuhui Caohejing / Hongmei Road（上海徐汇漕河泾 / 虹梅路片区）**, whose real OpenStreetMap street network, existing buildings, transit stops, and green spaces form the shared spatial canvas.
- **Parcel（地块）**: An immutable legal land unit bounded by a redline polygon. Carries regulatory attributes including Parcel ID, Land Use Type（用地性质：商业/住宅/商住混合/公园绿地/科研办公）, Site Area（用地面积, m²）, Max Height Limit（规划控高, m）, and Max FAR（上限容积率）. Never mutated directly by generative proposals.
- **Existing Building（现状建筑）**: A physical structure already standing within the Study Area. Rendered as read-only 3D context (footprint + height) and excluded from generative edits.
- **Transit Node（轨交站点）**: A metro station point used as an anchor for accessibility and buffer analysis (e.g., 300m / 500m / 800m catchment rings).
- **Green Space（公园绿地）**: A public open-space polygon used for environmental context and proximity queries.

## Generative Planning Concepts

- **Massing Proposal（生成体块方案）**: A non-destructive, virtual architectural massing scheme attached to one or more selected Parcels (e.g., Proposal A Low-Density vs. Proposal B High-Density). Consists of one or more virtual building volumes (footprint, floor count, height, setback) that can be toggled, compared side-by-side, or undone without altering the underlying Parcel.
- **FAR / 容积率（Floor Area Ratio）**: Total Gross Floor Area (GFA) of a Massing Proposal divided by the Parcel's Site Area.
- **BCR / 建筑密度（Building Coverage Ratio）**: Total building footprint area within a Massing Proposal divided by the Parcel's Site Area.
- **GFA / 总建筑面积（Gross Floor Area）**: Sum of floor areas across all stories of all virtual volumes in a Massing Proposal (m²).
- **Compliance Warning（规划合规预警）**: A deterministic alert raised whenever a Massing Proposal violates a Parcel's regulatory limits (e.g., building height exceeds Max Height Limit, or calculated FAR exceeds Max FAR).

## Conversational Interaction Concepts

- **Spatial Intent（空间意图）**: The user's structured goal expressed in natural language (such as filtering parcels, querying by transit buffer, toggling layers, generating massing comparisons, undoing an action, or exporting a brief).
- **Smart Default（透明缺省执行）**: When a user omits a non-critical spatial parameter (such as buffer radius in "near metro"), the system executes immediately with a sensible default (e.g., 500m) while explicitly stating the assumption and offering one-click parameter override controls.
- **Out-of-Domain Request（越界请求）**: A prompt that either violates regulatory redlines (e.g., asking to expand a legal Parcel boundary) or falls outside urban spatial workflows (e.g., unrelated chitchat), which the assistant explicitly declines with a clear reason.
- **Map Snapshot（地图状态快照）**: A restorable record of active filters, layer visibility, selected parcels, and active Massing Proposals pushed onto a history stack before each mutating action to support instant Undo.
