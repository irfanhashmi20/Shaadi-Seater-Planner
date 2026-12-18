import random
from typing import Dict, List
from .venue import build_venue, group_units

BRIDE_SURNAMES = ["Sharma", "Kapoor", "Malhotra", "Khanna", "Verma", "Bhatia", "Sethi", "Chopra"]
GROOM_SURNAMES = ["Mehta", "Agarwal", "Gupta", "Joshi", "Rastogi", "Srivastava", "Sinha", "Bansal"]


def generate_wedding(seed: int = 42, target_guests: int = 400) -> Dict:
    """Generate a deterministic 400-guest Indian winter wedding dataset."""
    rng = random.Random(seed)
    tables = build_venue()
    groups: List[Dict] = []
    rivals: List[Dict] = []
    affinities: List[Dict] = []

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

    # 1. Six explicit rival pairs (including intra-family brothers in separate groups)
    rival_specs = [
        (("Ramesh Uncle (Bride)", "bride", 4, True, 0, "elder", 10),
         ("Suresh Uncle (Bride)", "bride", 4, True, 0, "elder", 10),
         "Feuding brothers (property dispute)"),
        (("Mahesh Chacha (Groom)", "groom", 4, True, 1, "elder", 10),
         ("Dinesh Tauji (Groom)", "groom", 3, True, 0, "elder", 10),
         "Feuding uncles (business fallout)"),
        (("Vikram Mama (Bride)", "bride", 3, False, 0, "vip", 6),
         ("Rajesh Fufa (Groom)", "groom", 4, False, 0, "vip", 6),
         "Old politics argument"),
        (("Neha Bua (Bride)", "bride", 3, True, 0, "elder", 10),
         ("Sunita Mausi (Groom)", "groom", 3, True, 0, "elder", 10),
         "Wedding menu disagreement"),
        (("Harish Nana (Bride)", "bride", 3, True, 1, "elder", 10),
         ("Prakash Dada (Groom)", "groom", 3, True, 0, "elder", 10),
         "Cricket match rivalry"),
        (("Arjun & College Crew", "bride", 4, False, 0, "friend", 2),
         ("Kabir & Ex-Roommates", "groom", 4, False, 0, "friend", 2),
         "College rivalry"),
    ]
    for g1_spec, g2_spec, reason in rival_specs:
        g1 = add_group(*g1_spec)
        g2 = add_group(*g2_spec)
        rivals.append({"g1": g1, "g2": g2, "reason": reason})

    # 2. Balanced elder & wheelchair families across Bride and Groom sides
    elder_ids: Dict[str, List[str]] = {"bride": [], "groom": []}
    for side, surnames in [("bride", BRIDE_SURNAMES), ("groom", GROOM_SURNAMES)]:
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

    # 3. Toddler / young-parent families
    toddler_ids: List[str] = []
    for i in range(14):
        side = "bride" if i % 2 == 0 else "groom"
        surnames = BRIDE_SURNAMES if side == "bride" else GROOM_SURNAMES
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

    # 4. Fill remaining guests up to exact target_guests=400
    flex_ids: List[str] = []
    flex_idx = 1
    while total_people < target_guests:
        rem = target_guests - total_people
        size = rem if rem <= 4 else min(rem, rng.choice([2, 3, 4, 5]))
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

    # 5. Family & friend affinity edges (prefer same or adjacent table)
    for i in range(0, 12, 2):
        affinities.append({"g1": elder_ids["bride"][i], "g2": elder_ids["bride"][i + 1], "label": "Extended bride family"})
        affinities.append({"g1": elder_ids["groom"][i], "g2": elder_ids["groom"][i + 1], "label": "Extended groom family"})
    for i in range(0, min(10, len(toddler_ids) - 1), 2):
        affinities.append({"g1": toddler_ids[i], "g2": toddler_ids[i + 1], "label": "Parent friends"})
    for i in range(0, min(10, len(flex_ids) - 1), 2):
        affinities.append({"g1": flex_ids[i], "g2": flex_ids[i + 1], "label": "College circle"})

    elder_people = sum(g["size"] for g in groups if g["has_elder"])
    total_wc = sum(g["wheelchair_count"] for g in groups)
    warm_seats = sum(t["capacity_seats"] for t in tables if not t["draught_risk"])
    warm_wc_slots = sum(t["wheelchair_slots"] for t in tables if not t["draught_risk"])

    assert total_people == target_guests, f"Expected {target_guests}, got {total_people}"
    assert elder_people <= int(warm_seats * 0.78), f"Elder headroom tight: {elder_people}/{warm_seats}"
    assert total_wc <= warm_wc_slots - 8, f"Wheelchair headroom tight: {total_wc}/{warm_wc_slots}"

    return {
        "seed": seed,
        "tables": tables,
        "groups": groups,
        "rivals": rivals,
        "affinities": affinities,
        "stats": {
            "total_guests": total_people,
            "total_groups": len(groups),
            "elder_group_people": elder_people,
            "wheelchair_users": total_wc,
            "warm_seats": warm_seats,
            "warm_wc_slots": warm_wc_slots,
            "rival_pairs": len(rivals),
            "affinity_pairs": len(affinities),
        },
    }


def build_hero_late_rsvp(wedding: Dict) -> Dict:
    """Hero late-RSVP: +6 family (1 elder, 1 wheelchair) + new uncle conflict."""
    new_gid = f"G{len(wedding['groups']) + 1:03d}"
    new_group = {
        "group_id": new_gid,
        "label": "Bhatnagar Family (Late RSVP)",
        "side": "bride",
        "size": 6,
        "has_elder": True,
        "wheelchair_count": 1,
        "units": group_units(6, 1),  # 13 integer units
        "tier": "elder",
        "warmth_weight": 10,
    }
    new_rival = {
        "g1": new_gid,
        "g2": "G003",  # Mahesh Chacha (Groom)
        "reason": "Late-RSVP uncle conflict with Mahesh Chacha",
    }
    return {"new_group": new_group, "new_rivals": [new_rival]}