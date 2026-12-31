"""
FastAPI entrypoint for Mini-City Copilot.
Serves both the REST API (/api/dataset, /api/chat, /api/eval/summary) and the 3D MapLibre frontend.
"""

import json
import mimetypes
import pathlib
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

# Fix Windows registry MIME type override where .js may be served as text/plain
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")

from backend.llm_router import route_with_llm_or_fallback
from backend.tools_schema import ChatRequest, ChatResponse

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "caohejing_district.geojson"
FRONTEND_DIR = ROOT / "frontend"
EVAL_REPORT_PATH = ROOT / "evals" / "latest_eval_report.json"

app = FastAPI(
    title="Mini-City Copilot API",
    description="AI-native 3D Urban Spatial Workspace Prototype (Shanghai Xuhui Caohejing)",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _load_dataset() -> dict:
    return json.loads(DATA_PATH.read_text(encoding="utf-8"))


@app.get("/api/health")
def health() -> dict:
    ds = _load_dataset()
    counts: dict[str, int] = {}
    for f in ds.get("features", []):
        layer = f.get("properties", {}).get("layer", "unknown")
        counts[layer] = counts.get(layer, 0) + 1
    return {
        "status": "ok",
        "study_area": ds.get("metadata", {}).get("study_area"),
        "osm_source": ds.get("metadata", {}).get("osm_source"),
        "feature_counts": counts,
    }


@app.get("/api/dataset")
def get_dataset() -> JSONResponse:
    return JSONResponse(content=_load_dataset())


@app.post("/api/chat", response_model=ChatResponse)
def chat(req: ChatRequest) -> ChatResponse:
    return route_with_llm_or_fallback(
        message=req.message,
        selected_parcel_id=req.selected_parcel_id,
        active_mode=req.active_mode,
    )


@app.get("/api/eval/summary")
def eval_summary() -> dict:
    if EVAL_REPORT_PATH.exists():
        return json.loads(EVAL_REPORT_PATH.read_text(encoding="utf-8"))
    return {"status": "not_run", "hint": "Run python evals/run_eval.py to generate report."}


if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(str(FRONTEND_DIR / "index.html"))
