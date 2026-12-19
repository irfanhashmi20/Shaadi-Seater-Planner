# Shaadi Seating Solver

A deterministic, constraint-programming wedding seating planner built for Indian winter banquets—designed to seat 400+ guests with **zero hard-constraint violations** and handle chaotic **Late RSVPs** without reshuffling the entire hall.

Built for **WeMakeDevs × AWS Builder Center Winter Hacks**.

- **Live App (AWS Amplify):** [https://shaadi-seating-solver-wu025r.amplify.app](https://shaadi-seating-solver-wu025r.amplify.app)
- **Live API (Amazon API Gateway, `ap-south-1`):** `https://n6e45unrvc.execute-api.ap-south-1.amazonaws.com`

---

## The Problem

Seating a 400-guest winter Indian wedding is a live combinatorial nightmare:
- **Elders cannot sit in the entrance draught zone**—they need heated tables near the stage/mandap, and both the bride's and groom's elders expect fair warmth parity.
- **Rival family factions** cannot sit at the same or adjacent tables.
- **Wheelchair users** require designated accessible aisle slots.
- **Last-minute RSVPs** (e.g., an extra 6-person family with an elder, a wheelchair, and a rival) typically force naive re-solvers to scramble hundreds of already-printed seat assignments.

---

## Solution & Key Features

1. **OR-Tools CP-SAT Optimization Engine**
   - Enforces every hard rule mathematically (table capacity, elder draught exclusion, rival non-adjacency, wheelchair aisle slots, and manually locked tables), backed by an independent validator (`solver/seating/validator.py`).
   - Optimizes warmth distribution, bride/groom elder warmth parity, and family affinity grouping.
2. **Parallel Strategy Exploration via AWS Step Functions**
   - **Initial Solve** fans out three parallel solver profiles simultaneously:
     - **Profile A (`Warmth-First`)**
     - **Profile B (`Cohesion-First`)**
     - **Profile C (`Balanced + Fairness`)**
   - **Late-RSVP Repair** runs tiered stability-constrained branches (**`P0`**, **`P10`**, **`P20`**) in parallel to cap guest churn while preserving zero violations.
3. **Interactive Visual Blueprint & Focus Lenses**
   - **Seating Lens:** Occupancy rings, table locking, search highlighting, and instant table inspector.
   - **Thermal Lens:** Heated hall vs. entrance draught corridor with radiant heater glow, airflow streamlines, and elder badges.
   - **Rivals Lens:** Isolation arcs proving zero adjacency between rival groups.
   - **Wheelchair Lens:** Accessible aisle lanes and occupied/open slot indicators.
   - **Diff Lens (Late RSVP):** Animated relocation paths with guest-count badges and replay controls.
4. **Custom Event & CSV Support**
   - Dynamically resizes the banquet hall layout for custom guest counts or uploaded guest lists.

---

## AWS Serverless Architecture (`ap-south-1`)

```text
React + TypeScript + Vite UI (AWS Amplify)
        │
        ▼ HTTPS (REST)
Amazon API Gateway ──► API Lambda (api/app.py)
        │                      │
        │                      ▼
        │              Amazon DynamoDB (PAY_PER_REQUEST)
        │              [Weddings, Jobs, Versioned Plans: PLAN#0001, PLAN#0002...]
        │
        ▼ StartExecution
AWS Step Functions (SeatingStateMachine)
  ├── Validate Input (Lambda)
  ├── Parallel Solve Branches (Containerized OR-Tools CP-SAT Lambdas via Amazon ECR)
  │     ├── Initial Mode: Profile A | Profile B | Profile C
  │     └── Repair Mode:  Tier P0   | Tier P10  | Tier P20
  └── Aggregate, Independently Validate & Commit Versioned Plan (Lambda)
```

| Layer | AWS Service / Tech |
|---|---|
| Frontend Hosting | AWS Amplify (React, TypeScript, Vite, Framer Motion) |
| API & Routing | Amazon API Gateway + AWS Lambda (Python) |
| Workflow Orchestration | AWS Step Functions (`Parallel` state fan-out) |
| Solver Compute | Containerized AWS Lambda (Docker + Amazon ECR + Google OR-Tools CP-SAT) |
| Persistence | Amazon DynamoDB (`PAY_PER_REQUEST`) |
| Infrastructure as Code | AWS SAM (`template.yaml`) |

---

## 50-Seed Verification Benchmark

Evaluated locally across **50 randomized 400-guest weddings** (`scripts/fuzz_benchmark.py`, full raw output in `benchmark_results.json`), comparing our stability-aware Late-RSVP repair (`P0` → `P10` → `P20`) against a naive re-solve baseline (no stability penalty).

| Metric | Result |
|---|---|
| Random 400-Guest Weddings Tested | 50 seeds (wall time: 1753.3s) |
| Initial Solve Feasibility (Profile C) | 50/50 (100.0%) |
| Hard Constraint Violations (Initial) | 0 violations in 50/50 plans |
| Determinism Check (Repeat Seed Runs) | PASSED (100% identical) |
| Initial Solve Latency (Avg / P95) | 15.44s / 15.6s |
| Avg Elder Warmth Parity Gap | 0.09 |
| Avg Family Affinities Met | 76.5% |
| Late-RSVP Repair Feasibility | 50/50 (P0: 0, P10: 50, P20: 0) |
| Hard Constraint Violations (Late-RSVP Repair) | 0 violations in 50/50 repairs |
| Avg Guests Moved — Stability-Aware Repair | 6.66 guests (max 10) |
| Avg Guests Moved — Naive Re-Solve Baseline | 44.06 guests (up to 379 guests reshuffled) |
| **Guest Churn Reduction vs. Naive Re-Solve** | **84.9% fewer guests moved** |

> On 5 of the 50 random weddings (seeds 2, 3, 24, 30, and 45), naive re-solving triggered catastrophic full-hall reshuffles moving **363–379 guests**. Our stability-aware repair capped relocation at **≤10 guests** across all 50 weddings with **0 violations**.

---

## Project Structure

```text
shaadi-seating-solver/
├── api/                    # API Gateway Lambda handler, DynamoDB store & workflow helpers
│   ├── app.py
│   ├── store.py
│   └── workflow.py
├── solver/                 # Containerized OR-Tools CP-SAT Lambda & core seating engine
│   ├── handler.py
│   └── seating/
│       ├── generator.py    # 400-guest winter wedding & Late-RSVP scenario generator
│       ├── solver.py       # CP-SAT initial & tiered repair solver
│       ├── validator.py    # Independent hard-constraint verifier & KPI scorer
│       └── venue.py        # Dynamic hall grid & table adjacency builder
├── frontend/               # React + TypeScript + Vite interactive floorplan UI
├── scripts/
│   ├── local_server.py     # Local API dev server
│   ├── run_demo.py         # Single-seed CLI demo
│   └── fuzz_benchmark.py   # 50-seed zero-violation & churn-reduction benchmark
├── benchmark_results.json  # Verified 50-seed benchmark output
└── template.yaml           # AWS SAM infrastructure template
```

---

## Running Locally

### 1. Backend & Benchmark (Python)
```bash
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Run single-seed CLI demo
python scripts/run_demo.py

# Run 50-seed benchmark
python scripts/fuzz_benchmark.py --seeds 50
```

### 2. Frontend (Vite)
```bash
cd frontend
npm install
# Create frontend/.env.local with VITE_API_URL=<your-api-url>
npm run dev
```

### 3. Deploy Backend to AWS (`ap-south-1`)
```bash
sam build
sam deploy --guided
```