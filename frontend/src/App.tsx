import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  Loader2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import {
  EventSetupModal,
  type DynamicSessionPayload,
} from "./components/EventSetupModal";
import { FloorplanCanvas, type CanvasLens } from "./components/FloorplanCanvas";
import { InspectorPanel, type InspectorTab } from "./components/InspectorPanel";
import { LateRsvpModal, type CustomRsvpPayload } from "./components/LateRsvpModal";
import type { GroupInfo, JobStatus, SessionState, TableInfo } from "./types";

const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const STORAGE_KEY = "shaadi_seating_wedding_id";

function csvEscape(val: string | number | boolean): string {
  const s = String(val);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function App() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [job, setJob] = useState<JobStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeLens, setActiveLens] = useState<CanvasLens>("seating");
  const [activeTab, setActiveTab] = useState<InspectorTab>("overview");
  const [selectedTableId, setSelectedTableId] = useState<string>("T01");
  const [searchQuery, setSearchQuery] = useState("");
  const [focusedDiffGroupId, setFocusedDiffGroupId] = useState<string | null>(null);
  const [rsvpModalOpen, setRsvpModalOpen] = useState(false);
  const [setupModalOpen, setSetupModalOpen] = useState(false);

  const fetchPlan = useCallback(async (weddingId: string): Promise<SessionState | null> => {
    try {
      const res = await fetch(`${API_URL}/plan/${weddingId}`);
      if (!res.ok) return null;
      const data: SessionState = await res.json();
      setSession(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  const pollJobUntilDone = useCallback(
    async (weddingId: string, jobId: string, mode: "INITIAL" | "REPAIR") => {
      while (true) {
        await new Promise((r) => setTimeout(r, 850));
        const res = await fetch(`${API_URL}/status/${weddingId}/${jobId}`);
        if (!res.ok) throw new Error("Failed polling workflow status");
        const st: JobStatus = await res.json();
        setJob(st);
        if (st.status !== "QUEUED" && st.status !== "RUNNING") {
          const updated = await fetchPlan(weddingId);
          if (st.status === "FAILED") {
            setError(st.error || "Workflow execution failed");
          } else if (st.status === "COMPLETED_INFEASIBLE") {
            setError(st.error || "All repair tiers were infeasible under current table locks");
            setActiveTab("overview");
          } else {
            setActiveTab("overview");
            const movedCount = updated?.plan?.validation.moved_details?.length ?? 0;
            setActiveLens(mode === "REPAIR" && movedCount > 0 ? "diff" : "seating");
          }
          break;
        }
      }
    },
    [fetchPlan]
  );

  const runInitialSolveFor = useCallback(
    async (weddingId: string) => {
      const res = await fetch(`${API_URL}/solve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wedding_id: weddingId }),
      });
      if (!res.ok) throw new Error("Could not start initial parallel solve");
      const started = await res.json();
      setJob({
        job_id: started.job_id,
        mode: "INITIAL",
        status: "QUEUED",
        current_step: "QUEUED",
        target_version: started.target_version,
      });
      await pollJobUntilDone(weddingId, started.job_id, "INITIAL");
    },
    [pollJobUntilDone]
  );

  const createSessionWithPayload = useCallback(
    async (payload: DynamicSessionPayload, autoSolve: boolean) => {
      setSetupModalOpen(false);
      setError(null);
      setBusy(true);
      setJob(null);
      setFocusedDiffGroupId(null);
      try {
        const res = await fetch(`${API_URL}/session`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            body.error || "Backend unreachable. Verify local_server.py is running on port 8000."
          );
        }
        localStorage.setItem(STORAGE_KEY, body.wedding_id);
        const loaded = await fetchPlan(body.wedding_id);
        const firstTable = loaded?.wedding.tables[0]?.table_id || "T01";
        setSelectedTableId(firstTable);
        setActiveLens("seating");
        setActiveTab("overview");
        setSearchQuery("");

        if (autoSolve) {
          await runInitialSolveFor(body.wedding_id);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to create wedding session");
      } finally {
        setBusy(false);
      }
    },
    [fetchPlan, runInitialSolveFor]
  );

  useEffect(() => {
    (async () => {
      const savedId = localStorage.getItem(STORAGE_KEY);
      if (savedId) {
        const loaded = await fetchPlan(savedId);
        if (loaded) {
          const firstTable = loaded.wedding.tables[0]?.table_id || "T01";
          setSelectedTableId(firstTable);
          return;
        }
      }
      await createSessionWithPayload({ seed: 42 }, false);
    })();
  }, [fetchPlan, createSessionWithPayload]);

  const handleInitialSolve = async () => {
    if (!session) return;
    setError(null);
    setBusy(true);
    setFocusedDiffGroupId(null);
    try {
      await runInitialSolveFor(session.wedding_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Initial solve failed");
    } finally {
      setBusy(false);
    }
  };

  const triggerLateRsvp = async (customPayload?: CustomRsvpPayload) => {
    if (!session) return;
    setRsvpModalOpen(false);
    setError(null);
    setBusy(true);
    setFocusedDiffGroupId(null);
    try {
      const res = await fetch(`${API_URL}/rsvp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wedding_id: session.wedding_id,
          locked_tables: session.locked_tables,
          ...(customPayload || {}),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Could not start late-RSVP repair workflow");
      }
      const started = await res.json();
      setJob({
        job_id: started.job_id,
        mode: "REPAIR",
        status: "QUEUED",
        current_step: "QUEUED",
        target_version: started.target_version,
      });
      await pollJobUntilDone(session.wedding_id, started.job_id, "REPAIR");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Late-RSVP repair failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCommitProfile = async (profile: string) => {
    if (!session || !session.plan) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/commit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wedding_id: session.wedding_id,
          version: session.plan.version,
          profile,
        }),
      });
      if (!res.ok) throw new Error("Failed switching active plan");
      const updated = await fetchPlan(session.wedding_id);
      if (
        activeLens === "diff" &&
        (updated?.plan?.validation.moved_details?.length ?? 0) === 0
      ) {
        setActiveLens("seating");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Commit failed");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLock = async (tableId: string) => {
    if (!session) return;
    const isLocked = session.locked_tables.includes(tableId);
    const nextLocks = isLocked
      ? session.locked_tables.filter((t) => t !== tableId)
      : [...session.locked_tables, tableId];

    setSession({ ...session, locked_tables: nextLocks });
    try {
      await fetch(`${API_URL}/locks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wedding_id: session.wedding_id,
          locked_tables: nextLocks,
        }),
      });
    } catch {
      setError("Failed persisting table lock to backend");
    }
  };

  const handleSelectTableFromCanvas = useCallback((tableId: string) => {
    setSelectedTableId(tableId);
    setActiveTab("table");
  }, []);

  const derived = useMemo(() => {
    const tableMap = new Map<string, TableInfo>();
    const byTable: Record<string, GroupInfo[]> = {};

    if (session) {
      for (const t of session.wedding.tables) {
        tableMap.set(t.table_id, t);
        byTable[t.table_id] = [];
      }
      const assignment = session.plan?.assignment || {};
      for (const g of session.wedding.groups) {
        const tid = assignment[g.group_id];
        if (tid && byTable[tid]) byTable[tid].push(g);
      }
    }

    const movedDetails = session?.plan?.validation.moved_details || [];
    const movedGroupIds = new Set(movedDetails.map((m) => m.group_id));
    const movedTables = new Set([
      ...movedDetails.map((m) => m.from_table),
      ...movedDetails.map((m) => m.to_table),
    ]);
    const recentGroupIds = new Set(session?.recent_group_ids || []);
    const assignment = session?.plan?.assignment || {};
    const recentTables = new Set(
      (session?.recent_group_ids || []).map((gid) => assignment[gid]).filter(Boolean)
    );

    const q = searchQuery.trim().toLowerCase();
    const matchedTables = new Set<string>();
    if (q && session) {
      for (const g of session.wedding.groups) {
        const tid = assignment[g.group_id];
        if (
          g.label.toLowerCase().includes(q) ||
          g.group_id.toLowerCase().includes(q) ||
          (tid && tid.toLowerCase().includes(q))
        ) {
          if (tid) matchedTables.add(tid);
        }
      }
    }

    return {
      tableMap,
      byTable,
      movedDetails,
      movedGroupIds,
      movedTables,
      recentGroupIds,
      recentTables,
      matchedTables,
    };
  }, [session, searchQuery]);

  const handleExportCsv = () => {
    if (!session || !session.plan) return;
    const headers = [
      "Table",
      "Zone",
      "WarmthScore",
      "GroupID",
      "FamilyLabel",
      "Side",
      "Guests",
      "SeatUnits",
      "Tier",
      "Elder",
      "WheelchairSlots",
      "Status",
    ];

    const rows: string[] = [headers.join(",")];
    for (const t of session.wedding.tables) {
      const groups = derived.byTable[t.table_id] || [];
      for (const g of groups) {
        const status = derived.recentGroupIds.has(g.group_id)
          ? "LATE_RSVP"
          : derived.movedGroupIds.has(g.group_id)
          ? "MOVED"
          : "SEATED";
        rows.push(
          [
            t.table_id,
            t.zone,
            t.warmth_score,
            g.group_id,
            g.label,
            g.side,
            g.size,
            g.units,
            g.tier,
            g.has_elder ? "Yes" : "No",
            g.wheelchair_count,
            status,
          ]
            .map(csvEscape)
            .join(",")
        );
      }
    }

    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `shaadi-seating-PLAN-${session.plan.version}-${session.plan.committed_profile}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const isSolving = Boolean(job && (job.status === "QUEUED" || job.status === "RUNNING"));
  const planValid = Boolean(session?.plan?.validation.valid);
  const totalGuests =
    session?.plan?.validation.kpis.total_guests ??
    session?.wedding.stats.total_guests ??
    0;
  const totalTables = session?.wedding.tables.length ?? 0;

  return (
    <div className="studio-root">
      {/* Single Calm Top Bar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              {/* Round banquet table */}
              <circle cx="12" cy="12" r="4.4" stroke="currentColor" strokeWidth="1.8" />
              <circle cx="12" cy="12" r="1.4" fill="#fcd34d" />
              {/* 6 radial seats around the table */}
              <circle cx="12" cy="3.2" r="1.65" fill="currentColor" />
              <circle cx="19.6" cy="7.6" r="1.65" fill="currentColor" />
              <circle cx="19.6" cy="16.4" r="1.65" fill="currentColor" />
              <circle cx="12" cy="20.8" r="1.65" fill="currentColor" />
              <circle cx="4.4" cy="16.4" r="1.65" fill="currentColor" />
              <circle cx="4.4" cy="7.6" r="1.65" fill="currentColor" />
            </svg>
          </div>
          <h1 className="brand-name">Shaadi Seating Solver</h1>
          <span className="status-dot-pill">
            <span
              className={`status-dot ${isSolving ? "busy" : planValid ? "ok" : ""}`}
            />
            {isSolving && job
              ? `${job.mode} · ${job.current_step}`
              : session?.plan
              ? `PLAN#${session.plan.version} · ${session.plan.committed_profile} · ${totalGuests}p · ${session.plan.validation.violation_count} viol`
              : `DRAFT · ${totalGuests} GUESTS · ${totalTables} TABLES`}
          </span>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setSetupModalOpen(true)}
            disabled={busy}
            title="Configure guest count, table size, or upload a CSV guest list"
          >
            <SlidersHorizontal size={13} />
            Setup Event
          </button>

          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={handleExportCsv}
            disabled={!session?.plan || busy}
            title="Export verified CSV seating chart"
            aria-label="Export CSV"
          >
            <Download size={15} />
          </button>

          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => createSessionWithPayload({ seed: 42 }, false)}
            disabled={busy}
            title="Reset to 400-guest Hero preset"
            aria-label="Reset sample"
          >
            <RotateCcw size={15} />
          </button>

          <span className="divider-v" />

          <button
            type="button"
            className="btn btn-dark"
            onClick={handleInitialSolve}
            disabled={busy || !session}
          >
            {busy && job?.mode === "INITIAL" ? (
              <Loader2 size={14} className="spin-icon" />
            ) : (
              <Play size={14} />
            )}
            {session?.plan
              ? "Re-Solve"
              : totalGuests > 0
              ? `Optimize ${totalGuests} Guests`
              : "Optimize"}
          </button>

          <button
            type="button"
            className="btn btn-crimson"
            onClick={() => setRsvpModalOpen(true)}
            disabled={busy || !session?.plan}
          >
            {busy && job?.mode === "REPAIR" ? (
              <Loader2 size={14} className="spin-icon" />
            ) : (
              <Sparkles size={14} />
            )}
            + Late RSVP
          </button>
        </div>
      </header>

      {/* Error Strip */}
      {error && (
        <div className="error-strip" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <main className="workspace">
        <FloorplanCanvas
          session={session}
          job={job}
          activeLens={activeLens}
          onLensChange={setActiveLens}
          byTable={derived.byTable}
          tableMap={derived.tableMap}
          selectedTableId={selectedTableId}
          onSelectTable={handleSelectTableFromCanvas}
          movedDetails={derived.movedDetails}
          movedTables={derived.movedTables}
          recentTables={derived.recentTables}
          matchedTables={derived.matchedTables}
          focusedDiffGroupId={focusedDiffGroupId}
        />

        <InspectorPanel
          session={session}
          job={job}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          selectedTableId={selectedTableId}
          onSelectTable={setSelectedTableId}
          byTable={derived.byTable}
          tableMap={derived.tableMap}
          movedDetails={derived.movedDetails}
          movedGroupIds={derived.movedGroupIds}
          recentGroupIds={derived.recentGroupIds}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onToggleLock={handleToggleLock}
          onCommitProfile={handleCommitProfile}
          onFocusDiffGroup={setFocusedDiffGroupId}
          busy={busy}
        />
      </main>

      {/* Dynamic Event & CSV Guest List Modal */}
      <EventSetupModal
        open={setupModalOpen}
        busy={busy}
        onClose={() => setSetupModalOpen(false)}
        onCreateSession={createSessionWithPayload}
      />

      {/* Late-RSVP Scenario Modal */}
      <LateRsvpModal
        open={rsvpModalOpen}
        rsvpCount={session?.rsvp_count ?? 0}
        lockedTables={session?.locked_tables ?? []}
        busy={busy}
        onClose={() => setRsvpModalOpen(false)}
        onSubmitHero={() => triggerLateRsvp()}
        onSubmitCustom={(payload) => triggerLateRsvp(payload)}
      />
    </div>
  );
}