export interface TableInfo {
  table_id: string;
  row: number;
  col: number;
  x: number;
  y: number;
  capacity_seats: number;
  capacity_units: number;
  warmth_score: number;
  draught_risk: boolean;
  wheelchair_slots: number;
  zone: string;
}

export interface GroupInfo {
  group_id: string;
  label: string;
  side: "bride" | "groom";
  size: number;
  has_elder: boolean;
  wheelchair_count: number;
  units: number;
  tier: string;
  warmth_weight: number;
}

export interface RivalEdge {
  g1: string;
  g2: string;
  reason: string;
}

export interface WeddingData {
  seed: number;
  tables: TableInfo[];
  groups: GroupInfo[];
  rivals: RivalEdge[];
  affinities: { g1: string; g2: string; label: string }[];
  stats: {
    total_guests: number;
    total_groups: number;
    elder_group_people: number;
    wheelchair_users: number;
    warm_seats: number;
    warm_wc_slots: number;
  };
}

export interface PlanKpis {
  total_guests: number;
  weighted_warmth: number;
  bride_elder_avg_warmth: number;
  groom_elder_avg_warmth: number;
  side_parity_gap: number;
  affinities_met: number;
  affinities_total: number;
  people_moved: number;
  groups_moved: number;
}

export interface MovedDetail {
  group_id: string;
  label: string;
  tier: string;
  size: number;
  from_table: string;
  to_table: string;
}

export interface CandidateSummary {
  profile: string;
  profile_name: string;
  status: string;
  solve_seconds: number;
  plan_key: string | null;
  kpis: PlanKpis | null;
  violation_count: number | null;
}

export interface PlanData {
  version: string;
  mode: "INITIAL" | "REPAIR";
  committed_profile: string;
  profile_name: string;
  status: string;
  solve_seconds: number;
  assignment: Record<string, string>;
  validation: {
    valid: boolean;
    violation_count: number;
    violations: string[];
    kpis: PlanKpis;
    moved_details: MovedDetail[];
  };
  candidate_summaries: CandidateSummary[];
}

export interface SessionState {
  wedding_id: string;
  current_version: string;
  committed_profile: string | null;
  locked_tables: string[];
  recent_group_ids: string[];
  rsvp_count: number;
  wedding: WeddingData;
  plan: PlanData | null;
}

export interface JobStatus {
  job_id: string;
  mode: "INITIAL" | "REPAIR";
  status: string;
  current_step: string;
  target_version: string;
  branches?: CandidateSummary[];
  error?: string;
}