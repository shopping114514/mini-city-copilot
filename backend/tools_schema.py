"""
Canonical Tool Schema & API Models for Mini-City Copilot.
Six deterministic spatial tools executed client-side via Turf.js & MapLibre GL (see ADR-0001).
"""

from typing import Any, Literal
from pydantic import BaseModel, Field


SPATIAL_TOOLS_OPENAI_SCHEMA: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "filter_parcels",
            "description": "Filter planning parcels by land use type, minimum site area (sqm), or max FAR.",
            "parameters": {
                "type": "object",
                "properties": {
                    "land_use": {
                        "type": "string",
                        "enum": ["商业", "住宅", "商住混合", "科研办公", "公园绿地"],
                        "description": "Target land use category.",
                    },
                    "min_area_sqm": {
                        "type": "number",
                        "description": "Minimum site area in square meters.",
                    },
                    "min_max_far": {
                        "type": "number",
                        "description": "Minimum allowable Max FAR.",
                    },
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
                    "anchor_type": {
                        "type": "string",
                        "enum": ["transit_node", "green_space"],
                        "default": "transit_node",
                    },
                    "anchor_name": {
                        "type": "string",
                        "description": "Optional specific station or park name.",
                    },
                    "radius_m": {
                        "type": "number",
                        "default": 500,
                        "description": "Buffer radius in meters (default 500m per ADR-0002).",
                    },
                    "land_use": {
                        "type": "string",
                        "enum": ["商业", "住宅", "商住混合", "科研办公", "公园绿地"],
                    },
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
            "description": "Generate two comparative 3D Massing Proposals (Proposal A & Proposal B) on a parcel without mutating the underlying Parcel.",
            "parameters": {
                "type": "object",
                "properties": {
                    "parcel_id": {
                        "type": "string",
                        "description": "Target parcel ID (e.g., CHJ-02). If omitted, uses active/largest filtered parcel.",
                    },
                    "far_a": {
                        "type": "number",
                        "default": 1.5,
                        "description": "Target FAR for Proposal A (low-density).",
                    },
                    "far_b": {
                        "type": "number",
                        "default": 2.8,
                        "description": "Target FAR for Proposal B (high-density).",
                    },
                    "active_scheme": {
                        "type": "string",
                        "enum": ["A", "B"],
                        "default": "B",
                    },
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
            "description": "Export a structured spatial analysis and proposal comparison brief for the current map state.",
            "parameters": {
                "type": "object",
                "properties": {
                    "format": {"type": "string", "enum": ["markdown"], "default": "markdown"}
                },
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
