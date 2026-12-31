# ADR-0002: Smart Defaults with Inline Override Over Blocking Clarification

- **Status**: Accepted
- **Date**: 2026-12-31

## Context

Urban planning users frequently issue underspecified natural-language queries such as "find commercial parcels near the metro station" without stating an exact buffer radius. Blocking every ambiguous prompt with a clarification question adds conversational friction and slows down map exploration, whereas silently guessing parameters risks misleading users.

## Decision

Adopt a **Smart Defaults with Inline Override** interaction pattern:
1. When a non-critical spatial parameter is omitted (e.g., buffer radius or target FAR pair), the assistant immediately executes using an explicit domain default (e.g., `500m` transit catchment; `1.5` low-density vs. `2.8` high-density massing) so the map updates in a single turn.
2. Every defaulted parameter must be explicitly disclosed in the response alongside one-click override chips (e.g., `300m` / `800m` / `1000m`) that re-run the tool immediately.
3. Requests that violate legal redlines (mutating Parcel boundaries) or fall outside the urban spatial domain are still strictly rejected (`REJECT_DOMAIN`), and every map mutation remains one-click reversible via the Undo snapshot stack.

## Alternatives Considered

1. **Blocking Clarification Turn (`CLARIFY` before execution)**:
   - Pros: Never acts on an unconfirmed assumption.
   - Cons: Doubles turn count for common exploratory queries, making the spatial workspace feel sluggish compared to direct manipulation.

## Consequences

- **Positive**: Faster time-to-visual-feedback on the 3D map; transparent assumption disclosure preserves trust; easy to evaluate deterministically in the 20-case Eval suite.
- **Negative**: Must carefully define and document safe default values in the PRD and Tool Schema so defaults align with Chinese urban planning conventions (e.g., 500m / 800m TOD walking catchments).
