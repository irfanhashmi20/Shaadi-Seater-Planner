import json
import os
import threading
import time
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, Optional

TTL_SECONDS = 7 * 24 * 3600
_LOCAL_LOCK = threading.Lock()
_LOCAL_DB_PATH = Path(os.environ.get("LOCAL_DB_PATH", ".local_dynamodb.json"))


def _to_dynamo(obj: Any) -> Any:
    if isinstance(obj, float):
        return Decimal(str(obj))
    if isinstance(obj, dict):
        return {k: _to_dynamo(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_to_dynamo(v) for v in obj]
    return obj


def _from_dynamo(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return int(obj) if obj % 1 == 0 else float(obj)
    if isinstance(obj, dict):
        return {k: _from_dynamo(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_from_dynamo(v) for v in obj]
    return obj


class SeatingStore:
    """Single-table DynamoDB store with transparent local file fallback."""

    def __init__(self):
        self.table_name = os.environ.get("TABLE_NAME")
        self.local_mode = not bool(self.table_name) or os.environ.get("LOCAL_MODE") == "1"
        self._table = None
        if not self.local_mode:
            import boto3
            self._table = boto3.resource("dynamodb").Table(self.table_name)

    def _load_local(self) -> Dict[str, Dict]:
        if not _LOCAL_DB_PATH.exists():
            return {}
        try:
            return json.loads(_LOCAL_DB_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _save_local(self, data: Dict[str, Dict]) -> None:
        _LOCAL_DB_PATH.write_text(json.dumps(data), encoding="utf-8")

    def put_item(self, item: Dict[str, Any]) -> None:
        item = dict(item)
        item.setdefault("expires_at", int(time.time()) + TTL_SECONDS)
        if self.local_mode:
            key = f"{item['PK']}|{item['SK']}"
            with _LOCAL_LOCK:
                db = self._load_local()
                db[key] = item
                self._save_local(db)
            return
        self._table.put_item(Item=_to_dynamo(item))

    def get_item(self, pk: str, sk: str) -> Optional[Dict[str, Any]]:
        if self.local_mode:
            key = f"{pk}|{sk}"
            with _LOCAL_LOCK:
                db = self._load_local()
                item = db.get(key)
                return json.loads(json.dumps(item)) if item else None
        res = self._table.get_item(Key={"PK": pk, "SK": sk})
        item = res.get("Item")
        return _from_dynamo(item) if item else None

    def commit_version_idempotent(
        self,
        wedding_id: str,
        expected_prev_version: str,
        new_version: str,
        job_id: str,
        committed_profile: str,
    ) -> bool:
        """
        Idempotent conditional commit on METADATA#CURRENT.
        Returns True if committed now OR if already committed by this exact job_id.
        """
        pk, sk = f"WEDDING#{wedding_id}", "METADATA#CURRENT"
        now = int(time.time())

        if self.local_mode:
            with _LOCAL_LOCK:
                db = self._load_local()
                key = f"{pk}|{sk}"
                meta = db.get(key)
                if not meta:
                    return False
                if meta.get("committed_job_id") == job_id:
                    return True  # Idempotent retry success
                if meta.get("current_version") != expected_prev_version:
                    return False
                meta["current_version"] = new_version
                meta["committed_job_id"] = job_id
                meta["committed_profile"] = committed_profile
                meta["updated_at"] = now
                meta["expires_at"] = now + TTL_SECONDS
                db[key] = meta
                self._save_local(db)
                return True

        from botocore.exceptions import ClientError

        try:
            self._table.update_item(
                Key={"PK": pk, "SK": sk},
                UpdateExpression=(
                    "SET current_version = :nv, committed_job_id = :jid, "
                    "committed_profile = :prof, updated_at = :now, expires_at = :exp"
                ),
                ConditionExpression="current_version = :prev OR committed_job_id = :jid",
                ExpressionAttributeValues=_to_dynamo({
                    ":nv": new_version,
                    ":jid": job_id,
                    ":prof": committed_profile,
                    ":now": now,
                    ":exp": now + TTL_SECONDS,
                    ":prev": expected_prev_version,
                }),
            )
            return True
        except ClientError as e:
            if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return False
            raise

    def update_metadata_fields(self, wedding_id: str, fields: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        pk, sk = f"WEDDING#{wedding_id}", "METADATA#CURRENT"
        now = int(time.time())
        fields = dict(fields)
        fields["updated_at"] = now
        fields["expires_at"] = now + TTL_SECONDS

        if self.local_mode:
            with _LOCAL_LOCK:
                db = self._load_local()
                key = f"{pk}|{sk}"
                meta = db.get(key)
                if not meta:
                    return None
                meta.update(fields)
                db[key] = meta
                self._save_local(db)
                return json.loads(json.dumps(meta))

        expr_parts = []
        attr_names = {}
        attr_vals = {}
        for idx, (k, v) in enumerate(fields.items()):
            nk, vk = f"#f{idx}", f":v{idx}"
            expr_parts.append(f"{nk} = {vk}")
            attr_names[nk] = k
            attr_vals[vk] = _to_dynamo(v)

        res = self._table.update_item(
            Key={"PK": pk, "SK": sk},
            UpdateExpression="SET " + ", ".join(expr_parts),
            ExpressionAttributeNames=attr_names,
            ExpressionAttributeValues=attr_vals,
            ReturnValues="ALL_NEW",
        )
        return _from_dynamo(res["Attributes"])