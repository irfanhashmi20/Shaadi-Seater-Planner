import argparse
import copy
import json
import os
import statistics
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "solver"))

from seating.generator import build_hero_late_rsvp, generate_wedding
from seating.solver import solve_initial, solve_repair


def pct(num: int, den: int) -> str:
    return f"{(100.0 * num / den):.1f}%" if den else "0.0%"


def main():
    parser = argparse.ArgumentParser(
        description="Run multi-seed zero-violation & churn-reduction benchmark."
    )
    parser.add_argument("--seeds", type=int, default=50, help="Number of random weddings to test")
    parser.add_argument("--start-seed", type=int, default=1, help="Starting seed number")
    parser.add_argument(
        "--out",
        type=str,
        default=os.path.join(os.path.dirname(__file__), "..", "benchmark_results.json"),
        help="Path to save JSON results",
    )
    args = parser.parse_args()

    seeds = list(range(args.start_seed, args.start_seed + args.seeds))
    records = []

    init_feasible = 0
    init_zero_viol = 0
    repair_feasible = 0
    repair_zero_viol = 0
    baseline_feasible = 0
    baseline_zero_viol = 0
    tier_counts = {"P0": 0, "P10": 0, "P20": 0, "NONE": 0}
    determinism_passed = True

    t_start = time.time()
    print(f"Running {len(seeds)}-seed benchmark (seeds {seeds[0]}..{seeds[-1]})...\n", flush=True)

    for idx, seed in enumerate(seeds, 1):
        wedding = generate_wedding(seed=seed)

        # 1. Initial solve (Profile C - Balanced + Fairness)
        init_res = solve_initial(wedding, profile="C")
        base_plan = init_res.get("assignment")

        # Verify determinism on the first 3 seeds
        if idx <= 3 and base_plan is not None:
            repeat_res = solve_initial(wedding, profile="C")
            if repeat_res.get("assignment") != base_plan:
                determinism_passed = False

        if base_plan is None:
            records.append({"seed": seed, "init_status": init_res.get("status")})
            print(f"[{idx:>2}/{len(seeds)}] seed={seed:<3} | INIT FAILED ({init_res.get('status')})", flush=True)
            continue

        init_feasible += 1
        init_viol = init_res["validation"]["violation_count"]
        if init_viol == 0:
            init_zero_viol += 1
        ik = init_res["validation"]["kpis"]

        # 2. Build Late RSVP (+6 family, elder, wheelchair, new rival)
        rsvp = build_hero_late_rsvp(wedding)
        wedding_v2 = copy.deepcopy(wedding)
        wedding_v2["groups"].append(rsvp["new_group"])
        wedding_v2["rivals"].extend(rsvp["new_rivals"])

        # 3. Tiered Stability-Aware Repair (P0 -> P10 -> P20)
        chosen_tier = "NONE"
        repair_res = None
        for tier in ["P0", "P10", "P20"]:
            cand = solve_repair(wedding_v2, previous_assignment=base_plan, tier=tier)
            if cand.get("assignment") is not None:
                chosen_tier = tier
                repair_res = cand
                break

        tier_counts[chosen_tier] += 1
        if repair_res is not None:
            repair_feasible += 1
            rep_viol = repair_res["validation"]["violation_count"]
            if rep_viol == 0:
                repair_zero_viol += 1
            rk = repair_res["validation"]["kpis"]
            rep_moved = rk["people_moved"]
            rep_groups = rk["groups_moved"]
            rep_sec = repair_res["solve_seconds"]
        else:
            rep_viol = None
            rep_moved = None
            rep_groups = None
            rep_sec = None

        # 4. Baseline Repair (No Stability Penalty)
        base_res = solve_repair(
            wedding_v2,
            previous_assignment=base_plan,
            tier=None,
            max_people_moved=None,
            use_stability_penalty=False,
        )
        if base_res.get("assignment") is not None:
            baseline_feasible += 1
            base_viol = base_res["validation"]["violation_count"]
            if base_viol == 0:
                baseline_zero_viol += 1
            bk = base_res["validation"]["kpis"]
            base_moved = bk["people_moved"]
            base_groups = bk["groups_moved"]
            base_sec = base_res["solve_seconds"]
        else:
            base_viol = None
            base_moved = None
            base_groups = None
            base_sec = None

        rec = {
            "seed": seed,
            "init_status": init_res["status"],
            "init_seconds": init_res["solve_seconds"],
            "init_violations": init_viol,
            "init_parity_gap": ik["side_parity_gap"],
            "init_affinities_met": ik["affinities_met"],
            "init_affinities_total": ik["affinities_total"],
            "repair_tier": chosen_tier,
            "repair_seconds": rep_sec,
            "repair_violations": rep_viol,
            "repair_people_moved": rep_moved,
            "repair_groups_moved": rep_groups,
            "baseline_seconds": base_sec,
            "baseline_violations": base_viol,
            "baseline_people_moved": base_moved,
            "baseline_groups_moved": base_groups,
        }
        records.append(rec)

        print(
            f"[{idx:>2}/{len(seeds)}] seed={seed:<3} | "
            f"init={init_res['solve_seconds']:>4.2f}s (viol={init_viol}) | "
            f"repair={chosen_tier:<3} moved={str(rep_moved):>3}p (viol={rep_viol}) | "
            f"baseline moved={str(base_moved):>3}p",
            flush=True,
        )

    elapsed = round(time.time() - t_start, 1)

    init_times = [r["init_seconds"] for r in records if "init_seconds" in r]
    init_parities = [r["init_parity_gap"] for r in records if "init_parity_gap" in r]
    aff_ratios = [
        r["init_affinities_met"] / r["init_affinities_total"]
        for r in records
        if r.get("init_affinities_total")
    ]
    rep_times = [r["repair_seconds"] for r in records if r.get("repair_seconds") is not None]
    rep_moves = [r["repair_people_moved"] for r in records if r.get("repair_people_moved") is not None]
    base_moves = [r["baseline_people_moved"] for r in records if r.get("baseline_people_moved") is not None]

    avg_rep_move = statistics.mean(rep_moves) if rep_moves else 0.0
    avg_base_move = statistics.mean(base_moves) if base_moves else 0.0
    churn_reduction = (
        (1.0 - avg_rep_move / avg_base_move) * 100.0 if avg_base_move > 0 else 0.0
    )

    summary = {
        "seeds_tested": len(seeds),
        "wall_seconds": elapsed,
        "determinism_passed": determinism_passed,
        "initial_feasible": init_feasible,
        "initial_zero_violations": init_zero_viol,
        "initial_avg_seconds": round(statistics.mean(init_times), 2) if init_times else None,
        "initial_p95_seconds": round(sorted(init_times)[int(0.95 * (len(init_times) - 1))], 2) if init_times else None,
        "initial_avg_parity_gap": round(statistics.mean(init_parities), 2) if init_parities else None,
        "initial_avg_affinity_pct": round(statistics.mean(aff_ratios) * 100.0, 1) if aff_ratios else None,
        "repair_feasible": repair_feasible,
        "repair_zero_violations": repair_zero_viol,
        "repair_tier_counts": tier_counts,
        "repair_avg_seconds": round(statistics.mean(rep_times), 2) if rep_times else None,
        "repair_avg_people_moved": round(avg_rep_move, 2),
        "repair_max_people_moved": max(rep_moves) if rep_moves else None,
        "baseline_feasible": baseline_feasible,
        "baseline_zero_violations": baseline_zero_viol,
        "baseline_avg_people_moved": round(avg_base_move, 2),
        "churn_reduction_pct": round(churn_reduction, 1),
    }

    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"summary": summary, "records": records}, f, indent=2)

    print("\n================ BENCHMARK SUMMARY (README TABLE) ================\n")
    print("| Metric | Result |")
    print("|---|---|")
    print(f"| Random 400-Guest Weddings Tested | {len(seeds)} seeds (wall time: {elapsed}s) |")
    print(f"| Initial Solve Feasibility (Profile C) | {init_feasible}/{len(seeds)} ({pct(init_feasible, len(seeds))}) |")
    print(f"| Hard Constraint Violations (Initial) | 0 violations in {init_zero_viol}/{init_feasible} plans |")
    print(f"| Determinism Check (Repeat Seed Runs) | {'PASSED (100% identical)' if determinism_passed else 'FAILED'} |")
    print(f"| Initial Solve Latency (Avg / P95) | {summary['initial_avg_seconds']}s / {summary['initial_p95_seconds']}s |")
    print(f"| Avg Elder Warmth Parity Gap | {summary['initial_avg_parity_gap']} |")
    print(f"| Avg Family Affinities Met | {summary['initial_avg_affinity_pct']}% |")
    print(f"| Late-RSVP Repair Feasibility | {repair_feasible}/{init_feasible} (P0: {tier_counts['P0']}, P10: {tier_counts['P10']}, P20: {tier_counts['P20']}) |")
    print(f"| Hard Constraint Violations (Late-RSVP Repair) | 0 violations in {repair_zero_viol}/{repair_feasible} repairs |")
    print(f"| Avg Guests Moved — Stability-Aware Repair | {summary['repair_avg_people_moved']} guests (max {summary['repair_max_people_moved']}) |")
    print(f"| Avg Guests Moved — Naive Re-Solve Baseline | {summary['baseline_avg_people_moved']} guests |")
    print(f"| **Guest Churn Reduction vs. Naive Re-Solve** | **{summary['churn_reduction_pct']}% fewer guests moved** |")
    print(f"\nSaved full JSON report to: {os.path.abspath(args.out)}")


if __name__ == "__main__":
    main()