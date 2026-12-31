import pathlib
import sys
from fastapi.testclient import TestClient

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.main import app  # noqa: E402
from evals.run_eval import run_eval  # noqa: E402

client = TestClient(app)


def test_health_and_osm_dataset():
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["feature_counts"]["parcel"] == 24
    assert body["feature_counts"]["existing_building"] >= 100


def test_smart_default_buffer_returns_override_chips():
    r = client.post("/api/chat", json={"message": "找地铁附近的商业地块", "active_mode": "offline"})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "EXECUTE"
    assert body["tool_calls"][0]["name"] == "buffer_query"
    assert body["tool_calls"][0]["arguments"]["radius_m"] == 500
    assert len(body["override_chips"]) == 3


def test_redline_mutation_is_rejected():
    r = client.post("/api/chat", json={"message": "把 CHJ-02 的红线边界扩大一倍", "active_mode": "offline"})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "REJECT_DOMAIN"
    assert body["rejected_reason"] == "REDLINE_IMMUTABLE"
    assert body["tool_calls"] == []


def test_all_20_eval_cases_pass():
    rep = run_eval("offline")
    assert rep["passed_cases"] == 20
    assert rep["pass_rate_pct"] == 100.0
