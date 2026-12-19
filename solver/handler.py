import json
import os
import sys
from pathlib import Path
from typing import Any, Dict

# Ensure imports resolve both in AWS Lambda (/var/task) and local repo runs
_ROOT = Path(__file__).resolve().parent.parent
for _sub in ("api", "solver"):
    _p = str(_ROOT / _sub)
    if os.path.isdir(_p) and _p not in sys.path:
        sys.path.insert(0, _p)

from workflow import (  # noqa: E402
    _update_job,
    step_aggregate_and_commit,
    step_solve_branch,
    step_validate,
)


def _extract_error_message(event: Dict[str, Any]) -> str:
    err_info = event.get("error_info") or event.get("Error") or {}
    if isinstance(err_info, dict):
        cause = err_info.get("Cause")
        if isinstance(cause, str):
            try:
                parsed = json.loads(cause)
                if isinstance(parsed, dict) and parsed.get("errorMessage"):
                    return str(parsed["errorMessage"])
            except json.JSONDecodeError:
                return cause
            return cause
        if err_info.get("Error"):
            return str(err_info["Error"])
    return str(event.get("error") or err_info or "Step Functions execution failed")


def validate_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Step Functions State 1: ValidateInput."""
    return step_validate(event)


def solve_branch_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Step Functions State 2 (Parallel Branch): Solve a single profile (A/B/C or P0/P10/P20)."""
    return step_solve_branch(event)


def aggregate_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Step Functions State 3: Aggregate parallel candidates and perform idempotent DynamoDB commit."""
    return step_aggregate_and_commit(event)


def fail_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Step Functions Catch fallback: Persist FAILED status so UI polling exits cleanly."""
    wid = event.get("wedding_id")
    jid = event.get("job_id")
    mode = event.get("mode", "INITIAL")
    target_ver = event.get("target_version", "0001")
    message = _extract_error_message(event)

    if wid and jid:
        _update_job(
            wedding_id=wid,
            job_id=jid,
            status="FAILED",
            step="FAILED",
            mode=mode,
            target_version=target_ver,
            extra={"error": message},
        )
    return {
        "failed": True,
        "wedding_id": wid,
        "job_id": jid,
        "error": message,
    }


def lambda_handler(event: Dict[str, Any], context: Any = None) -> Dict[str, Any]:
    """Optional unified router if invoked with an explicit 'task' key."""
    task = event.get("task")
    if task == "validate":
        return validate_handler(event, context)
    if task == "solve_branch":
        return solve_branch_handler(event, context)
    if task == "aggregate":
        return aggregate_handler(event, context)
    if task == "fail":
        return fail_handler(event, context)
    raise ValueError(f"Unknown workflow task: {task!r}")