import time
from typing import Dict, List, Optional, Tuple
from ortools.sat.python import cp_model
from .venue import build_adjacency_map
from .validator import validate_and_score

INITIAL_PROFILES = {
    "A": {"name": "Warmth-First", "w_warm": 25, "w_aff": 10, "w_parity": 0},
    "B": {"name": "Cohesion-First", "w_warm": 2, "w_aff": 4000, "w_parity": 0},
    "C": {"name": "Balanced + Fairness", "w_warm": 10, "w_aff": 1200, "w_parity": 2},
}

REPAIR_TIERS = {
    "P0": {"name": "Zero-Move Packing", "max_people_moved": 0},
    "P10": {"name": "Low-Churn Repair (<=10)", "max_people_moved": 10},
    "P20": {"name": "Flexible Repair (<=20)", "max_people_moved": 20},
}

TIER_CHURN_MULTIPLIER = {
    "elder": 4,
    "toddler": 3,
    "vip": 3,
    "adult": 2,
    "friend": 1,
}


def _solve_core(
    wedding: Dict,
    w_warm: int,
    w_aff: int,
    w_parity: int,
    previous_assignment: Optional[Dict[str, str]] = None,
    locked_tables: Optional[List[str]] = None,
    max_people_moved: Optional[int] = None,
    use_stability_penalty: bool = False,
    max_det_time: float = 5.0,
    wall_time_cap: float = 15.0,
    seed: int = 42,
) -> Dict:
    t_start = time.perf_counter()
    tables = wedding["tables"]
    groups = wedding["groups"]
    rivals = wedding["rivals"]
    affinities = wedding.get("affinities", [])

    adj_map = build_adjacency_map(tables)
    locked_set = set(locked_tables or [])
    model = cp_model.CpModel()

    x: Dict[Tuple[str, str], cp_model.IntVar] = {}
    valid_tables: Dict[str, List[str]] = {}

    for g in groups:
        gid = g["group_id"]
        old_tid = previous_assignment.get(gid) if previous_assignment else None
        is_locked = bool(old_tid and old_tid in locked_set)

        allowed: List[str] = []
        for t in tables:
            tid = t["table_id"]
            if is_locked and tid != old_tid:
                continue
            if g["has_elder"] and t["draught_risk"]:
                continue
            if g["wheelchair_count"] > t["wheelchair_slots"]:
                continue
            allowed.append(tid)
            x[(gid, tid)] = model.new_bool_var(f"x_{gid}_{tid}")

        if not allowed:
            return {
                "status": "INFEASIBLE",
                "solve_seconds": round(time.perf_counter() - t_start, 2),
                "assignment": None,
                "validation": None,
            }
        valid_tables[gid] = allowed
        model.add(sum(x[(gid, tid)] for tid in allowed) == 1)

    for t in tables:
        tid = t["table_id"]
        unit_terms = [g["units"] * x[(g["group_id"], tid)] for g in groups if (g["group_id"], tid) in x]
        if unit_terms:
            model.add(sum(unit_terms) <= t["capacity_units"])

        wc_terms = [
            g["wheelchair_count"] * x[(g["group_id"], tid)]
            for g in groups
            if g["wheelchair_count"] > 0 and (g["group_id"], tid) in x
        ]
        if wc_terms:
            model.add(sum(wc_terms) <= t["wheelchair_slots"])

    for edge in rivals:
        g1, g2 = edge["g1"], edge["g2"]
        if g1 not in valid_tables or g2 not in valid_tables:
            continue
        for t1 in valid_tables[g1]:
            for t2 in adj_map[t1]:
                if (g2, t2) in x:
                    model.add(x[(g1, t1)] + x[(g2, t2)] <= 1)

    churn_terms = []
    moved_people_terms = []

    if previous_assignment:
        for g in groups:
            gid = g["group_id"]
            if gid not in previous_assignment:
                continue
            old_tid = previous_assignment[gid]

            for tid in valid_tables[gid]:
                model.add_hint(x[(gid, tid)], 1 if tid == old_tid else 0)

            moved_expr = (1 - x[(gid, old_tid)]) if (gid, old_tid) in x else 1
            moved_people_terms.append(g["size"] * moved_expr)

            if use_stability_penalty:
                mult = TIER_CHURN_MULTIPLIER.get(g["tier"], 2)
                churn_terms.append(g["size"] * mult * 5000 * moved_expr)

        if max_people_moved is not None:
            model.add(sum(moved_people_terms) <= max_people_moved)

    table_map = {t["table_id"]: t for t in tables}
    warmth_expr = sum(
        g["warmth_weight"] * g["size"] * table_map[tid]["warmth_score"] * x[(g["group_id"], tid)]
        for g in groups
        for tid in valid_tables[g["group_id"]]
    )

    aff_vars = []
    if w_aff > 0:
        for idx, edge in enumerate(affinities):
            g1, g2 = edge["g1"], edge["g2"]
            if g1 not in valid_tables or g2 not in valid_tables:
                continue
            a_var = model.new_bool_var(f"aff_{idx}")
            aff_vars.append(a_var)
            for t1 in valid_tables[g1]:
                neighbor_vars = [x[(g2, t2)] for t2 in adj_map[t1] if (g2, t2) in x]
                if neighbor_vars:
                    model.add(sum(neighbor_vars) >= a_var).only_enforce_if(x[(g1, t1)])
                else:
                    model.add(a_var == 0).only_enforce_if(x[(g1, t1)])

    parity_term = 0
    if w_parity > 0:
        bride_elders = [g for g in groups if g["has_elder"] and g["side"] == "bride"]
        groom_elders = [g for g in groups if g["has_elder"] and g["side"] == "groom"]
        n_b = sum(g["size"] for g in bride_elders)
        n_g = sum(g["size"] for g in groom_elders)
        if n_b > 0 and n_g > 0:
            s_b = sum(
                g["size"] * table_map[tid]["warmth_score"] * x[(g["group_id"], tid)]
                for g in bride_elders
                for tid in valid_tables[g["group_id"]]
            )
            s_g = sum(
                g["size"] * table_map[tid]["warmth_score"] * x[(g["group_id"], tid)]
                for g in groom_elders
                for tid in valid_tables[g["group_id"]]
            )
            parity_dev = model.new_int_var(0, 10 * n_b * n_g, "parity_dev")
            model.add(s_b * n_g - s_g * n_b <= parity_dev)
            model.add(s_g * n_b - s_b * n_g <= parity_dev)
            parity_term = w_parity * parity_dev

    objective = (
        w_warm * warmth_expr
        + (w_aff * sum(aff_vars) if aff_vars else 0)
        - parity_term
        - (sum(churn_terms) if churn_terms else 0)
    )
    model.maximize(objective)

    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    solver.parameters.random_seed = seed
    solver.parameters.max_deterministic_time = max_det_time
    solver.parameters.max_time_in_seconds = wall_time_cap

    status_code = solver.solve(model)
    status_name = solver.status_name(status_code)
    elapsed = round(time.perf_counter() - t_start, 2)

    if status_code not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {
            "status": status_name,
            "solve_seconds": elapsed,
            "assignment": None,
            "validation": None,
        }

    assignment: Dict[str, str] = {}
    for g in groups:
        gid = g["group_id"]
        for tid in valid_tables[gid]:
            if solver.value(x[(gid, tid)]) == 1:
                assignment[gid] = tid
                break

    validation = validate_and_score(
        wedding=wedding,
        assignment=assignment,
        previous_assignment=previous_assignment,
        locked_tables=locked_tables,
    )

    return {
        "status": status_name,
        "solve_seconds": elapsed,
        "assignment": assignment,
        "validation": validation,
    }


def solve_initial(wedding: Dict, profile: str = "C", max_det_time: float = 5.0) -> Dict:
    cfg = INITIAL_PROFILES[profile]
    res = _solve_core(
        wedding=wedding,
        w_warm=cfg["w_warm"],
        w_aff=cfg["w_aff"],
        w_parity=cfg["w_parity"],
        max_det_time=max_det_time,
    )
    res["profile"] = profile
    res["profile_name"] = cfg["name"]
    return res


def solve_repair(
    wedding: Dict,
    previous_assignment: Dict[str, str],
    tier: Optional[str] = "P10",
    max_people_moved: Optional[int] = None,
    locked_tables: Optional[List[str]] = None,
    use_stability_penalty: bool = True,
    max_det_time: float = 5.0,
) -> Dict:
    if tier is not None and max_people_moved is None:
        max_people_moved = REPAIR_TIERS[tier]["max_people_moved"]

    cfg = INITIAL_PROFILES["C"]
    res = _solve_core(
        wedding=wedding,
        w_warm=cfg["w_warm"],
        w_aff=cfg["w_aff"],
        w_parity=cfg["w_parity"],
        previous_assignment=previous_assignment,
        locked_tables=locked_tables,
        max_people_moved=max_people_moved,
        use_stability_penalty=use_stability_penalty,
        max_det_time=max_det_time,
    )
    res["profile"] = tier or "BASELINE"
    res["profile_name"] = REPAIR_TIERS[tier]["name"] if tier in REPAIR_TIERS else "No-Stability Re-Solve"
    return res