
import React from "react";
import {
  ArrowRight,
  CheckCircle2,
  Database,
  GitBranch,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { CandidateSummary, JobStatus, SessionState } from "../types";

export interface WorkflowDagBarProps {
  session: SessionState | null;
  job: JobStatus | null;
  onSelectBranchTab: () => void;
}

const DEFAULT_INITIAL_BRANCHES = [
  { profile: "A", short: "Warmth" },
  { profile: "B", short: "Cohesion" },
  { profile: "C", short: "Balanced" },
];

const DEFAULT_REPAIR_BRANCHES = [
  { profile: "P0", short: "0-Move" },
  { profile: "P10", short: "≤10p" },
  { profile: "P20", short: "≤20p" },
];

const STEP_ORDER = ["QUEUED", "VALIDATING", "SOLVING_PARALLEL", "AGGREGATING", "COMPLETED"];

export const WorkflowDagBar: React.FC<WorkflowDagBarProps> = ({
  session,
  job,
  onSelectBranchTab,
}) => {
  const isRunning = Boolean(job && (job.status === "QUEUED" || job.status === "RUNNING"));
  const activeMode = job?.mode ?? session?.plan?.mode ?? "INITIAL";
  const committedProfile = session?.plan?.committed_profile ?? null;
  const stepIndex = job ? STEP_ORDER.indexOf(job.current_step) : -1;

  // Stage 1: ValidateInput
  const validateState = isRunning
    ? stepIndex <= 1
      ? "active"
      : "done"
    : session?.plan
    ? "done"
    : "";

  // Stage 2: Parallel CP-SAT Branches
  const parallelActive = isRunning && job?.current_step === "SOLVING_PARALLEL";

  // Stage 3: Aggregate & Idempotent Commit
  const commitState = isRunning
    ? job?.current_step === "AGGREGATING"
      ? "active"
      : ""
    : session?.plan && job?.status !== "FAILED"
    ? "done"
    : "";

  // Resolve branch pills from live job, committed plan, or idle template
  const resolvedSummaries: CandidateSummary[] | null =
    job?.branches && job.branches.length > 0
      ? job.branches
      : !isRunning && session?.plan?.candidate_summaries
      ? session.plan.candidate_summaries
      : null;

  const placeholderList =
    activeMode === "REPAIR" ? DEFAULT_REPAIR_BRANCHES : DEFAULT_INITIAL_BRANCHES;

  const targetVersion =
    job?.target_version ?? session?.plan?.version ?? "0001";

  return (
    <section className="dag-bar" aria-label="Step Functions workflow execution bar">
      <div className="dag-label-group">
        <GitBranch size={14} style={{ color: "var(--crimson)" }} />
        <span>STEP FUNCTIONS DAG</span>
        <span
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: "0.67rem",
            color: "var(--ink-muted)",
            background: "var(--surface)",
            border: "1px solid var(--border)",
            padding: "1px 6px",
            borderRadius: "4px",
          }}
        >
          {activeMode}
        </span>
      </div>

      <div className="dag-flow">
        {/* Node 1: ValidateInput */}
        <div className={`dag-node ${validateState}`}>
          {validateState === "active" ? (
            <Loader2 size={12} className="spin-icon" />
          ) : (
            <ShieldCheck size={12} />
          )}
          <span>ValidateInput</span>
        </div>

        <ArrowRight size={13} style={{ color: "var(--ink-faint)", flexShrink: 0 }} />

        {/* Node 2: Parallel Map / 3 Solver Branches */}
        <div
          className="dag-branches-group"
          title="3 concurrent CP-SAT Lambda branches"
        >
          {resolvedSummaries
            ? resolvedSummaries.map((b) => {
                const isFeasible = Boolean(b.plan_key);
                const isWinner =
                  !isRunning && isFeasible && committedProfile === b.profile;
                const cls = isWinner
                  ? "winner"
                  : isFeasible
                  ? "ok"
                  : "inf";

                return (
                  <button
                    key={b.profile}
                    type="button"
                    className={`dag-branch ${cls}`}
                    onClick={onSelectBranchTab}
                    title={`${b.profile}: ${b.profile_name} (${b.status} in ${b.solve_seconds}s)`}
                  >
                    {isFeasible ? <CheckCircle2 size={11} /> : <XCircle size={11} />}
                    <span>{b.profile}</span>
                    <span style={{ opacity: 0.8 }}>
                      {isFeasible
                        ? activeMode === "REPAIR" && b.kpis
                          ? `${b.kpis.people_moved}p`
                          : `${b.solve_seconds}s`
                        : "INF"}
                    </span>
                  </button>
                );
              })
            : placeholderList.map((p) => (
                <button
                  key={p.profile}
                  type="button"
                  className={`dag-branch ${parallelActive ? "running" : ""}`}
                  onClick={onSelectBranchTab}
                >
                  {parallelActive && <Loader2 size={11} />}
                  <span>
                    {p.profile}·{p.short}
                  </span>
                </button>
              ))}
        </div>

        <ArrowRight size={13} style={{ color: "var(--ink-faint)", flexShrink: 0 }} />

        {/* Node 3: Aggregate & Conditional Commit */}
        <div className={`dag-node ${commitState}`}>
          {commitState === "active" ? (
            <Loader2 size={12} />
          ) : (
            <Database size={12} />
          )}
          <span>Commit PLAN#{targetVersion}</span>
        </div>
      </div>

      <div className="dag-meta">
        {isRunning && job
          ? `RUNNING · ${job.current_step}`
          : session?.plan
          ? `VERIFIED · ${session.plan.solve_seconds}s · 0 VIOLATIONS`
          : "IDLE · READY TO SOLVE"}
      </div>
    </section>
  );
};