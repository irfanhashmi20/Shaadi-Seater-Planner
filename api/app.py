import copy
import json
import os
import threading
import time
import uuid
from typing import Any, Dict, Optional

from seating.generator import (
    build_custom_wedding,
    build_hero_late_rsvp,
    generate_wedding,
)
from seating.venue import group_units
from store import SeatingStore
from workflow import run_local_workflow

store = SeatingStore()


def _resp(status_code: int, body: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body),
    }


def _parse_body(event: Dict[str, Any]) -> Dict[str, Any]:
    raw = event.get("body")
    if not raw:
        return {}
    return json.loads(raw) if isinstance(raw, str) else raw


def _opt_int(val: Any, default: Optional[int] = None) -> Optional[int]:
    if val is None or val == "":
        return default
    return int(val)


def _create_wedding_from_body(body: Dict[str, Any]) -> Dict[str, Any]:
    """Route POST /session payload to either a custom guest list or dynamic generator."""
    raw_groups = body.get("groups")
    if isinstance(raw_groups, list) and len(raw_groups) > 0:
        return build_custom_wedding(
            raw_groups=raw_groups,
            raw_rivals=body.get("rivals"),
            raw_affinities=body.get("affinities"),
            seats_per_table=_opt_int(body.get("seats_per_table"), 10) or 10,
            draught_rows=_opt_int(body.get("draught_rows"), None),
        )

    elder_ratio_raw = body.get("elder_ratio")
    elder_ratio = float(elder_ratio_raw) if elder_ratio_raw not in (None, "") else 0.35

    return generate_wedding(
        seed=_opt_int(body.get("seed"), 42) or 42,
        target_guests=_opt_int(body.get("target_guests"), 400) or 400,
        seats_per_table=_opt_int(body.get("seats_per_table"), 10) or 10,
        draught_rows=_opt_int(body.get("draught_rows"), None),
        rival_pairs=_opt_int(body.get("rival_pairs"), None),
        wheelchair_users=_opt_int(body.get("wheelchair_users"), None),
        elder_ratio=elder_ratio,
    )


def _start_workflow(payload: Dict[str, Any]) -> str:
    """Starts AWS Step Functions in cloud, or local parallel executor on Windows."""
    sm_arn = os.environ.get("STATE_MACHINE_ARN")
    if sm_arn and os.environ.get("LOCAL_MODE") != "1":
        import boto3
        sfn = boto3.client("stepfunctions")
        res = sfn.start_execution(
            stateMachineArn=sm_arn,
            name=f"{payload['wedding_id']}-{payload['job_id']}",
            input=json.dumps(payload),
        )
        return res["executionArn"]

    threading.Thread(target=run_local_workflow, args=(payload,), daemon=True).start()
    return f"local:execution:{payload['wedding_id']}:{payload['job_id']}"


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    route = event.get("routeKey", "")
    params = event.get("pathParameters") or {}

    if route == "GET /health":
        return _resp(200, {
            "ok": True,
            "mode": "local" if store.local_mode else "aws",
            "ts": int(time.time()),
        })

    if route == "POST /session":
        body = _parse_body(event)
        try:
            wedding = _create_wedding_from_body(body)
        except (ValueError, TypeError) as exc:
            return _resp(400, {"error": str(exc)})

        wedding_id = f"w-{uuid.uuid4().hex[:10]}"
        now = int(time.time())

        store.put_item({
            "PK": f"WEDDING#{wedding_id}",
            "SK": "DATA#WEDDING",
            "wedding_id": wedding_id,
            "wedding": wedding,
            "rsvp_count": 0,
            "recent_group_ids": [],
        })
        store.put_item({
            "PK": f"WEDDING#{wedding_id}",
            "SK": "METADATA#CURRENT",
            "wedding_id": wedding_id,
            "current_version": "0000",
            "committed_job_id": "INIT",
            "committed_profile": None,
            "locked_tables": [],
            "created_at": now,
        })
        return _resp(201, {
            "wedding_id": wedding_id,
            "current_version": "0000",
            "stats": wedding["stats"],
            "wedding": wedding,
        })

    if route == "POST /solve":
        body = _parse_body(event)
        wid = body.get("wedding_id")
        meta = store.get_item(f"WEDDING#{wid}", "METADATA#CURRENT") if wid else None
        if not meta:
            return _resp(404, {"error": "Session not found"})

        next_ver = f"{int(meta['current_version']) + 1:04d}"
        job_id = f"job-{uuid.uuid4().hex[:8]}"
        payload = {
            "wedding_id": wid,
            "job_id": job_id,
            "mode": "INITIAL",
            "target_version": next_ver,
        }
        store.put_item({
            "PK": f"WEDDING#{wid}",
            "SK": f"JOB#{job_id}",
            "wedding_id": wid,
            "job_id": job_id,
            "mode": "INITIAL",
            "target_version": next_ver,
            "status": "QUEUED",
            "current_step": "QUEUED",
            "history": [{"step": "QUEUED", "status": "QUEUED", "ts": round(time.time(), 2)}],
        })
        exec_arn = _start_workflow(payload)
        return _resp(202, {
            "wedding_id": wid,
            "job_id": job_id,
            "mode": "INITIAL",
            "target_version": next_ver,
            "execution_arn": exec_arn,
        })

    if route == "POST /rsvp":
        body = _parse_body(event)
        wid = body.get("wedding_id")
        meta = store.get_item(f"WEDDING#{wid}", "METADATA#CURRENT") if wid else None
        data_item = store.get_item(f"WEDDING#{wid}", "DATA#WEDDING") if wid else None
        if not meta or not data_item:
            return _resp(404, {"error": "Session not found"})
        if meta["current_version"] == "0000":
            return _resp(400, {"error": "Run initial solve before simulating a late RSVP"})

        if "locked_tables" in body:
            store.update_metadata_fields(wid, {"locked_tables": list(body["locked_tables"])})

        wedding = copy.deepcopy(data_item["wedding"])
        rsvp_count = int(data_item.get("rsvp_count", 0))

        if rsvp_count == 0 and not body.get("label"):
            # First click with no custom label runs the calibrated Hero Late-RSVP scenario
            rsvp = build_hero_late_rsvp(wedding)
            new_group = rsvp["new_group"]
            new_rivals = rsvp["new_rivals"]
        else:
            new_gid = f"G{len(wedding['groups']) + 1:03d}"
            size = int(body.get("size", 4))
            has_elder = bool(body.get("has_elder", True))
            wc = int(body.get("wheelchair_count", 0))
            new_group = {
                "group_id": new_gid,
                "label": body.get("label", f"Late RSVP Family #{rsvp_count + 1}"),
                "side": body.get("side", "groom" if rsvp_count % 2 else "bride"),
                "size": size,
                "has_elder": has_elder,
                "wheelchair_count": wc,
                "units": group_units(size, wc),
                "tier": "elder" if has_elder else "adult",
                "warmth_weight": 10 if has_elder else 5,
            }
            new_rivals = []

        wedding["groups"].append(new_group)
        wedding["rivals"].extend(new_rivals)
        wedding["stats"]["total_guests"] += new_group["size"]
        wedding["stats"]["total_groups"] = len(wedding["groups"])
        wedding["stats"]["rival_pairs"] = len(wedding["rivals"])
        if new_group["has_elder"]:
            wedding["stats"]["elder_group_people"] = (
                wedding["stats"].get("elder_group_people", 0) + new_group["size"]
            )
        if new_group["wheelchair_count"] > 0:
            wedding["stats"]["wheelchair_users"] = (
                wedding["stats"].get("wheelchair_users", 0) + new_group["wheelchair_count"]
            )

        recent_ids = list(data_item.get("recent_group_ids", []))
        recent_ids.append(new_group["group_id"])
        store.put_item({
            **data_item,
            "wedding": wedding,
            "rsvp_count": rsvp_count + 1,
            "recent_group_ids": recent_ids,
        })

        next_ver = f"{int(meta['current_version']) + 1:04d}"
        job_id = f"job-{uuid.uuid4().hex[:8]}"
        payload = {
            "wedding_id": wid,
            "job_id": job_id,
            "mode": "REPAIR",
            "target_version": next_ver,
        }
        store.put_item({
            "PK": f"WEDDING#{wid}",
            "SK": f"JOB#{job_id}",
            "wedding_id": wid,
            "job_id": job_id,
            "mode": "REPAIR",
            "target_version": next_ver,
            "status": "QUEUED",
            "current_step": "QUEUED",
            "new_group": new_group,
            "history": [{"step": "QUEUED", "status": "QUEUED", "ts": round(time.time(), 2)}],
        })
        exec_arn = _start_workflow(payload)
        return _resp(202, {
            "wedding_id": wid,
            "job_id": job_id,
            "mode": "REPAIR",
            "target_version": next_ver,
            "new_group": new_group,
            "new_rivals": new_rivals,
            "execution_arn": exec_arn,
        })

    if route == "GET /status/{weddingId}/{jobId}":
        wid, jid = params["weddingId"], params["jobId"]
        job = store.get_item(f"WEDDING#{wid}", f"JOB#{jid}")
        if not job:
            return _resp(404, {"error": "Job not found"})
        return _resp(200, job)

    if route == "GET /plan/{weddingId}":
        wid = params["weddingId"]
        meta = store.get_item(f"WEDDING#{wid}", "METADATA#CURRENT")
        data_item = store.get_item(f"WEDDING#{wid}", "DATA#WEDDING")
        if not meta or not data_item:
            return _resp(404, {"error": "Session not found"})

        ver = meta["current_version"]
        plan = store.get_item(f"WEDDING#{wid}", f"PLAN#{ver}") if ver != "0000" else None
        return _resp(200, {
            "wedding_id": wid,
            "current_version": ver,
            "committed_profile": meta.get("committed_profile"),
            "locked_tables": meta.get("locked_tables", []),
            "recent_group_ids": data_item.get("recent_group_ids", []),
            "rsvp_count": data_item.get("rsvp_count", 0),
            "wedding": data_item["wedding"],
            "plan": plan,
        })

    if route == "POST /commit":
        body = _parse_body(event)
        wid = body.get("wedding_id")
        profile = body.get("profile")
        meta = store.get_item(f"WEDDING#{wid}", "METADATA#CURRENT") if wid else None
        if not meta:
            return _resp(404, {"error": "Session not found"})

        ver = body.get("version") or meta["current_version"]
        cand = store.get_item(f"WEDDING#{wid}", f"PLAN#{ver}#{profile}")
        current_plan = store.get_item(f"WEDDING#{wid}", f"PLAN#{ver}")
        if not cand or not current_plan:
            return _resp(404, {"error": f"Candidate {profile} for version {ver} not found"})

        updated_plan = {
            **current_plan,
            "committed_profile": profile,
            "profile_name": cand["profile_name"],
            "status": cand["status"],
            "solve_seconds": cand["solve_seconds"],
            "assignment": cand["assignment"],
            "validation": cand["validation"],
        }
        store.put_item(updated_plan)
        store.update_metadata_fields(wid, {"committed_profile": profile})
        return _resp(200, {
            "wedding_id": wid,
            "current_version": ver,
            "committed_profile": profile,
            "plan": updated_plan,
        })

    if route == "POST /locks":
        body = _parse_body(event)
        wid = body.get("wedding_id")
        locked = list(body.get("locked_tables", []))
        meta = store.update_metadata_fields(wid, {"locked_tables": locked}) if wid else None
        if not meta:
            return _resp(404, {"error": "Session not found"})
        return _resp(200, {"wedding_id": wid, "locked_tables": meta["locked_tables"]})

    return _resp(404, {"error": f"Unhandled route: {route}"})