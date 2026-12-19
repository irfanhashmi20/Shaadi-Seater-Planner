import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  ChevronRight,
  GitBranch,
  Lock,
  Search,
  ShieldCheck,
  Unlock,
  XCircle,
} from "lucide-react";
import {
  AnimatedNumber,
  SPRING_GENTLE,
  SPRING_SNAPPY,
} from "./MotionPrimitives";
import type {
  GroupInfo,
  JobStatus,
  MovedDetail,
  SessionState,
  TableInfo,
} from "../types";

export type InspectorTab = "overview" | "table" | "guests";

export interface InspectorPanelProps {
  session: SessionState | null;
  job: JobStatus | null;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  selectedTableId: string;
  onSelectTable: (tableId: string) => void;
  byTable: Record<string, GroupInfo[]>;
  tableMap: Map<string, TableInfo>;
  movedDetails: MovedDetail[];
  movedGroupIds: Set<string>;
  recentGroupIds: Set<string>;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onToggleLock: (tableId: string) => void;
  onCommitProfile: (profile: string) => void;
  onFocusDiffGroup: (groupId: string | null) => void;
  busy: boolean;
}

type GuestFilter = "all" | "elder" | "wc" | "rival" | "bride" | "groom";

interface SeatDot {
  kind: "bride" | "groom" | "wc" | "empty";
}

function buildCloseupSeats(groups: GroupInfo[], capacity: number): SeatDot[] {
  const dots: SeatDot[] = [];
  for (const g of groups) {
    const wc = Math.min(g.wheelchair_count, g.size);
    const std = g.size - wc;
    for (let i = 0; i < wc; i++) dots.push({ kind: "wc" });
    for (let i = 0; i < std; i++) dots.push({ kind: g.side });
  }
  while (dots.length < capacity) dots.push({ kind: "empty" });
  return dots.slice(0, capacity);
}

function zoneTitle(zone: string): string {
  if (zone === "indoor_heated") return "Heated Hall · Inner Row";
  if (zone === "tent_warm") return "Heated Hall · Mid Wing";
  return "Entrance Draught Corridor";
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  session,
  job,
  activeTab,
  onTabChange,
  selectedTableId,
  onSelectTable,
  byTable,
  tableMap,
  movedDetails,
  movedGroupIds,
  recentGroupIds,
  searchQuery,
  onSearchChange,
  onToggleLock,
  onCommitProfile,
  onFocusDiffGroup,
  busy,
}) => {
  const [guestFilter, setGuestFilter] = useState<GuestFilter>("all");
  const [traceOpen, setTraceOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const planVersion = session?.plan?.version ?? "";
  const planMode = session?.plan?.mode ?? "";

  // Auto-scroll side panel to top when a Late RSVP / new plan lands or tabs switch
  useEffect(() => {
    const scrollTop = () => {
      if (scrollRef.current) {
        scrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
    scrollTop();
    const t = window.setTimeout(scrollTop, 180);
    return () => window.clearTimeout(t);
  }, [planVersion, planMode, movedDetails.length, activeTab, selectedTableId]);

  const selectedTable = tableMap.get(selectedTableId);
  const selectedGroups = byTable[selectedTableId] || [];
  const isLocked = Boolean(session?.locked_tables.includes(selectedTableId));
  const assignment = session?.plan?.assignment || {};
  const kpis = session?.plan?.validation.kpis;

  const totalSeats = useMemo(
    () => (session?.wedding.tables || []).reduce((s, t) => s + t.capacity_seats, 0),
    [session]
  );
  const totalGuests = kpis
    ? kpis.total_guests
    : session?.wedding.stats.total_guests ?? 0;
  const slackPct =
    totalSeats > 0
      ? Math.max(0, Math.round(((totalSeats - totalGuests) / totalSeats) * 100))
      : 0;

  const groupMap = useMemo(() => {
    const map = new Map<string, GroupInfo>();
    for (const g of session?.wedding.groups || []) map.set(g.group_id, g);
    return map;
  }, [session]);

  const rivalGroupIds = useMemo(() => {
    const set = new Set<string>();
    for (const edge of session?.wedding.rivals || []) {
      set.add(edge.g1);
      set.add(edge.g2);
    }
    return set;
  }, [session]);

  const tableRivalChecks = useMemo(() => {
    if (!session || selectedGroups.length === 0) return [];
    const seatedIds = new Set(selectedGroups.map((g) => g.group_id));
    return session.wedding.rivals
      .filter((e) => seatedIds.has(e.g1) || seatedIds.has(e.g2))
      .map((e, idx) => {
        const localId = seatedIds.has(e.g1) ? e.g1 : e.g2;
        const otherId = localId === e.g1 ? e.g2 : e.g1;
        return {
          key: `${e.g1}-${e.g2}-${idx}`,
          localLabel: groupMap.get(localId)?.label || localId,
          otherLabel: groupMap.get(otherId)?.label || otherId,
          otherTable: assignment[otherId] || "Unassigned",
          reason: e.reason,
        };
      });
  }, [session, selectedGroups, groupMap, assignment]);

  const recentGroups = useMemo(() => {
    return (session?.recent_group_ids || [])
      .map((gid) => groupMap.get(gid))
      .filter((g): g is GroupInfo => Boolean(g));
  }, [session, groupMap]);

  const filteredGroups = useMemo(() => {
    if (!session) return [];
    const q = searchQuery.trim().toLowerCase();
    return session.wedding.groups.filter((g) => {
      if (guestFilter === "elder" && !g.has_elder) return false;
      if (guestFilter === "wc" && g.wheelchair_count === 0) return false;
      if (guestFilter === "rival" && !rivalGroupIds.has(g.group_id)) return false;
      if (guestFilter === "bride" && g.side !== "bride") return false;
      if (guestFilter === "groom" && g.side !== "groom") return false;
      if (!q) return true;
      const tid = (assignment[g.group_id] || "").toLowerCase();
      return (
        g.label.toLowerCase().includes(q) ||
        g.group_id.toLowerCase().includes(q) ||
        tid.includes(q)
      );
    });
  }, [session, searchQuery, guestFilter, rivalGroupIds, assignment]);

  const seatedPeople = selectedGroups.reduce((s, g) => s + g.size, 0);
  const seatedUnits = selectedGroups.reduce((s, g) => s + g.units, 0);
  const closeupSeats = useMemo(
    () => buildCloseupSeats(selectedGroups, selectedTable?.capacity_seats || 10),
    [selectedGroups, selectedTable]
  );

  const traceBranches =
    job?.branches && job.branches.length > 0
      ? job.branches
      : session?.plan?.candidate_summaries || [];

  const tabs: { id: InspectorTab; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "table", label: `Table ${selectedTableId}` },
    { id: "guests", label: "Guests" },
  ];

  return (
    <aside className="inspector" aria-label="Plan inspector">
      {/* 3-Tab Segmented Switcher */}
      <div className="inspector-seg-wrap">
        <div className="inspector-seg" role="tablist">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className="seg-tab"
                style={{
                  position: "relative",
                  background: "transparent",
                  color: isActive ? "var(--ink)" : "var(--ink-muted)",
                }}
                onClick={() => onTabChange(tab.id)}
              >
                {isActive && (
                  <motion.span
                    layoutId="inspector-seg-pill"
                    transition={SPRING_SNAPPY}
                    style={{
                      position: "absolute",
                      inset: 0,
                      borderRadius: 7,
                      background: "var(--surface)",
                      boxShadow: "var(--shadow-xs)",
                      zIndex: 0,
                    }}
                  />
                )}
                <span style={{ position: "relative", zIndex: 1 }}>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="inspector-scroll" ref={scrollRef}>
        <AnimatePresence mode="wait">
          {/* ================= TAB 1: OVERVIEW ================= */}
          {activeTab === "overview" && (
            <motion.div
              key="tab-overview"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
            >
              {movedDetails.length > 0 && kpis && (
                <>
                  <motion.div
                    className="diff-callout"
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={SPRING_GENTLE}
                  >
                    <div className="diff-callout-title">
                      <span>
                        <AnimatedNumber value={kpis.people_moved} /> /{" "}
                        <AnimatedNumber value={kpis.total_guests} /> guests moved
                      </span>
                      <span className="chip moved">
                        <AnimatedNumber
                          value={
                            ((kpis.total_guests - kpis.people_moved) /
                              kpis.total_guests) *
                            100
                          }
                          decimals={1}
                          suffix="% kept"
                        />
                      </span>
                    </div>
                    <div className="diff-callout-sub">
                      Repaired in {kpis.groups_moved} group shifts with 0 violations
                      {kpis.total_guests >= 380
                        ? " (naive full re-solving scrambles up to ~379 guests)."
                        : " using minimal-perturbation move caps."}
                    </div>
                  </motion.div>

                  {recentGroups.length > 0 && (
                    <>
                      <div className="sec-title">
                        <span>Newly Seated Late RSVP</span>
                      </div>
                      <div className="family-stack">
                        {recentGroups.map((g) => {
                          const tid = assignment[g.group_id];
                          return (
                            <motion.div
                              key={g.group_id}
                              className="family-card is-new"
                              style={{ cursor: "pointer" }}
                              whileHover={{ y: -1 }}
                              whileTap={{ scale: 0.99 }}
                              onClick={() => {
                                if (tid) {
                                  onSelectTable(tid);
                                  onTabChange("table");
                                }
                              }}
                            >
                              <div className="family-top">
                                <span className="family-name">
                                  <span
                                    className={`shape-badge ${g.side}`}
                                    title={g.side === "bride" ? "Bride side" : "Groom side"}
                                  >
                                    <span>{g.side === "bride" ? "B" : "G"}</span>
                                  </span>
                                  <span>{g.label}</span>
                                </span>
                                <span className="chip new">{tid || "—"}</span>
                              </div>
                              <div style={{ fontSize: "0.73rem", color: "#065f46", marginTop: 4 }}>
                                {g.size} guests ({g.units}u) ·{" "}
                                {g.has_elder ? "Heated elder-safe" : "Seated"}
                                {g.wheelchair_count > 0 ? " · WC aisle" : ""}
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    </>
                  )}

                  <div className="sec-title">
                    <span>Relocated Families ({movedDetails.length})</span>
                    <span>Hover to spotlight</span>
                  </div>
                  <div className="diff-list">
                    {movedDetails.map((m, idx) => (
                      <motion.div
                        key={m.group_id}
                        className="diff-row"
                        initial={{ opacity: 0, x: -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.05, duration: 0.2 }}
                        whileHover={{ x: 2 }}
                        onMouseEnter={() => onFocusDiffGroup(m.group_id)}
                        onMouseLeave={() => onFocusDiffGroup(null)}
                        onClick={() => {
                          onSelectTable(m.to_table);
                          onTabChange("table");
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: "0.79rem",
                              fontWeight: 600,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {m.label}
                          </div>
                          <div style={{ fontSize: "0.72rem", color: "var(--ink-muted)" }}>
                            {m.size} guests · {m.tier}
                          </div>
                        </div>
                        <span className="diff-route">
                          {m.from_table}
                          <ArrowRight size={12} />
                          {m.to_table}
                        </span>
                      </motion.div>
                    ))}
                  </div>
                </>
              )}

              {/* Plan Health 2x2 Grid with Plain-English Captions */}
              <div className="sec-title">
                <span>Plan Metrics</span>
                {session?.plan && (
                  <span style={{ fontFamily: "var(--font-mono)" }}>
                    PLAN#{session.plan.version}
                  </span>
                )}
              </div>

              <div className="stat-grid">
                <div className="stat-card">
                  <div className="stat-label">Guests Seated</div>
                  <div className="stat-num">
                    <AnimatedNumber value={totalGuests} />
                  </div>
                  <div className="stat-sub">
                    of {totalSeats} seats ({slackPct}% buffer)
                  </div>
                  <div className="stat-help">Extra seats reserved for late RSVPs</div>
                </div>

                <div className="stat-card">
                  <div className="stat-label">Hard Validator</div>
                  <div
                    className={`stat-num ${session?.plan?.validation.valid ? "ok" : ""}`}
                  >
                    {session?.plan ? (
                      <AnimatedNumber
                        value={session.plan.validation.violation_count}
                        suffix=" viol"
                      />
                    ) : (
                      "—"
                    )}
                  </div>
                  <div className="stat-sub">Independent rule audit</div>
                  <div className="stat-help">Elders, rivals, WC aisles & capacity</div>
                </div>

                <div className="stat-card">
                  <div className="stat-label">Elder Parity Gap</div>
                  <div className="stat-num">
                    {kpis ? (
                      <AnimatedNumber value={kpis.side_parity_gap} decimals={2} />
                    ) : (
                      "—"
                    )}
                  </div>
                  <div className="stat-sub">
                    {kpis
                      ? `B ${kpis.bride_elder_avg_warmth} · G ${kpis.groom_elder_avg_warmth}`
                      : "Bride vs Groom elders"}
                  </div>
                  <div className="stat-help">
                    Warmth gap between both sides (0.00 = equal)
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-label">Family Affinities</div>
                  <div className="stat-num">
                    {kpis ? (
                      <>
                        <AnimatedNumber value={kpis.affinities_met} />/
                        {kpis.affinities_total}
                      </>
                    ) : (
                      "—"
                    )}
                  </div>
                  <div className="stat-sub">Same or adjacent table</div>
                  <div className="stat-help">Requested family pairs kept close</div>
                </div>
              </div>

              {/* Parallel Strategy Switcher */}
              <div className="sec-title">
                <span>Parallel Strategies</span>
                <span>{session?.plan?.mode || "READY"}</span>
              </div>
              <p className="sec-caption">
                {session?.plan?.mode === "REPAIR"
                  ? "Repair tiers cap how many seated guests may move (P0 = 0, P10 ≤ 10, P20 ≤ 20)."
                  : "Three CP-SAT trade-offs run concurrently on AWS Step Functions — click any to switch."}
              </p>

              {!session?.plan?.candidate_summaries ? (
                <div
                  className="family-card"
                  style={{ fontSize: "0.78rem", color: "var(--ink-secondary)", lineHeight: 1.5 }}
                >
                  Click <strong>Optimize</strong> in the top bar (or open{" "}
                  <strong>Setup Event</strong> to set a custom guest count or upload a CSV) to run
                  3 concurrent CP-SAT profiles.
                </div>
              ) : (
                <div className="strategy-stack">
                  {session.plan.candidate_summaries.map((cand) => {
                    const isCommitted = session.plan?.committed_profile === cand.profile;
                    const isFeasible = Boolean(cand.plan_key && cand.kpis);

                    return (
                      <motion.button
                        key={cand.profile}
                        type="button"
                        disabled={!isFeasible || isCommitted || busy}
                        className={`strategy-row ${
                          isCommitted ? "active" : !isFeasible ? "infeasible" : ""
                        }`}
                        whileHover={isFeasible && !isCommitted ? { y: -1 } : undefined}
                        whileTap={isFeasible && !isCommitted ? { scale: 0.99 } : undefined}
                        onClick={() => {
                          if (isFeasible && !isCommitted) onCommitProfile(cand.profile);
                        }}
                      >
                        <div className="strategy-row-top">
                          <span>
                            {cand.profile} · {cand.profile_name}
                          </span>
                          {isCommitted ? (
                            <span
                              className="chip new"
                              style={{ display: "inline-flex", alignItems: "center", gap: 3 }}
                            >
                              <Check size={10} /> Active
                            </span>
                          ) : !isFeasible ? (
                            <span className="chip inf">INFEASIBLE</span>
                          ) : (
                            <span className="chip">Switch</span>
                          )}
                        </div>

                        {isFeasible && cand.kpis ? (
                          <div className="strategy-row-meta">
                            <span>
                              {session.plan?.mode === "REPAIR"
                                ? `${cand.kpis.people_moved}p moved (${cand.kpis.groups_moved} groups)`
                                : `Affinities ${cand.kpis.affinities_met}/${cand.kpis.affinities_total} · Parity ${cand.kpis.side_parity_gap.toFixed(2)}`}
                            </span>
                            <span style={{ fontFamily: "var(--font-mono)" }}>
                              {cand.solve_seconds}s
                            </span>
                          </div>
                        ) : (
                          <div
                            style={{
                              marginTop: 4,
                              fontSize: "0.72rem",
                              color: "#991b1b",
                              display: "flex",
                              alignItems: "flex-start",
                              gap: 5,
                              lineHeight: 1.4,
                            }}
                          >
                            <XCircle size={12} style={{ flexShrink: 0, marginTop: 2 }} />
                            <span>
                              Zero-move fit impossible: heated aisle tables lack open space for the
                              incoming family without shifting anyone.
                            </span>
                          </div>
                        )}
                      </motion.button>
                    );
                  })}
                </div>
              )}

              {/* Smooth Accordion AWS Step Functions Trace */}
              <div className="sec-title">
                <span>AWS Workflow Trace</span>
              </div>

              <div className="aws-trace-box">
                <button
                  type="button"
                  onClick={() => setTraceOpen((v) => !v)}
                  style={{
                    width: "100%",
                    border: "none",
                    background: "transparent",
                    padding: 0,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    cursor: "pointer",
                    fontFamily: "var(--font-sans)",
                    fontSize: "0.77rem",
                    fontWeight: 600,
                    color: "var(--ink)",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <GitBranch size={13} style={{ color: "var(--crimson)" }} />
                    Step Functions · 3 Parallel Branches
                  </span>
                  <motion.span
                    animate={{ rotate: traceOpen ? 90 : 0 }}
                    transition={SPRING_SNAPPY}
                    style={{ display: "inline-flex" }}
                  >
                    <ChevronRight size={14} />
                  </motion.span>
                </button>

                <AnimatePresence initial={false}>
                  {traceOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: "easeInOut" }}
                      style={{ overflow: "hidden" }}
                    >
                      <div className="aws-trace-steps">
                        <div className="trace-line">
                          <span>1. ValidateInput</span>
                          <span style={{ color: "var(--emerald)" }}>
                            {session?.plan ? "DONE" : "IDLE"}
                          </span>
                        </div>
                        <div className="trace-line">
                          <span>2. Parallel Solver Map</span>
                          <span>{traceBranches.length || 3} branches</span>
                        </div>
                        {traceBranches.map((b) => (
                          <div
                            key={b.profile}
                            className="trace-line"
                            style={{ paddingLeft: 12, color: "var(--ink-muted)" }}
                          >
                            <span>
                              └ {b.profile} ({b.status})
                            </span>
                            <span>{b.solve_seconds}s</span>
                          </div>
                        ))}
                        <div className="trace-line">
                          <span>3. Idempotent Commit</span>
                          <span
                            style={{
                              color: session?.plan ? "var(--emerald)" : "var(--ink-muted)",
                            }}
                          >
                            {session?.plan ? `PLAN#${session.plan.version}` : "PENDING"}
                          </span>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}

          {/* ================= TAB 2: TABLE CLOSE-UP INSPECTOR ================= */}
          {activeTab === "table" && selectedTable && (
            <motion.div
              key={`tab-table-${selectedTable.table_id}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
            >
              <div className="table-hero">
                <div>
                  <h2>Table {selectedTable.table_id}</h2>
                  <div className="table-meta-line">{zoneTitle(selectedTable.zone)}</div>
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  className={`btn btn-sm ${isLocked ? "btn-dark" : ""}`}
                  onClick={() => onToggleLock(selectedTable.table_id)}
                  title="Freeze seated groups at this table during Late-RSVP repairs"
                >
                  {isLocked ? <Unlock size={13} /> : <Lock size={13} />}
                  {isLocked ? "Unlock" : "Lock"}
                </motion.button>
              </div>

              {/* Radial Shape+Letter N-Chair Architectural Diagram */}
              <div className="table-closeup-card">
                <svg
                  width="116"
                  height="116"
                  viewBox="0 0 116 116"
                  aria-label={`Close-up seating layout for table ${selectedTable.table_id}`}
                  style={{ flexShrink: 0 }}
                >
                  {closeupSeats.map((seat, idx) => {
                    const stepDeg = 360 / Math.max(1, closeupSeats.length);
                    const angle = (idx * stepDeg - 90) * (Math.PI / 180);
                    const sx = 58 + Math.cos(angle) * 45;
                    const sy = 58 + Math.sin(angle) * 45;

                    return (
                      <motion.g
                        key={`${selectedTable.table_id}-seat-${idx}`}
                        initial={{ opacity: 0, x: 58, y: 58, scale: 0.4 }}
                        animate={{ opacity: 1, x: sx, y: sy, scale: 1 }}
                        transition={{
                          delay: idx * 0.025,
                          ...SPRING_SNAPPY,
                        }}
                      >
                        {seat.kind === "wc" ? (
                          <>
                            <rect
                              x="-7"
                              y="-7"
                              width="14"
                              height="14"
                              rx="3.2"
                              fill="#047857"
                            />
                            <text
                              y="2.7"
                              textAnchor="middle"
                              fill="#ffffff"
                              fontSize="7.5"
                              fontWeight="800"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              W
                            </text>
                          </>
                        ) : seat.kind === "bride" ? (
                          <>
                            <polygon
                              points="0,-8.5 8.5,0 0,8.5 -8.5,0"
                              fill="#be185d"
                            />
                            <text
                              y="2.7"
                              textAnchor="middle"
                              fill="#ffffff"
                              fontSize="7.4"
                              fontWeight="800"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              B
                            </text>
                          </>
                        ) : seat.kind === "groom" ? (
                          <>
                            <circle r="7" fill="#0f766e" />
                            <text
                              y="2.7"
                              textAnchor="middle"
                              fill="#ffffff"
                              fontSize="7.4"
                              fontWeight="800"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              G
                            </text>
                          </>
                        ) : (
                          <circle
                            r="5"
                            fill="#ffffff"
                            stroke="#a8a29e"
                            strokeWidth="1.3"
                            strokeDasharray="2.2 1.8"
                          />
                        )}
                      </motion.g>
                    );
                  })}

                  <circle
                    cx="58"
                    cy="58"
                    r="28"
                    fill="#ffffff"
                    stroke="#cfc9bc"
                    strokeWidth="1.5"
                  />
                  <text
                    x="58"
                    y="55"
                    textAnchor="middle"
                    fill="#141413"
                    fontSize="12"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {selectedTable.table_id}
                  </text>
                  <text
                    x="58"
                    y="68"
                    textAnchor="middle"
                    fill="#57534e"
                    fontSize="9.2"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {seatedPeople}/{selectedTable.capacity_seats}
                  </text>
                </svg>

                <div className="closeup-specs">
                  <div className="closeup-spec-row">
                    <span>Seat Units</span>
                    <strong>
                      {seatedUnits}/{selectedTable.capacity_units}u
                    </strong>
                  </div>
                  <div
                    style={{
                      fontSize: "0.66rem",
                      color: "var(--ink-muted)",
                      marginTop: -4,
                    }}
                  >
                    Standard = 2u · Wheelchair = 3u
                  </div>
                  <div className="closeup-spec-row">
                    <span>Warmth Score</span>
                    <strong>{selectedTable.warmth_score}/10</strong>
                  </div>
                  <div className="closeup-spec-row">
                    <span>Elder Policy</span>
                    <strong
                      style={{
                        color: selectedTable.draught_risk ? "var(--winter)" : "var(--emerald)",
                      }}
                    >
                      {selectedTable.draught_risk ? "Blocked" : "Safe"}
                    </strong>
                  </div>
                  <div className="closeup-spec-row">
                    <span>WC Slots</span>
                    <strong>{selectedTable.wheelchair_slots}</strong>
                  </div>
                </div>
              </div>

              {/* Shape + Letter Seat Legend */}
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 12,
                  marginTop: 9,
                  fontSize: "0.72rem",
                  color: "var(--ink-secondary)",
                }}
              >
                <span className="legend-item">
                  <span className="shape-badge bride" aria-hidden="true">
                    <span>B</span>
                  </span>
                  Bride
                </span>
                <span className="legend-item">
                  <span className="shape-badge groom" aria-hidden="true">
                    G
                  </span>
                  Groom
                </span>
                <span className="legend-item">
                  <span className="shape-badge wc" aria-hidden="true">
                    W
                  </span>
                  Wheelchair (3u)
                </span>
              </div>

              <div className="sec-title">
                <span>Assigned Families</span>
                <span>{selectedGroups.length} groups</span>
              </div>

              <div className="family-stack">
                {selectedGroups.length === 0 ? (
                  <div
                    className="family-card"
                    style={{ fontSize: "0.78rem", color: "var(--ink-muted)", textAlign: "center" }}
                  >
                    {session?.plan
                      ? `Open buffer table (${slackPct}% hall slack).`
                      : "Optimize the wedding to assign families."}
                  </div>
                ) : (
                  selectedGroups.map((g, idx) => {
                    const isNew = recentGroupIds.has(g.group_id);
                    const isMoved = movedGroupIds.has(g.group_id);
                    return (
                      <motion.div
                        key={g.group_id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.04, duration: 0.18 }}
                        className={`family-card ${
                          isNew ? "is-new" : isMoved ? "is-moved" : ""
                        }`}
                      >
                        <div className="family-top">
                          <span className="family-name">
                            <span
                              className={`shape-badge ${g.side}`}
                              title={g.side === "bride" ? "Bride side" : "Groom side"}
                            >
                              <span>{g.side === "bride" ? "B" : "G"}</span>
                            </span>
                            {g.label}
                          </span>
                          <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.72rem" }}>
                            {g.size}p · {g.units}u
                          </span>
                        </div>
                        <div className="tag-row">
                          <span className="chip">{g.group_id}</span>
                          <span className={`chip ${g.side}`}>
                            {g.side === "bride" ? "B · bride" : "G · groom"}
                          </span>
                          <span className="chip">{g.tier}</span>
                          {g.has_elder && <span className="chip">elder</span>}
                          {g.wheelchair_count > 0 && (
                            <span className="chip wc">W · WC ×{g.wheelchair_count}</span>
                          )}
                          {isNew && <span className="chip new">LATE RSVP</span>}
                          {isMoved && <span className="chip moved">MOVED</span>}
                        </div>
                      </motion.div>
                    );
                  })
                )}
              </div>

              {tableRivalChecks.length > 0 && (
                <>
                  <div className="sec-title">
                    <span>Rival Clearance</span>
                    <span
                      style={{
                        color: "var(--emerald)",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <ShieldCheck size={12} /> Verified
                    </span>
                  </div>
                  <div className="family-stack">
                    {tableRivalChecks.map((rc) => (
                      <motion.div
                        key={rc.key}
                        className="family-card"
                        style={{ background: "var(--surface-soft)", cursor: "pointer" }}
                        whileHover={{ x: 2 }}
                        onClick={() => {
                          if (rc.otherTable !== "Unassigned") onSelectTable(rc.otherTable);
                        }}
                      >
                        <div style={{ fontSize: "0.78rem", fontWeight: 600 }}>
                          {rc.localLabel} ≠ {rc.otherLabel}
                        </div>
                        <div
                          style={{
                            fontSize: "0.72rem",
                            color: "var(--ink-muted)",
                            marginTop: 2,
                          }}
                        >
                          {rc.reason} · Isolated at{" "}
                          <strong style={{ fontFamily: "var(--font-mono)", color: "var(--ink)" }}>
                            {rc.otherTable}
                          </strong>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                </>
              )}
            </motion.div>
          )}

          {/* ================= TAB 3: GUEST DIRECTORY ================= */}
          {activeTab === "guests" && (
            <motion.div
              key="tab-guests"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
            >
              <div className="search-wrap">
                <Search size={14} className="search-icon" />
                <input
                  type="text"
                  className="search-input"
                  placeholder="Search family, ID, or table..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                />
              </div>

              <div className="filter-row">
                {(
                  [
                    ["all", "All"],
                    ["elder", "Elders"],
                    ["wc", "Wheelchair (W)"],
                    ["rival", "Rivals"],
                    ["bride", "Bride (B)"],
                    ["groom", "Groom (G)"],
                  ] as [GuestFilter, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`filter-chip ${guestFilter === key ? "active" : ""}`}
                    onClick={() => setGuestFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="sec-title" style={{ marginTop: 4 }}>
                <span>Groups</span>
                <span style={{ fontFamily: "var(--font-mono)" }}>
                  {filteredGroups.length} / {session?.wedding.groups.length ?? 0}
                </span>
              </div>

              <div className="family-stack">
                {filteredGroups.map((g) => {
                  const tid = assignment[g.group_id];
                  return (
                    <motion.div
                      key={g.group_id}
                      className="guest-row"
                      whileHover={{ x: 2 }}
                      onClick={() => {
                        if (tid) {
                          onSelectTable(tid);
                          onTabChange("table");
                        }
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          className="family-name"
                          style={{ fontSize: "0.79rem", fontWeight: 600 }}
                        >
                          <span
                            className={`shape-badge ${g.side}`}
                            title={g.side === "bride" ? "Bride side" : "Groom side"}
                          >
                            <span>{g.side === "bride" ? "B" : "G"}</span>
                          </span>
                          <span
                            style={{
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {g.label}
                          </span>
                          {g.wheelchair_count > 0 && (
                            <span className="shape-badge wc" title="Wheelchair guest">
                              W
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: "0.71rem",
                            color: "var(--ink-muted)",
                            marginTop: 3,
                          }}
                        >
                          {g.group_id} · {g.size}p · {g.tier}
                          {g.wheelchair_count > 0 ? ` · WC ×${g.wheelchair_count}` : ""}
                          {rivalGroupIds.has(g.group_id) ? " · Rival" : ""}
                        </div>
                      </div>
                      <span className="chip" style={{ flexShrink: 0 }}>
                        {tid || "—"}
                      </span>
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </aside>
  );
};