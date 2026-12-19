import math
from typing import Dict, List, Set, Tuple

TABLE_CAPACITY_SEATS = 10
TABLE_CAPACITY_UNITS = TABLE_CAPACITY_SEATS * 2  # 20 units (standard=2, wheelchair=3)
ADJACENCY_RADIUS = 145.0  # Self + orthogonal (100) + diagonal (~141.4)


def build_venue() -> List[Dict]:
    """Deterministic 48-table (480-seat) winter wedding hall layout."""
    tables: List[Dict] = []
    wheelchair_cols = {0, 3, 4, 7}
    warmth_by_row = {0: 10, 1: 9, 2: 8, 3: 7, 4: 4, 5: 2}

    idx = 1
    for r in range(6):
        for c in range(8):
            draught = r >= 4
            is_wc_table = (not draught) and (c in wheelchair_cols)
            center_bonus = 1 if (not draught and 2 <= c <= 5 and r <= 1) else 0
            warmth = min(10, warmth_by_row[r] + center_bonus)

            tables.append({
                "table_id": f"T{idx:02d}",
                "row": r,
                "col": c,
                "x": 100 + c * 100,
                "y": 120 + r * 100,
                "capacity_seats": TABLE_CAPACITY_SEATS,
                "capacity_units": TABLE_CAPACITY_UNITS,
                "warmth_score": warmth,
                "draught_risk": draught,
                "wheelchair_slots": 2 if is_wc_table else 0,
                "zone": "near_door" if draught else ("indoor_heated" if r <= 1 else "tent_warm"),
            })
            idx += 1
    return tables


def _table_coords(t: Dict) -> Tuple[float, float]:
    """Return (x, y) coordinates, falling back to grid row/col for dynamic venues."""
    x = t.get("x")
    y = t.get("y")
    if x is None:
        x = 100 + int(t.get("col", 0)) * 100
    if y is None:
        y = 120 + int(t.get("row", 0)) * 100
    return float(x), float(y)


def are_adjacent(t1: Dict, t2: Dict) -> bool:
    """Single source of truth for spatial adjacency (symmetric, includes t1 == t2)."""
    x1, y1 = _table_coords(t1)
    x2, y2 = _table_coords(t2)
    return math.hypot(x1 - x2, y1 - y2) <= ADJACENCY_RADIUS


def build_adjacency_map(tables: List[Dict]) -> Dict[str, Set[str]]:
    """Precompute symmetric adjacency map {table_id: set(adjacent_table_ids)}."""
    adj: Dict[str, Set[str]] = {t["table_id"]: set() for t in tables}
    for i, t1 in enumerate(tables):
        for t2 in tables[i:]:
            if are_adjacent(t1, t2):
                adj[t1["table_id"]].add(t2["table_id"])
                adj[t2["table_id"]].add(t1["table_id"])
    return adj


def group_units(size: int, wheelchair_count: int) -> int:
    """Scaled integer seat units: standard guest=2, wheelchair user=3."""
    return 2 * size + wheelchair_count