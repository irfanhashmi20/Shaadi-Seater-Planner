import math
import random
from typing import Any, Dict, List, Optional, Set, Tuple
from .venue import build_venue, group_units

BRIDE_SURNAMES = [
    "Sharma", "Kapoor", "Malhotra", "Khanna", "Verma", "Bhatia", "Sethi", "Chopra",
    "Arora", "Tandon", "Sood", "Nayar",
]
GROOM_SURNAMES = [
    "Mehta", "Agarwal", "Gupta", "Joshi", "Rastogi", "Srivastava", "Sinha", "Bansal",
    "Mittal", "Kulkarni", "Tiwari", "Saxena",
]

TIER_WARMTH_WEIGHT = {
    "elder": 10,
    "toddler": 7,
    "vip": 6,
    "adult": 4,
    "friend": 2,
}

BASE_RIVAL_SPECS = [
    (
        ("Ramesh Uncle (Bride)", "bride", 4, True, 0, "elder", 10),
        ("Suresh Uncle (Bride)", "bride", 4, True, 0, "elder", 10),
        "Feuding brothers (property dispute)",
    ),
    (
        ("Mahesh Chacha (Groom)", "groom", 4, True, 1, "elder", 10),
        ("Dinesh Tauji (Groom)", "groom", 3, True, 0, "elder", 10),
        "Feuding uncles (business fallout)",
    ),
    (
        ("Vikram Mama (Bride)", "bride", 3, False, 0, "vip", 6),
        ("Rajesh Fufa (Groom)", "groom", 4, False, 0, "vip", 6),
        "Old politics argument",
    ),
    (
        ("Neha Bua (Bride)", "bride", 3, True, 0, "elder", 10),
        ("Sunita Mausi (Groom)", "groom", 3, True, 0, "elder", 10),
        "Wedding menu disagreement",
    ),
    (
        ("Harish Nana (Bride)", "bride", 3, True, 1, "elder", 10),
        ("Prakash Dada (Groom)", "groom", 3, True, 0, "elder", 10),
        "Cricket match rivalry",
    ),
    (
        ("Arjun & College Crew", "bride", 4, False, 0, "friend", 2),
        ("Kabir & Ex-Roommates", "groom", 4, False, 0, "friend", 2),
        "College rivalry",
    ),
]


def _pick_columns(target_guests: int, seats_per_table: int) -> int:
    min_tables = math.ceil(target_guests / max(1, seats_per_table * 0.82))
    if min_tables <= 16:
        return 4
    if min_tables <= 30:
        return 6
    if min_tables <= 64:
        return 8
    return 10


def _wc_aisle_columns(cols: int) -> Set[int]:
    half = cols // 2
    return {0, max(0, half - 1), min(cols - 1, half), cols - 1}


def _build_dynamic_venue(
    rows: int,
    cols: int,
    seats_per_table: int = 10,
    draught_rows: int = 2,
) -> List[Dict[str, Any]]:
    """Build a symmetrical winter banquet hall of arbitrary rows x cols."""
    rows = max(2, rows)
    cols = max(2, cols)
    draught_rows = max(0, min(draught_rows, rows - 1))
    warm_rows = rows - draught_rows
    wc_cols = _wc_aisle_columns(cols)
    inner_warm_cut = max(1, math.ceil(warm_rows / 2))

    tables: List[Dict[str, Any]] = []
    idx = 1
    for r in range(rows):
        is_draught = r >= warm_rows
        for c in range(cols):
            if is_draught:
                zone = "entrance_draught"
                depth_from_door = (rows - 1) - r
                center_dist = abs(c - (cols - 1) / 2)
                warmth = 2 if depth_from_door == 0 and center_dist <= cols * 0.3 else (3 if depth_from_door == 0 else 4)
                wc_slots = 0
            else:
                zone = "indoor_heated" if r < inner_warm_cut else "tent_warm"
                frac = r / max(1, warm_rows - 1) if warm_rows > 1 else 0.0
                base_warmth = round(10 - frac * 2.4)
                # Slight radiant bonus near stage heaters
                edge_boost = 1 if (r <= 1 and c in {0, 1, cols - 2, cols - 1}) else 0
                warmth = max(7, min(10, base_warmth + (edge_boost if base_warmth < 10 else 0)))
                wc_slots = 2 if c in wc_cols else 0

            tables.append({
                "table_id": f"T{idx:02d}",
                "row": r,
                "col": c,
                "zone": zone,
                "warmth_score": warmth,
                "draught_risk": is_draught,
                "capacity_seats": seats_per_table,
                "capacity_units": seats_per_table * 2,
                "wheelchair_slots": wc_slots,
            })
            idx += 1
    return tables


def _compute_stats(
    tables: List[Dict[str, Any]],
    groups: List[Dict[str, Any]],
    rivals: List[Dict[str, Any]],
    affinities: List[Dict[str, Any]],
) -> Dict[str, Any]:
    total_people = sum(g["size"] for g in groups)
    elder_people = sum(g["size"] for g in groups if g["has_elder"])
    total_wc = sum(g["wheelchair_count"] for g in groups)
    warm_seats = sum(t["capacity_seats"] for t in tables if not t["draught_risk"])
    warm_wc_slots = sum(t["wheelchair_slots"] for t in tables if not t["draught_risk"])
    total_seats = sum(t["capacity_seats"] for t in tables)
    rows = max((t["row"] for t in tables), default=0) + 1
    cols = max((t["col"] for t in tables), default=0) + 1
    draught_rows = len({t["row"] for t in tables if t["draught_risk"]})
    seats_per_table = tables[0]["capacity_seats"] if tables else 10

    return {
        "total_guests": total_people,
        "total_groups": len(groups),
        "total_tables": len(tables),
        "total_seats": total_seats,
        "rows": rows,
        "cols": cols,
        "seats_per_table": seats_per_table,
        "draught_rows": draught_rows,
        "elder_group_people": elder_people,
        "wheelchair_users": total_wc,
        "warm_seats": warm_seats,
        "warm_wc_slots": warm_wc_slots,
        "rival_pairs": len(rivals),
        "affinity_pairs": len(affinities),
    }


def _generate_hero_400(seed: int = 42) -> Dict[str, Any]:
    """Exact bit-for-bit 400-guest Hero preset matching the calibrated benchmark."""
    rng = random.Random(seed)
    tables = build_venue()
    groups: List[Dict[str, Any]] = []
    rivals: List[Dict[str, Any]] = []
    affinities: List[Dict[str, Any]] = []

    total_people = 0
    gid_num = 1

    def add_group(
        label: str,
        side: str,
        size: int,
        has_elder: bool,
        wc: int,
        tier: str,
        warmth_weight: int,
    ) -> str:
        nonlocal total_people, gid_num
        gid = f"G{gid_num:03d}"
        gid_num += 1
        groups.append({
            "group_id": gid,
            "label": label,
            "side": side,
            "size": size,
            "has_elder": has_elder,
            "wheelchair_count": wc,
            "units": group_units(size, wc),
            "tier": tier,
            "warmth_weight": warmth_weight,
        })
        total_people += size
        return gid

    for g1_spec, g2_spec, reason in BASE_RIVAL_SPECS:
        g1 = add_group(*g1_spec)
        g2 = add_group(*g2_spec)
        rivals.append({"g1": g1, "g2": g2, "reason": reason})

    elder_ids: Dict[str, List[str]] = {"bride": [], "groom": []}
    for side, surnames in [("bride", BRIDE_SURNAMES[:8]), ("groom", GROOM_SURNAMES[:8])]:
        for i in range(18):
            size = rng.choice([2, 3, 4, 5])
            wc = 1 if i < 5 else 0
            gid = add_group(
                label=f"{surnames[i % len(surnames)]} Elders #{i + 1}",
                side=side,
                size=size,
                has_elder=True,
                wc=wc,
                tier="elder",
                warmth_weight=10,
            )
            elder_ids[side].append(gid)

    toddler_ids: List[str] = []
    for i in range(14):
        side = "bride" if i % 2 == 0 else "groom"
        surnames = BRIDE_SURNAMES[:8] if side == "bride" else GROOM_SURNAMES[:8]
        size = rng.choice([3, 4, 5])
        gid = add_group(
            label=f"{surnames[i % len(surnames)]} Young Family #{i + 1}",
            side=side,
            size=size,
            has_elder=False,
            wc=0,
            tier="toddler",
            warmth_weight=7,
        )
        toddler_ids.append(gid)

    flex_ids: List[str] = []
    flex_idx = 1
    while total_people < 400:
        rem = 400 - total_people
        size = rem if rem <= 4 else min(rem, rng.choice([2, 3, 4, 5]))
        side = "bride" if flex_idx % 2 == 0 else "groom"
        tier = "friend" if flex_idx % 3 != 0 else "adult"
        surnames = BRIDE_SURNAMES[:8] if side == "bride" else GROOM_SURNAMES[:8]
        label = (
            f"{'Bride' if side == 'bride' else 'Groom'} Friends #{flex_idx}"
            if tier == "friend"
            else f"{surnames[flex_idx % len(surnames)]} Cousins #{flex_idx}"
        )
        gid = add_group(
            label=label,
            side=side,
            size=size,
            has_elder=False,
            wc=0,
            tier=tier,
            warmth_weight=2 if tier == "friend" else 4,
        )
        flex_ids.append(gid)
        flex_idx += 1

    for i in range(0, 12, 2):
        affinities.append({"g1": elder_ids["bride"][i], "g2": elder_ids["bride"][i + 1], "label": "Extended bride family"})
        affinities.append({"g1": elder_ids["groom"][i], "g2": elder_ids["groom"][i + 1], "label": "Extended groom family"})
    for i in range(0, min(10, len(toddler_ids) - 1), 2):
        affinities.append({"g1": toddler_ids[i], "g2": toddler_ids[i + 1], "label": "Parent friends"})
    for i in range(0, min(10, len(flex_ids) - 1), 2):
        affinities.append({"g1": flex_ids[i], "g2": flex_ids[i + 1], "label": "College circle"})

    return {
        "seed": seed,
        "mode": "preset_hero_400",
        "tables": tables,
        "groups": groups,
        "rivals": rivals,
        "affinities": affinities,
        "stats": _compute_stats(tables, groups, rivals, affinities),
    }


def generate_wedding(
    seed: int = 42,
    target_guests: int = 400,
    seats_per_table: int = 10,
    draught_rows: Optional[int] = None,
    rival_pairs: Optional[int] = None,
    wheelchair_users: Optional[int] = None,
    elder_ratio: float = 0.35,
    slack_ratio: float = 0.18,
) -> Dict[str, Any]:
    """Generate a deterministic winter wedding dataset for any hall configuration."""
    target_guests = max(30, min(600, int(target_guests)))
    seats_per_table = max(6, min(12, int(seats_per_table)))

    # Keep the default 400-guest Hero preset bit-for-bit identical
    if (
        target_guests == 400
        and seats_per_table == 10
        and draught_rows in (None, 2)
        and rival_pairs in (None, 6)
        and wheelchair_users is None
        and abs(elder_ratio - 0.35) < 1e-6
    ):
        return _generate_hero_400(seed=seed)

    rng = random.Random(seed)
    max_group_size = min(5, seats_per_table - 1)
    groups: List[Dict[str, Any]] = []
    rivals: List[Dict[str, Any]] = []
    affinities: List[Dict[str, Any]] = []

    total_people = 0
    gid_num = 1

    def add_group(
        label: str,
        side: str,
        size: int,
        has_elder: bool,
        wc: int,
        tier: str,
        warmth_weight: int,
    ) -> str:
        nonlocal total_people, gid_num
        size = max(1, min(size, max_group_size))
        wc = max(0, min(wc, size, 2))
        if group_units(size, wc) > seats_per_table * 2:
            wc = 0
        gid = f"G{gid_num:03d}"
        gid_num += 1
        groups.append({
            "group_id": gid,
            "label": label,
            "side": side,
            "size": size,
            "has_elder": has_elder,
            "wheelchair_count": wc,
            "units": group_units(size, wc),
            "tier": tier,
            "warmth_weight": warmth_weight,
        })
        total_people += size
        return gid

    # 1. Rival pairs scaled to event size or explicit user request
    desired_rivals = (
        max(0, min(12, int(rival_pairs)))
        if rival_pairs is not None
        else max(2, min(8, round(target_guests / 70)))
    )
    max_rival_budget = int(target_guests * 0.35)
    for idx in range(desired_rivals):
        if total_people + 6 > max_rival_budget:
            break
        if idx < len(BASE_RIVAL_SPECS):
            g1_spec, g2_spec, reason = BASE_RIVAL_SPECS[idx]
            g1 = add_group(*g1_spec)
            g2 = add_group(*g2_spec)
        else:
            b_name = BRIDE_SURNAMES[idx % len(BRIDE_SURNAMES)]
            g_name = GROOM_SURNAMES[idx % len(GROOM_SURNAMES)]
            g1 = add_group(f"{b_name} Relatives (Rival #{idx + 1})", "bride", min(3, max_group_size), False, 0, "vip", 6)
            g2 = add_group(f"{g_name} Relatives (Rival #{idx + 1})", "groom", min(3, max_group_size), False, 0, "vip", 6)
            reason = f"Family seating conflict #{idx + 1}"
        rivals.append({"g1": g1, "g2": g2, "reason": reason})

    # 2. Balanced elder + wheelchair families across Bride & Groom
    desired_elder_people = int(target_guests * max(0.12, min(0.55, elder_ratio)))
    current_elder_people = sum(g["size"] for g in groups if g["has_elder"])
    desired_wc_total = (
        max(0, min(24, int(wheelchair_users)))
        if wheelchair_users is not None
        else max(2, min(16, round(target_guests / 34)))
    )
    current_wc = sum(g["wheelchair_count"] for g in groups)

    elder_ids: Dict[str, List[str]] = {"bride": [], "groom": []}
    turn = 0
    while current_elder_people < desired_elder_people and total_people < target_guests - 4:
        side = "bride" if turn % 2 == 0 else "groom"
        surnames = BRIDE_SURNAMES if side == "bride" else GROOM_SURNAMES
        rem_total = target_guests - total_people
        size = min(rem_total, rng.choice([2, 3, 4, max_group_size]))
        wc = 1 if current_wc < desired_wc_total else 0
        count_on_side = len(elder_ids[side])
        gid = add_group(
            label=f"{surnames[count_on_side % len(surnames)]} Elders #{count_on_side + 1}",
            side=side,
            size=size,
            has_elder=True,
            wc=wc,
            tier="elder",
            warmth_weight=10,
        )
        elder_ids[side].append(gid)
        current_elder_people += size
        current_wc += wc
        turn += 1

    # 3. Toddler / young-parent families (~14% of total guests)
    toddler_target = int(target_guests * 0.14)
    toddler_people = 0
    toddler_ids: List[str] = []
    t_idx = 0
    while toddler_people < toddler_target and total_people < target_guests - 3:
        side = "bride" if t_idx % 2 == 0 else "groom"
        surnames = BRIDE_SURNAMES if side == "bride" else GROOM_SURNAMES
        rem = target_guests - total_people
        size = min(rem, rng.choice([3, 4, max_group_size]))
        gid = add_group(
            label=f"{surnames[t_idx % len(surnames)]} Young Family #{t_idx + 1}",
            side=side,
            size=size,
            has_elder=False,
            wc=0,
            tier="toddler",
            warmth_weight=7,
        )
        toddler_ids.append(gid)
        toddler_people += size
        t_idx += 1

    # 4. Fill exact target_guests with cousins & friends
    flex_ids: List[str] = []
    flex_idx = 1
    while total_people < target_guests:
        rem = target_guests - total_people
        size = rem if rem <= max_group_size else min(rem, rng.choice([2, 3, 4, max_group_size]))
        side = "bride" if flex_idx % 2 == 0 else "groom"
        tier = "friend" if flex_idx % 3 != 0 else "adult"
        surnames = BRIDE_SURNAMES if side == "bride" else GROOM_SURNAMES
        label = (
            f"{'Bride' if side == 'bride' else 'Groom'} Friends #{flex_idx}"
            if tier == "friend"
            else f"{surnames[flex_idx % len(surnames)]} Cousins #{flex_idx}"
        )
        gid = add_group(
            label=label,
            side=side,
            size=size,
            has_elder=False,
            wc=0,
            tier=tier,
            warmth_weight=2 if tier == "friend" else 4,
        )
        flex_ids.append(gid)
        flex_idx += 1

    # 5. Proportional affinity edges (safe for any guest count)
    for side_label, ids in [("Extended bride family", elder_ids["bride"]), ("Extended groom family", elder_ids["groom"])]:
        for i in range(0, min(12, len(ids) - 1), 2):
            affinities.append({"g1": ids[i], "g2": ids[i + 1], "label": side_label})
    for i in range(0, min(10, len(toddler_ids) - 1), 2):
        affinities.append({"g1": toddler_ids[i], "g2": toddler_ids[i + 1], "label": "Parent friends"})
    for i in range(0, min(10, len(flex_ids) - 1), 2):
        affinities.append({"g1": flex_ids[i], "g2": flex_ids[i + 1], "label": "College circle"})

    # 6. Auto-size banquet hall with guaranteed elder & wheelchair headroom
    elder_people = sum(g["size"] for g in groups if g["has_elder"])
    total_wc = sum(g["wheelchair_count"] for g in groups)
    cols = _pick_columns(target_guests, seats_per_table)
    wc_cols_count = len(_wc_aisle_columns(cols))

    min_total_tables = math.ceil(target_guests / max(1, seats_per_table * (1.0 - slack_ratio)))
    total_rows = max(3, math.ceil(min_total_tables / cols))

    resolved_draught = (
        max(0, min(int(draught_rows), total_rows - 1))
        if draught_rows is not None
        else (1 if total_rows <= 4 else 2)
    )
    warm_rows = max(1, total_rows - resolved_draught)

    # Expand warm rows if elder or wheelchair capacity needs more headroom
    while warm_rows * cols * seats_per_table < math.ceil(elder_people * 1.38):
        warm_rows += 1
    while warm_rows * wc_cols_count * 2 < total_wc + 4:
        warm_rows += 1

    total_rows = warm_rows + resolved_draught
    tables = _build_dynamic_venue(
        rows=total_rows,
        cols=cols,
        seats_per_table=seats_per_table,
        draught_rows=resolved_draught,
    )

    return {
        "seed": seed,
        "mode": "dynamic_generated",
        "tables": tables,
        "groups": groups,
        "rivals": rivals,
        "affinities": affinities,
        "stats": _compute_stats(tables, groups, rivals, affinities),
    }


def build_custom_wedding(
    raw_groups: List[Dict[str, Any]],
    raw_rivals: Optional[List[Dict[str, Any]]] = None,
    raw_affinities: Optional[List[Dict[str, Any]]] = None,
    seats_per_table: int = 10,
    draught_rows: Optional[int] = None,
    slack_ratio: float = 0.20,
) -> Dict[str, Any]:
    """Build a solver-ready wedding from user-entered or CSV-uploaded guest groups."""
    if not raw_groups:
        raise ValueError("At least one guest family/group is required.")

    seats_per_table = max(6, min(12, int(seats_per_table)))
    groups: List[Dict[str, Any]] = []
    label_to_gid: Dict[str, str] = {}
    valid_gids: Set[str] = set()

    # Check if any group requires larger tables before locking seats_per_table
    max_needed_units = max(
        group_units(max(1, int(g.get("size", 2))), max(0, int(g.get("wheelchair_count", 0))))
        for g in raw_groups
    )
    if max_needed_units > seats_per_table * 2:
        needed_seats = math.ceil(max_needed_units / 2)
        if needed_seats <= 12:
            seats_per_table = needed_seats
        else:
            raise ValueError(
                f"A family needs {max_needed_units} seat units (exceeds max 12-seat table = 24 units). Split into two linked groups."
            )

    for idx, item in enumerate(raw_groups, start=1):
        gid = str(item.get("group_id") or f"G{idx:03d}").strip()
        if gid in valid_gids:
            gid = f"G{idx:03d}"
        label = str(item.get("label") or f"Family #{idx}").strip()
        side = str(item.get("side") or "bride").strip().lower()
        if side not in ("bride", "groom"):
            side = "bride"
        size = max(1, int(item.get("size", 2)))
        wc = max(0, min(size, int(item.get("wheelchair_count", 0))))
        has_elder = bool(item.get("has_elder", False))
        tier = str(item.get("tier") or ("elder" if has_elder else "adult")).strip().lower()
        if tier not in TIER_WARMTH_WEIGHT:
            tier = "elder" if has_elder else "adult"
        warmth_weight = int(item.get("warmth_weight", TIER_WARMTH_WEIGHT[tier]))
        if has_elder and warmth_weight < 10:
            warmth_weight = 10

        groups.append({
            "group_id": gid,
            "label": label,
            "side": side,
            "size": size,
            "has_elder": has_elder,
            "wheelchair_count": wc,
            "units": group_units(size, wc),
            "tier": tier,
            "warmth_weight": warmth_weight,
        })
        valid_gids.add(gid)
        label_to_gid[label.lower()] = gid

    def resolve_ref(ref: Any) -> Optional[str]:
        if not ref:
            return None
        s = str(ref).strip()
        if s in valid_gids:
            return s
        return label_to_gid.get(s.lower())

    rivals: List[Dict[str, Any]] = []
    seen_rivals: Set[Tuple[str, str]] = set()
    affinities: List[Dict[str, Any]] = []
    seen_affinities: Set[Tuple[str, str]] = set()

    def push_rival(a: Optional[str], b: Optional[str], reason: str) -> None:
        if not a or not b or a == b:
            return
        pair = (min(a, b), max(a, b))
        if pair not in seen_rivals:
            seen_rivals.add(pair)
            rivals.append({"g1": pair[0], "g2": pair[1], "reason": reason or "Keep separated"})

    def push_affinity(a: Optional[str], b: Optional[str], label_text: str) -> None:
        if not a or not b or a == b:
            return
        pair = (min(a, b), max(a, b))
        if pair not in seen_affinities and pair not in seen_rivals:
            seen_affinities.add(pair)
            affinities.append({"g1": pair[0], "g2": pair[1], "label": label_text or "Prefer nearby"})

    # Inline CSV-style links (`rival_with` / `prefer_near` on each row)
    for item, g in zip(raw_groups, groups):
        if item.get("rival_with"):
            push_rival(g["group_id"], resolve_ref(item.get("rival_with")), str(item.get("rival_reason") or "Seating conflict"))
        if item.get("prefer_near"):
            push_affinity(g["group_id"], resolve_ref(item.get("prefer_near")), "Requested nearby")

    # Explicit edge lists
    for r in raw_rivals or []:
        push_rival(resolve_ref(r.get("g1")), resolve_ref(r.get("g2")), str(r.get("reason") or "Seating conflict"))
    for a in raw_affinities or []:
        push_affinity(resolve_ref(a.get("g1")), resolve_ref(a.get("g2")), str(a.get("label") or "Prefer nearby"))

    total_guests = sum(g["size"] for g in groups)
    elder_people = sum(g["size"] for g in groups if g["has_elder"])
    total_wc = sum(g["wheelchair_count"] for g in groups)

    cols = _pick_columns(total_guests, seats_per_table)
    wc_cols_count = len(_wc_aisle_columns(cols))
    min_tables = max(4, math.ceil(total_guests / max(1, seats_per_table * (1.0 - slack_ratio))))
    total_rows = max(2, math.ceil(min_tables / cols))

    resolved_draught = (
        max(0, min(int(draught_rows), total_rows - 1))
        if draught_rows is not None
        else (1 if total_rows <= 4 else 2)
    )
    warm_rows = max(1, total_rows - resolved_draught)

    while warm_rows * cols * seats_per_table < math.ceil(elder_people * 1.4):
        warm_rows += 1
    while warm_rows * wc_cols_count * 2 < total_wc + 4:
        warm_rows += 1

    tables = _build_dynamic_venue(
        rows=warm_rows + resolved_draught,
        cols=cols,
        seats_per_table=seats_per_table,
        draught_rows=resolved_draught,
    )

    return {
        "seed": 0,
        "mode": "custom_guest_list",
        "tables": tables,
        "groups": groups,
        "rivals": rivals,
        "affinities": affinities,
        "stats": _compute_stats(tables, groups, rivals, affinities),
    }


def build_hero_late_rsvp(wedding: Dict[str, Any]) -> Dict[str, Any]:
    """Hero late-RSVP: +6 family (1 elder, 1 wheelchair) + rival conflict."""
    tables = wedding.get("tables", [])
    seats_per_table = tables[0]["capacity_seats"] if tables else 10
    party_size = min(6, max(2, seats_per_table - 2))

    new_gid = f"G{len(wedding['groups']) + 1:03d}"
    new_group = {
        "group_id": new_gid,
        "label": "Bhatnagar Family (Late RSVP)",
        "side": "bride",
        "size": party_size,
        "has_elder": True,
        "wheelchair_count": 1,
        "units": group_units(party_size, 1),
        "tier": "elder",
        "warmth_weight": 10,
    }

    # Prefer Mahesh Chacha (G003) if present; otherwise pick first groom elder group
    group_ids = {g["group_id"]: g for g in wedding.get("groups", [])}
    target_rival_gid = None
    if "G003" in group_ids:
        target_rival_gid = "G003"
    else:
        for g in wedding.get("groups", []):
            if g.get("side") == "groom" and g.get("has_elder"):
                target_rival_gid = g["group_id"]
                break

    new_rivals = []
    if target_rival_gid:
        rival_label = group_ids[target_rival_gid]["label"]
        new_rivals.append({
            "g1": new_gid,
            "g2": target_rival_gid,
            "reason": f"Late-RSVP uncle conflict with {rival_label}",
        })

    return {"new_group": new_group, "new_rivals": new_rivals}