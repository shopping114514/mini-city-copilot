"""
Canonical Tool Schema & API Models for Mini-City Copilot v1.2.
Eight deterministic spatial tools executed client-side via Turf.js & MapLibre GL (ADR-0001).
"""

from typing import Any, Literal
from pydantic import BaseModel, Field

TYPOLOGIES = ["podium_tower", "courtyard", "slab_rows", "perimeter_block"]

SPATIAL_TOOLS_OPENAI_SCHEMA: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "filter_parcels",
            "description": "Filter planning parcels by land use type, minimum site area (sqm), or max FAR.",
            "parameters": {
                "type": "object",
                "properties": {
                    "land_use": {"type": "string", "enum": ["商业", "住宅", "商住混合", "科研办公", "公园绿地"]},
                    "min_area_sqm": {"type": "number"},
                    "min_max_far": {"type": "number"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "buffer_query",
            "description": "Find parcels within a walking/catchment buffer radius around transit nodes or green spaces.",
            "parameters": {
                "type": "object",
                "properties": {
                    "anchor_type": {"type": "string", "enum": ["transit_node", "green_space"], "default": "transit_node"},
                    "anchor_name": {"type": "string"},
                    "radius_m": {"type": "number", "default": 500},
                    "land_use": {"type": "string", "enum": ["商业", "住宅", "商住混合", "科研办公", "公园绿地"]},
                    "min_area_sqm": {"type": "number"},
                },
                "required": ["anchor_type", "radius_m"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "toggle_layer",
            "description": "Show, hide, or adjust opacity of a map layer.",
            "parameters": {
                "type": "object",
                "properties": {
                    "layer": {
                        "type": "string",
                        "enum": [
                            "existing_building",
                            "parcel",
                            "road",
                            "green_space",
                            "transit_node",
                            "massing_proposal",
                            "sun_shadow",
                        ],
                    },
                    "visible": {"type": "boolean"},
                    "opacity": {"type": "number", "minimum": 0.0, "maximum": 1.0},
                },
                "required": ["layer", "visible"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "generate_massing",
            "description": "Generate two comparative 3D architectural Massing Proposals (A & B) with typologies (podium_tower, courtyard, slab_rows, perimeter_block), setback, daylight & financial feasibility metrics.",
            "parameters": {
                "type": "object",
                "properties": {
                    "parcel_id": {"type": "string"},
                    "far_a": {"type": "number", "default": 1.5},
                    "far_b": {"type": "number", "default": 2.8},
                    "typology_a": {"type": "string", "enum": TYPOLOGIES, "default": "courtyard"},
                    "typology_b": {"type": "string", "enum": TYPOLOGIES, "default": "podium_tower"},
                    "setback_m": {"type": "number", "default": 8},
                    "active_scheme": {"type": "string", "enum": ["A", "B"], "default": "B"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "simulate_sunlight",
            "description": "Simulate solar azimuth/altitude and real-time ground shadow projection for Shanghai Xuhui (31.17N) at a given hour and solstice/equinox season.",
            "parameters": {
                "type": "object",
                "properties": {
                    "hour": {"type": "number", "minimum": 7, "maximum": 18, "default": 14},
                    "season": {"type": "string", "enum": ["winter", "equinox", "summer"], "default": "winter"},
                    "show_shadows": {"type": "boolean", "default": True},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "spatial_score",
            "description": "Evaluate a parcel or active massing proposal across 4 dimensions: zoning compliance, daylight access, TOD transit accessibility, and economic feasibility (NLA, parking, cost/value).",
            "parameters": {
                "type": "object",
                "properties": {
                    "parcel_id": {"type": "string"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "undo_action",
            "description": "Restore the previous Map Snapshot from the undo stack.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "export_brief",
            "description": "Export a structured spatial analysis, feasibility, and proposal comparison brief.",
            "parameters": {
                "type": "object",
                "properties": {"format": {"type": "string", "enum": ["markdown"], "default": "markdown"}},
            },
        },
    },
]


class ToolCall(BaseModel):
    name: Literal[
        "filter_parcels",
        "buffer_query",
        "toggle_layer",
        "generate_massing",
        "simulate_sunlight",
        "spatial_score",
        "undo_action",
        "export_brief",
    ]
    arguments: dict[str, Any] = Field(default_factory=dict)


class OverrideChip(BaseModel):
    label: str
    prompt: str


class ChatRequest(BaseModel):
    message: str
    selected_parcel_id: str | None = None
    active_mode: Literal["auto", "offline"] = "auto"


class ChatResponse(BaseModel):
    status: Literal["EXECUTE", "REJECT_DOMAIN"]
    engine: Literal["openai_compatible", "offline_deterministic"]
    reply: str
    tool_calls: list[ToolCall] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    override_chips: list[OverrideChip] = Field(default_factory=list)
    rejected_reason: str | None = None
