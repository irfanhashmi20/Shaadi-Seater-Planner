import copy
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "solver"))

from seating.generator import build_hero_late_rsvp, generate_wedding
from seating.solver import solve_initial, solve_repair


def main():
    wedding = generate_wedding(seed=42)
    print("Dataset stats:", wedding["stats"])
    print("\n--- INITIAL SOLVE (Profiles A, B, C) ---")

    initial_plans = {}
    for prof in ["A", "B", "C"]:
        res = solve_initial(wedding, profile=prof)
        initial_plans[prof] = res
        k = res["validation"]["kpis"]
        print(
            f"Profile {prof} ({res['profile_name']:<19}) | {res['status']:<8} | {res['solve_seconds']:>4}s | "
            f"Violations: {res['validation']['violation_count']} | "
            f"Warmth: {k['weighted_warmth']:>6} | "
            f"Parity Gap: {k['side_parity_gap']:<4} | "
            f"Affinities: {k['affinities_met']}/{k['affinities_total']}"
        )

    res_c2 = solve_initial(wedding, profile="C")
    assert res_c2["assignment"] == initial_plans["C"]["assignment"], "Determinism check failed!"
    print("\nDeterminism check (Profile C): PASSED")

    base_plan = initial_plans["C"]["assignment"]
    rsvp = build_hero_late_rsvp(wedding)
    wedding_v2 = copy.deepcopy(wedding)
    wedding_v2["groups"].append(rsvp["new_group"])
    wedding_v2["rivals"].extend(rsvp["new_rivals"])

    print("\n--- HERO LATE-RSVP REPAIR (+6 Family, Elder, Wheelchair, New Rival) ---")
    for tier in ["P0", "P10", "P20"]:
        res = solve_repair(wedding_v2, previous_assignment=base_plan, tier=tier)
        if res["assignment"] is None:
            print(f"Tier {tier:<3} ({res['profile_name']:<23}) | {res['status']:<10} | {res['solve_seconds']:>4}s")
        else:
            k = res["validation"]["kpis"]
            print(
                f"Tier {tier:<3} ({res['profile_name']:<23}) | {res['status']:<10} | {res['solve_seconds']:>4}s | "
                f"Violations: {res['validation']['violation_count']} | "
                f"People Moved: {k['people_moved']:>3} ({k['groups_moved']} groups) | "
                f"Parity: {k['side_parity_gap']}"
            )
            if tier == "P10":
                for m in res["validation"]["moved_details"]:
                    print(f"    -> Moved {m['label']} ({m['tier']}, {m['size']}p): {m['from_table']} -> {m['to_table']}")

    base_res = solve_repair(
        wedding_v2,
        previous_assignment=base_plan,
        tier=None,
        max_people_moved=None,
        use_stability_penalty=False,
    )
    bk = base_res["validation"]["kpis"]
    print(
        f"Baseline (No Stability Penalty) | {base_res['status']:<10} | {base_res['solve_seconds']:>4}s | "
        f"Violations: {base_res['validation']['violation_count']} | "
        f"People Moved: {bk['people_moved']:>3} ({bk['groups_moved']} groups)"
    )


if __name__ == "__main__":
    main()