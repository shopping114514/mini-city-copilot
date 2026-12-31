"""
Automated 20-Case Spatial Intent & Tool-Calling Evaluation Runner for Mini-City Copilot.
Produces evals/latest_eval_report.json and prints a concise summary table.
"""

import json
import pathlib
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.llm_router import route_with_llm_or_fallback  # noqa: E402


def run_eval(mode: str = "offline") -> dict:
    cases = json.loads((ROOT / "evals" / "test_cases.json").read_text(encoding="utf-8"))
    results = []
    passed = 0
    by_cat: dict[str, dict[str, int]] = {}

    for case in cases:
        t0 = time.perf_counter()
        resp = route_with_llm_or_fallback(
            message=case["prompt"],
            selected_parcel_id=case.get("selected_parcel_id"),
            active_mode=mode,
        )
        latency_ms = round((time.perf_counter() - t0) * 1000, 2)

        actual_tools = [tc.name for tc in resp.tool_calls]
        merged_args: dict = {}
        for tc in resp.tool_calls:
            merged_args.update(tc.arguments)

        status_ok = resp.status == case["expected_status"]
        tools_ok = actual_tools == case["expected_tools"]
        args_ok = all(
            merged_args.get(k) == v for k, v in case.get("expected_args", {}).items()
        )
        chips_ok = True
        if "expect_override_chips" in case:
            chips_ok = bool(resp.override_chips) == case["expect_override_chips"]
        reject_ok = True
        if "expected_rejected_reason" in case:
            reject_ok = resp.rejected_reason == case["expected_rejected_reason"]

        ok = status_ok and tools_ok and args_ok and chips_ok and reject_ok
        if ok:
            passed += 1

        cat = case["category"]
        by_cat.setdefault(cat, {"passed": 0, "total": 0})
        by_cat[cat]["total"] += 1
        if ok:
            by_cat[cat]["passed"] += 1

        results.append(
            {
                "id": case["id"],
                "category": cat,
                "prompt": case["prompt"],
                "passed": ok,
                "latency_ms": latency_ms,
                "actual_status": resp.status,
                "actual_tools": actual_tools,
                "actual_args": merged_args,
                "override_chip_count": len(resp.override_chips),
                "rejected_reason": resp.rejected_reason,
            }
        )

    report = {
        "mode": mode,
        "total_cases": len(cases),
        "passed_cases": passed,
        "pass_rate_pct": round(passed / len(cases) * 100, 1),
        "category_breakdown": by_cat,
        "avg_latency_ms": round(sum(r["latency_ms"] for r in results) / len(results), 2),
        "details": results,
    }
    out_path = ROOT / "evals" / "latest_eval_report.json"
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "offline"
    rep = run_eval(mode)
    print(f"=== Mini-City Copilot Eval ({rep['mode']}) ===")
    print(f"Passed: {rep['passed_cases']}/{rep['total_cases']} ({rep['pass_rate_pct']}%) | Avg latency: {rep['avg_latency_ms']} ms")
    for cat, stats in rep["category_breakdown"].items():
        print(f"  - {cat}: {stats['passed']}/{stats['total']}")
    if rep["passed_cases"] != rep["total_cases"]:
        print("\nFailed cases:")
        for d in rep["details"]:
            if not d["passed"]:
                print(" ", d)
        sys.exit(1)
