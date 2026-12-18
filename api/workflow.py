import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List

from seating.solver import INITIAL_PROFILES, REPAIR_TIERS, solve_initial, solve_repair
from store import SeatingStore

store = SeatingStore()


def _update_job(
    wedding_id: str,
    job_id: str,
    status: str,
    step: str,
    mode: str,
    target_version: str,
    extra: Dict[str, Any] = None,
) -> None:
    pk, sk = f"WEDDING#{wedding_id}", f"JOB#{job_id}"
    existing = store.get_item(pk, sk) or {}
    history = existing.get("history", [])
    history.append({"step": step, "status": status, "ts": round(time.time(), 2)})

    item = {
        **existing,
        "PK": pk,
        "SK": sk,
        "wedding_id": wedding_id,
        "job_id": job_id,
        "mode": mode,
        "target_version": target_version,
        "status": status,
        "current_step": step,
        "history": history,
        "updated_at": int(time.time()),
    }
    if extra:
        item.update(extra)
    store.put_item(item)


def step_validate(event: Dict[str, Any]) -> Dict[str, Any]:
    """Step Functions State 1: ValidateInput."""
    wid = event["wedding_id"]
    jid = event["job_id"]
    mode = event["mode"]
    target_ver = event["target_version"]

    _update_job(wid, jid, "RUNNING", "VALIDATING", mode, target_ver)

    wedding = store.get_item(f"WEDDING#{wid}", "DATA#WEDDING")
    meta = store.get_item(f"WEDDING#{wid}", "METADATA#CURRENT")
    if not wedding or not meta:
        _update_job(wid, jid, "FAILED", "VALIDATING", mode, target_ver, {"error": "Session not found"})
        raise ValueError("Session not found")

    _update_job(wid, jid, "RUNNING", "SOLVING_PARALLEL", mode, target_ver)
    return {
        "wedding_id": wid,
        "job_id": jid,
        "mode": mode,
        "prev_version": meta["current_version"],
        "target_version": target_ver,
        "locked_tables": meta.get("locked_tables", []),
    }


def step_solve_branch(event: Dict[str, Any]) -> Dict[str, Any]:
    """
    Step Functions State 2 (Parallel Branch): SolverFunction.
    Never raises on INFEASIBLE — always returns a clean dict so Parallel stays green.
    """
    wid = event["wedding_id"]
    mode = event["mode"]
    profile = event["profile"]
    target_ver = event["target_version"]
    prev_ver = event["prev_version"]
    locked_tables = event.get("locked_tables", [])

    try:
        wedding_item = store.get_item(f"WEDDING#{wid}", "DATA#WEDDING")
        wedding = wedding_item["wedding"]

        if mode == "INITIAL":
            res = solve_initial(wedding, profile=profile)
        else:
            prev_plan = store.get_item(f"WEDDING#{wid}", f"PLAN#{prev_ver}")
            prev_assignment = prev_plan["assignment"]
            res = solve_repair(
                wedding=wedding,
                previous_assignment=prev_assignment,
                tier=profile,
                locked_tables=locked_tables,
            )

        if res["assignment"] is None:
            return {
                "profile": profile,
                "profile_name": res["profile_name"],
                "status": res["status"],  # Clean INFEASIBLE
                "solve_seconds": res["solve_seconds"],
                "plan_key": None,
                "kpis": None,
                "violation_count": None,
            }

        cand_sk = f"PLAN#{target_ver}#{profile}"
        store.put_item({
            "PK": f"WEDDING#{wid}",
            "SK": cand_sk,
            "wedding_id": wid,
            "version": target_ver,
            "mode": mode,
            "profile": profile,
            "profile_name": res["profile_name"],
            "status": res["status"],
            "solve_seconds": res["solve_seconds"],
            "assignment": res["assignment"],
            "validation": res["validation"],
        })

        return {
            "profile": profile,
            "profile_name": res["profile_name"],
            "status": res["status"],
            "solve_seconds": res["solve_seconds"],
            "plan_key": cand_sk,
            "kpis": res["validation"]["kpis"],
            "violation_count": res["validation"]["violation_count"],
        }
    except Exception as exc:
        return {
            "profile": profile,
            "profile_name": profile,
            "status": "ERROR",
            "error": str(exc),
            "plan_key": None,
            "kpis": None,
            "violation_count": None,
        }


def step_aggregate_and_commit(event: Dict[str, Any]) -> Dict[str, Any]:
    """Step Functions State 3: Aggregate candidates, pick default winner, idempotent commit."""
    wid = event["wedding_id"]
    jid = event["job_id"]
    mode = event["mode"]
    prev_ver = event["prev_version"]
    target_ver = event["target_version"]
    branches: List[Dict[str, Any]] = event["branch_results"]

    _update_job(wid, jid, "RUNNING", "AGGREGATING", mode, target_ver, {"branches": branches})

    feasible = {b["profile"]: b for b in branches if b.get("plan_key")}
    if not feasible:
        _update_job(
            wid, jid, "COMPLETED_INFEASIBLE", "COMPLETED", mode, target_ver,
            {"branches": branches, "error": "All candidate tiers were infeasible"},
        )
        return {"committed": False, "status": "ALL_INFEASIBLE", "branches": branches}

    # Winner priority: Initial -> C (Balanced+Fairness); Repair -> lowest feasible budget (P0 -> P10 -> P20)
    priority = ["C", "A", "B"] if mode == "INITIAL" else ["P0", "P10", "P20"]
    winner_profile = next((p for p in priority if p in feasible), next(iter(feasible)))
    winner_cand = store.get_item(f"WEDDING#{wid}", feasible[winner_profile]["plan_key"])

    # Persist committed snapshot PLAN#<version> with all 3 branch summaries for the Strategy Switcher
    store.put_item({
        "PK": f"WEDDING#{wid}",
        "SK": f"PLAN#{target_ver}",
        "wedding_id": wid,
        "version": target_ver,
        "mode": mode,
        "committed_profile": winner_profile,
        "profile_name": winner_cand["profile_name"],
        "status": winner_cand["status"],
        "solve_seconds": winner_cand["solve_seconds"],
        "assignment": winner_cand["assignment"],
        "validation": winner_cand["validation"],
        "candidate_summaries": branches,
    })

    ok = store.commit_version_idempotent(
        wedding_id=wid,
        expected_prev_version=prev_ver,
        new_version=target_ver,
        job_id=jid,
        committed_profile=winner_profile,
    )
    if not ok:
        _update_job(wid, jid, "FAILED", "AGGREGATING", mode, target_ver, {"error": "Version conflict"})
        raise RuntimeError("Conditional commit version conflict")

    _update_job(
        wid,
        jid,
        "COMPLETED",
        "COMPLETED",
        mode,
        target_ver,
        {
            "branches": branches,
            "committed_profile": winner_profile,
            "committed_version": target_ver,
        },
    )
    return {
        "committed": True,
        "committed_version": target_ver,
        "committed_profile": winner_profile,
        "branches": branches,
    }


def run_local_workflow(payload: Dict[str, Any]) -> None:
    """Executes the exact Step Functions Standard graph locally with 3 parallel threads."""
    try:
        ctx = step_validate(payload)
        profiles = list(INITIAL_PROFILES.keys()) if ctx["mode"] == "INITIAL" else list(REPAIR_TIERS.keys())
        branch_events = [{**ctx, "profile": p} for p in profiles]

        with ThreadPoolExecutor(max_workers=3) as pool:
            branch_results = list(pool.map(step_solve_branch, branch_events))

        step_aggregate_and_commit({**ctx, "branch_results": branch_results})
    except Exception as exc:
        _update_job(
            payload["wedding_id"],
            payload["job_id"],
            "FAILED",
            "FAILED",
            payload["mode"],
            payload["target_version"],
            {"error": str(exc)},
        )