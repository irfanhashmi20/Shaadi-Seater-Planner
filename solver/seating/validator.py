from typing import Dict, List, Optional
from .venue import build_adjacency_map, group_units


def validate_and_score(
    wedding: Dict,
    assignment: Dict[str, str],
    previous_assignment: Optional[Dict[str, str]] = None,
    locked_tables: Optional[List[str]] = None,
) -> Dict:
    """Independently verify all hard constraints and compute plan KPIs."""
    tables = wedding["tables"]
    groups = wedding["groups"]
    rivals = wedding["rivals"]
    affinities = wedding.get("affinities", [])

    table_map = {t["table_id"]: t for t in tables}
    group_map = {g["group_id"]: g for g in groups}
    adj_map = build_adjacency_map(tables)
    locked_set = set(locked_tables or [])

    violations: List[str] = []
    table_units: Dict[str, int] = {t["table_id"]: 0 for t in tables}
    table_wc: Dict[str, int] = {t["table_id"]: 0 for t in tables}

    for g in groups:
        gid = g["group_id"]
        tid = assignment.get(gid)
        if tid not in table_map:
            violations.append(f"Group {gid} missing or invalid table {tid}")
            continue

        t = table_map[tid]
        table_units[tid] += group_units(g["size"], g["wheelchair_count"])
        table_wc[tid] += g["wheelchair_count"]

        if g["has_elder"] and t["draught_risk"]:
            violations.append(f"Elder group {gid} placed at draught table {tid}")

        if previous_assignment and gid in previous_assignment:
            old_tid = previous_assignment[gid]
            if old_tid in locked_set and tid != old_tid:
                violations.append(f"Locked group {gid} moved out of {old_tid} -> {tid}")

    for t in tables:
        tid = t["table_id"]
        if table_units[tid] > t["capacity_units"]:
            violations.append(f"Table {tid} over capacity: {table_units[tid]}/{t['capacity_units']}")
        if table_wc[tid] > t["wheelchair_slots"]:
            violations.append(f"Table {tid} over wheelchair slots: {table_wc[tid]}/{t['wheelchair_slots']}")

    for edge in rivals:
        g1, g2 = edge["g1"], edge["g2"]
        t1, t2 = assignment.get(g1), assignment.get(g2)
        if t1 and t2 and t2 in adj_map.get(t1, set()):
            violations.append(f"Rivals {g1} ({t1}) and {g2} ({t2}) on same/adjacent tables")

    bride_w, bride_n, groom_w, groom_n = 0, 0, 0, 0
    weighted_warmth = 0
    for g in groups:
        tid = assignment.get(g["group_id"])
        if tid not in table_map:
            continue
        w = table_map[tid]["warmth_score"]
        weighted_warmth += g["warmth_weight"] * g["size"] * w
        if g["has_elder"]:
            if g["side"] == "bride":
                bride_w += g["size"] * w
                bride_n += g["size"]
            else:
                groom_w += g["size"] * w
                groom_n += g["size"]

    affinities_met = 0
    for edge in affinities:
        t1 = assignment.get(edge["g1"])
        t2 = assignment.get(edge["g2"])
        if t1 and t2 and t2 in adj_map.get(t1, set()):
            affinities_met += 1

    bride_avg = round(bride_w / bride_n, 2) if bride_n else 0.0
    groom_avg = round(groom_w / groom_n, 2) if groom_n else 0.0
    parity_gap = round(abs(bride_avg - groom_avg), 2)

    people_moved = 0
    groups_moved = 0
    moved_details: List[Dict] = []
    if previous_assignment:
        for gid, old_tid in previous_assignment.items():
            new_tid = assignment.get(gid)
            if new_tid and new_tid != old_tid and gid in group_map:
                sz = group_map[gid]["size"]
                people_moved += sz
                groups_moved += 1
                moved_details.append({
                    "group_id": gid,
                    "label": group_map[gid]["label"],
                    "tier": group_map[gid]["tier"],
                    "size": sz,
                    "from_table": old_tid,
                    "to_table": new_tid,
                })

    return {
        "valid": len(violations) == 0,
        "violation_count": len(violations),
        "violations": violations,
        "kpis": {
            "total_guests": sum(g["size"] for g in groups),
            "weighted_warmth": weighted_warmth,
            "bride_elder_avg_warmth": bride_avg,
            "groom_elder_avg_warmth": groom_avg,
            "side_parity_gap": parity_gap,
            "affinities_met": affinities_met,
            "affinities_total": len(affinities),
            "people_moved": people_moved,
            "groups_moved": groups_moved,
        },
        "moved_details": moved_details,
    }