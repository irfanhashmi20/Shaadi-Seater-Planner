import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Accessibility,
  Flame,
  GitCompareArrows,
  LayoutGrid,
  Maximize2,
  RotateCcw,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  LiveSolveCapsule,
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

export type CanvasLens = "seating" | "thermal" | "rivals" | "wheelchair" | "diff";

export interface FloorplanCanvasProps {
  session: SessionState | null;
  job: JobStatus | null;
  activeLens: CanvasLens;
  onLensChange: (lens: CanvasLens) => void;
  byTable: Record<string, GroupInfo[]>;
  tableMap: Map<string, TableInfo>;
  selectedTableId: string;
  onSelectTable: (tableId: string) => void;
  movedDetails: MovedDetail[];
  movedTables: Set<string>;
  recentTables: Set<string>;
  matchedTables: Set<string>;
  focusedDiffGroupId: string | null;
}

interface HallLayout {
  width: number;
  height: number;
  centerX: number;
  rows: number;
  cols: number;
  halfCol: number;
  warmRows: number;
  draughtRows: number;
  warmSeats: number;
  draughtSeats: number;
  leftStart: number;
  colSpacing: number;
  aisleGap: number;
  rowSpacing: number;
  zoneAY: number;
  zoneAHeight: number;
  row0Y: number;
  zoneBY: number;
  zoneBHeight: number;
  draughtRow0Y: number;
  doorY: number;
  stageW: number;
  doorW: number;
  heaterXs: number[];
  airflowXs: number[];
  wcCols: number[];
}

function computeHallLayout(tables: TableInfo[]): HallLayout {
  const rows = tables.length ? Math.max(...tables.map((t) => t.row)) + 1 : 6;
  const cols = tables.length ? Math.max(...tables.map((t) => t.col)) + 1 : 8;
  const halfCol = Math.floor(cols / 2);

  const warmTables = tables.filter((t) => !t.draught_risk);
  const draughtTables = tables.filter((t) => t.draught_risk);
  const warmRows = warmTables.length
    ? Math.max(...warmTables.map((t) => t.row)) + 1
    : rows;
  const draughtRows = Math.max(0, rows - warmRows);
  const warmSeats = warmTables.reduce((s, t) => s + t.capacity_seats, 0);
  const draughtSeats = draughtTables.reduce((s, t) => s + t.capacity_seats, 0);

  const colSpacing = 108;
  const aisleGap = cols >= 2 ? 48 : 0;
  const baseMarginX = 96;
  const rawWidth = baseMarginX * 2 + Math.max(0, cols - 1) * colSpacing + aisleGap;
  const width = Math.max(680, rawWidth);
  const leftStart = baseMarginX + (width - rawWidth) / 2;
  const centerX = width / 2;

  const rowSpacing = 74;
  const zoneAY = 72;
  const row0Y = 128;
  const zoneAHeight =
    warmRows > 0 ? row0Y - zoneAY + (warmRows - 1) * rowSpacing + 52 : 0;

  const zoneBY = zoneAY + zoneAHeight + 12;
  const draughtRow0Y = zoneBY + 56;
  const zoneBHeight =
    draughtRows > 0 ? 56 + (draughtRows - 1) * rowSpacing + 52 : 0;

  const lastZoneBottom =
    draughtRows > 0 ? zoneBY + zoneBHeight : zoneAY + zoneAHeight;
  const doorY = lastZoneBottom + 12;
  const height = doorY + 46;

  const stageW = Math.min(320, Math.max(220, width * 0.36));
  const doorW = Math.min(250, Math.max(200, width * 0.28));

  const stageLeft = centerX - stageW / 2;
  const stageRight = centerX + stageW / 2;
  const heaterXs =
    width >= 820
      ? [
          Math.round(stageLeft * 0.42),
          Math.round(stageLeft * 0.76),
          Math.round(stageRight + (width - stageRight) * 0.24),
          Math.round(stageRight + (width - stageRight) * 0.58),
        ]
      : [
          Math.round(stageLeft * 0.55),
          Math.round(stageRight + (width - stageRight) * 0.45),
        ];

  const airflowXs = [-0.36, -0.18, 0, 0.18, 0.36].map((f) =>
    Math.round(centerX + f * doorW)
  );

  const wcCols = Array.from(
    new Set(tables.filter((t) => t.wheelchair_slots > 0).map((t) => t.col))
  ).sort((a, b) => a - b);

  return {
    width,
    height,
    centerX,
    rows,
    cols,
    halfCol,
    warmRows,
    draughtRows,
    warmSeats,
    draughtSeats,
    leftStart,
    colSpacing,
    aisleGap,
    rowSpacing,
    zoneAY,
    zoneAHeight,
    row0Y,
    zoneBY,
    zoneBHeight,
    draughtRow0Y,
    doorY,
    stageW,
    doorW,
    heaterXs,
    airflowXs,
    wcCols,
  };
}

function getTableCoords(t: TableInfo, layout: HallLayout): { cx: number; cy: number } {
  const cx =
    layout.leftStart +
    t.col * layout.colSpacing +
    (t.col >= layout.halfCol ? layout.aisleGap : 0);
  const cy =
    t.row < layout.warmRows
      ? layout.row0Y + t.row * layout.rowSpacing
      : layout.draughtRow0Y + (t.row - layout.warmRows) * layout.rowSpacing;
  return { cx, cy };
}

function getThermalColors(t: TableInfo): {
  fill: string;
  stroke: string;
  text: string;
} {
  if (t.draught_risk) {
    return t.warmth_score <= 2
      ? { fill: "#dbeafe", stroke: "#2563eb", text: "#1e3a8a" }
      : { fill: "#e0f2fe", stroke: "#3b82f6", text: "#1e40af" };
  }
  if (t.warmth_score >= 10)
    return { fill: "#ffe4d6", stroke: "#c2410c", text: "#7c2d12" };
  if (t.warmth_score >= 9)
    return { fill: "#ffedd5", stroke: "#ea580c", text: "#9a3412" };
  if (t.warmth_score >= 8)
    return { fill: "#fef3c7", stroke: "#d97706", text: "#92400e" };
  return { fill: "#fef9e7", stroke: "#ca8a04", text: "#854d0e" };
}

const ARC_RADIUS = 28;
const ARC_CIRCUMFERENCE = 2 * Math.PI * ARC_RADIUS;

export const FloorplanCanvas: React.FC<FloorplanCanvasProps> = ({
  session,
  job,
  activeLens,
  onLensChange,
  byTable,
  tableMap,
  selectedTableId,
  onSelectTable,
  movedDetails,
  movedTables,
  recentTables,
  matchedTables,
  focusedDiffGroupId,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [smoothTransform, setSmoothTransform] = useState(true);
  const [replayKey, setReplayKey] = useState(0);
  const dragOrigin = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const [hoverInfo, setHoverInfo] = useState<{
    table: TableInfo;
    x: number;
    y: number;
  } | null>(null);

  const tables = session?.wedding.tables ?? [];
  const layout = useMemo(() => computeHallLayout(tables), [tables]);

  const hasDiff = movedDetails.length > 0;
  const hasSearch = matchedTables.size > 0;
  const isSolving = Boolean(
    job && (job.status === "QUEUED" || job.status === "RUNNING")
  );
  const planVersionKey = session?.plan
    ? `${session.wedding_id}-${session.plan.version}-${session.plan.committed_profile}-${replayKey}`
    : `${session?.wedding_id || "draft"}`;

  const lensItems = useMemo(() => {
    const items: { id: CanvasLens; label: string; icon: React.ReactNode }[] = [
      { id: "seating", label: "Seating", icon: <LayoutGrid size={13} /> },
      { id: "thermal", label: "Thermal", icon: <Flame size={13} /> },
      { id: "rivals", label: "Rivals", icon: <ShieldAlert size={13} /> },
      {
        id: "wheelchair",
        label: "Wheelchair",
        icon: <Accessibility size={13} />,
      },
    ];
    if (hasDiff) {
      items.push({
        id: "diff",
        label: `Diff (${movedDetails.length})`,
        icon: <GitCompareArrows size={13} />,
      });
    }
    return items;
  }, [hasDiff, movedDetails.length]);

  const rivalTableIds = useMemo(() => {
    const set = new Set<string>();
    const assignment = session?.plan?.assignment;
    if (!session || !assignment) return set;
    for (const edge of session.wedding.rivals) {
      const t1 = assignment[edge.g1];
      const t2 = assignment[edge.g2];
      if (t1) set.add(t1);
      if (t2) set.add(t2);
    }
    return set;
  }, [session]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const handleNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      setSmoothTransform(false);
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom((z) =>
        Math.min(2.0, Math.max(0.75, Number((z + delta).toFixed(2))))
      );
    };

    el.addEventListener("wheel", handleNativeWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleNativeWheel);
  }, []);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest("g[data-table-id]")) return;
      setSmoothTransform(false);
      setDragging(true);
      dragOrigin.current = {
        x: e.clientX,
        y: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
    },
    [pan.x, pan.y]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (dragging && dragOrigin.current) {
        setPan({
          x: dragOrigin.current.panX + (e.clientX - dragOrigin.current.x),
          y: dragOrigin.current.panY + (e.clientY - dragOrigin.current.y),
        });
      }
    },
    [dragging]
  );

  const stopDragging = useCallback(() => {
    setDragging(false);
    dragOrigin.current = null;
  }, []);

  const resetCamera = useCallback(() => {
    setSmoothTransform(true);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const stepZoom = useCallback((delta: number) => {
    setSmoothTransform(true);
    setZoom((z) =>
      Math.min(2.0, Math.max(0.75, Number((z + delta).toFixed(2))))
    );
  }, []);

  const handleTableHover = useCallback(
    (e: React.MouseEvent, table: TableInfo) => {
      if (!paneRef.current || dragging) return;
      const rect = paneRef.current.getBoundingClientRect();
      const rawX = e.clientX - rect.left + 16;
      const rawY = e.clientY - rect.top - 14;
      setHoverInfo({
        table,
        x: Math.min(Math.max(14, rawX), Math.max(14, rect.width - 240)),
        y: Math.min(Math.max(66, rawY), Math.max(66, rect.height - 165)),
      });
    },
    [dragging]
  );

  const hoverGroups = hoverInfo ? byTable[hoverInfo.table.table_id] || [] : [];
  const hoverSeats = hoverGroups.reduce((s, g) => s + g.size, 0);
  const assignment = session?.plan?.assignment;

  return (
    <section className="canvas-pane" ref={paneRef}>
      {/* Floating Segmented Focus-Lens Switcher */}
      <motion.div
        className="lens-dock"
        role="tablist"
        aria-label="Floorplan focus lens"
        initial={{ opacity: 0, y: -12, x: "-50%" }}
        animate={{ opacity: 1, y: 0, x: "-50%" }}
        transition={SPRING_SNAPPY}
        style={{ left: "50%" }}
      >
        {lensItems.map((item) => {
          const isActive = activeLens === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className="lens-btn"
              style={{
                position: "relative",
                background: "transparent",
                color: isActive ? "#ffffff" : "var(--ink-secondary)",
              }}
              onClick={() => onLensChange(item.id)}
            >
              {isActive && (
                <motion.span
                  layoutId="active-lens-pill"
                  transition={SPRING_SNAPPY}
                  style={{
                    position: "absolute",
                    inset: 0,
                    borderRadius: 7,
                    background: "var(--ink)",
                    zIndex: 0,
                  }}
                />
              )}
              <span
                style={{
                  position: "relative",
                  zIndex: 1,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {item.icon}
                {item.label}
              </span>
            </button>
          );
        })}

        {hasDiff && (
          <>
            <span
              style={{
                width: 1,
                height: 18,
                background: "var(--border)",
                margin: "0 3px",
              }}
            />
            <button
              type="button"
              className="lens-btn"
              title="Replay relocation animation"
              onClick={() => {
                onLensChange("diff");
                setReplayKey((k) => k + 1);
              }}
              style={{ color: "var(--amber)" }}
            >
              <RotateCcw size={12} />
              Replay
            </button>
          </>
        )}
      </motion.div>

      {/* Pannable & Zoomable Auto-Scaling Blueprint Viewport */}
      <div
        ref={viewportRef}
        className={`canvas-viewport ${dragging ? "dragging" : ""}`}
        style={{ touchAction: "none" }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={stopDragging}
        onMouseLeave={() => {
          stopDragging();
          setHoverInfo(null);
        }}
      >
        <div
          className={`canvas-stage ${smoothTransform ? "smooth" : ""}`}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            height: "calc(100% - 118px)",
            aspectRatio: `${layout.width} / ${layout.height}`,
            maxWidth: "94%",
          }}
        >
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={`${tables.length}-table winter banquet hall floorplan`}
            style={{ width: "100%", height: "100%", display: "block" }}
          >
            <defs>
              <radialGradient id="thermal-heater" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fb923c" stopOpacity="0.34" />
                <stop offset="55%" stopColor="#fdba74" stopOpacity="0.1" />
                <stop offset="100%" stopColor="#fed7aa" stopOpacity="0" />
              </radialGradient>

              <linearGradient id="solver-scan-beam" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#9f1239" stopOpacity="0" />
                <stop offset="82%" stopColor="#9f1239" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#9f1239" stopOpacity="0.28" />
              </linearGradient>

              <filter id="soft-lift" x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow
                  dx="0"
                  dy="1.5"
                  stdDeviation="2"
                  floodColor="#141413"
                  floodOpacity="0.06"
                />
              </filter>

              <filter id="particle-glow" x="-80%" y="-80%" width="260%" height="260%">
                <feGaussianBlur stdDeviation="2.4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

              <clipPath id="hall-interior-clip">
                <rect
                  x="26"
                  y="70"
                  width={layout.width - 52}
                  height={layout.doorY - 78}
                  rx="10"
                />
              </clipPath>

              <marker
                id="diff-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
              </marker>
            </defs>

            {/* Architectural Floorplan Sheet */}
            <rect
              x="12"
              y="10"
              width={layout.width - 24}
              height={layout.height - 20}
              rx="14"
              fill="#ffffff"
              stroke="#e5e1d8"
              strokeWidth="1.5"
              filter="url(#soft-lift)"
            />

            {/* Zone A: Heated Hall */}
            {layout.warmRows > 0 && (
              <motion.rect
                x="34"
                y={layout.zoneAY}
                width={layout.width - 68}
                height={layout.zoneAHeight}
                rx="10"
                animate={{
                  fill: activeLens === "thermal" ? "#fffaf5" : "#faf9f6",
                  stroke: activeLens === "thermal" ? "#fed7aa" : "#ece9e2",
                }}
                transition={{ duration: 0.35 }}
                strokeWidth="1"
              />
            )}

            {/* Zone B: Draught Corridor */}
            {layout.draughtRows > 0 && (
              <motion.rect
                x="34"
                y={layout.zoneBY}
                width={layout.width - 68}
                height={layout.zoneBHeight}
                rx="10"
                animate={{
                  fill: activeLens === "thermal" ? "#f0f7ff" : "#f7f8fa",
                  stroke: activeLens === "thermal" ? "#bfdbfe" : "#e5e8ef",
                }}
                transition={{ duration: 0.35 }}
                strokeWidth="1"
                strokeDasharray="5 4"
              />
            )}

            {/* Ambient Winter Airflow Streamlines (Thermal Lens) */}
            <AnimatePresence>
              {activeLens === "thermal" && layout.draughtRows > 0 && (
                <motion.g
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35 }}
                >
                  {layout.airflowXs.map((ax, i) => {
                    const curveX =
                      ax + (ax < layout.centerX ? -42 : ax > layout.centerX ? 42 : 0);
                    const startY = layout.doorY - 2;
                    const endY = layout.zoneBY + 18;
                    const midY = (startY + endY) / 2;
                    return (
                      <motion.path
                        key={ax}
                        d={`M ${ax} ${startY} Q ${ax} ${midY} ${curveX} ${endY}`}
                        fill="none"
                        stroke="#3b82f6"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeDasharray="7 11"
                        opacity="0.45"
                        initial={{ strokeDashoffset: 0 }}
                        animate={{ strokeDashoffset: 36 }}
                        transition={{
                          duration: 2.1 + i * 0.12,
                          repeat: Infinity,
                          ease: "linear",
                        }}
                      />
                    );
                  })}
                </motion.g>
              )}
            </AnimatePresence>

            {/* Wheelchair Aisle Lanes (Wheelchair Lens) */}
            <AnimatePresence>
              {activeLens === "wheelchair" && layout.warmRows > 0 && (
                <motion.g
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.3 }}
                >
                  {layout.wcCols.map((col, idx) => {
                    const cx =
                      layout.leftStart +
                      col * layout.colSpacing +
                      (col >= layout.halfCol ? layout.aisleGap : 0);
                    return (
                      <motion.rect
                        key={col}
                        x={cx - 42}
                        y={layout.zoneAY + 24}
                        width="84"
                        height={Math.max(60, layout.zoneAHeight - 36)}
                        rx="8"
                        fill="#059669"
                        initial={{ opacity: 0, scaleY: 0.92 }}
                        animate={{ opacity: 0.08, scaleY: 1 }}
                        transition={{ duration: 0.4, delay: idx * 0.05 }}
                      />
                    );
                  })}
                </motion.g>
              )}
            </AnimatePresence>

            {/* Subtle Central Aisle Line */}
            <line
              x1={layout.centerX}
              y1="66"
              x2={layout.centerX}
              y2={layout.doorY - 6}
              stroke="#e8e5de"
              strokeWidth="1"
              strokeDasharray="4 5"
            />

            {/* Dynamic Zone Headers */}
            {layout.warmRows > 0 && (
              <text
                x="48"
                y={layout.zoneAY + 16}
                fill={activeLens === "thermal" ? "#9a3412" : "#85827a"}
                fontSize="9"
                fontWeight="700"
                letterSpacing="0.1em"
                fontFamily="JetBrains Mono, monospace"
              >
                HEATED HALL · ELDER-SAFE ({layout.warmSeats} SEATS)
              </text>
            )}

            {layout.draughtRows > 0 && (
              <text
                x="48"
                y={layout.zoneBY + 16}
                fill={activeLens === "thermal" ? "#1e40af" : "#85827a"}
                fontSize="9"
                fontWeight="700"
                letterSpacing="0.1em"
                fontFamily="JetBrains Mono, monospace"
              >
                ENTRANCE DRAUGHT ZONE · NO ELDERS ({layout.draughtSeats} SEATS)
              </text>
            )}

            {/* Radiant Space Heaters */}
            {layout.heaterXs.map((hx, i) => (
              <g key={hx} opacity={activeLens === "thermal" ? 1 : 0.4}>
                {activeLens === "thermal" && (
                  <>
                    <motion.circle
                      cx={hx}
                      cy={44}
                      r="86"
                      fill="url(#thermal-heater)"
                      animate={{ r: [72, 98, 72], opacity: [0.65, 1, 0.65] }}
                      transition={{
                        duration: 3.2,
                        repeat: Infinity,
                        delay: i * 0.4,
                        ease: "easeInOut",
                      }}
                    />
                    <motion.circle
                      cx={hx}
                      cy={42}
                      r="10"
                      fill="none"
                      stroke="#fb923c"
                      strokeWidth="1.2"
                      animate={{ r: [9, 26], opacity: [0.7, 0] }}
                      transition={{
                        duration: 2.6,
                        repeat: Infinity,
                        delay: i * 0.35,
                        ease: "easeOut",
                      }}
                    />
                  </>
                )}
                <circle
                  cx={hx}
                  cy={42}
                  r="8"
                  fill="#fff7ed"
                  stroke="#ea580c"
                  strokeWidth="1.3"
                />
                <circle cx={hx} cy={42} r="2.6" fill="#ea580c" />
              </g>
            ))}

            {/* Stage / Mandap */}
            <rect
              x={layout.centerX - layout.stageW / 2}
              y="26"
              width={layout.stageW}
              height="32"
              rx="8"
              fill="#141413"
            />
            <text
              x={layout.centerX}
              y="46"
              textAnchor="middle"
              fill="#ffffff"
              fontSize="10.5"
              fontWeight="700"
              letterSpacing="0.16em"
            >
              STAGE · MANDAP
            </text>

            {/* Main Entrance Doors */}
            <rect
              x={layout.centerX - layout.doorW / 2}
              y={layout.doorY}
              width={layout.doorW}
              height="24"
              rx="6"
              fill={activeLens === "thermal" ? "#dbeafe" : "#f1efe9"}
              stroke={activeLens === "thermal" ? "#3b82f6" : "#d6d2c8"}
              strokeWidth="1"
            />
            <text
              x={layout.centerX}
              y={layout.doorY + 16}
              textAnchor="middle"
              fill={activeLens === "thermal" ? "#1e3a8a" : "#52504c"}
              fontSize="9.5"
              fontWeight="700"
              letterSpacing="0.12em"
              fontFamily="JetBrains Mono, monospace"
            >
              MAIN ENTRANCE DOORS
            </text>

            {/* Rival Separation Arcs (Rivals Lens) */}
            <AnimatePresence>
              {activeLens === "rivals" && assignment && session && (
                <motion.g
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  {session.wedding.rivals.map((edge, idx) => {
                    const t1 = tableMap.get(assignment[edge.g1]);
                    const t2 = tableMap.get(assignment[edge.g2]);
                    if (!t1 || !t2) return null;
                    const p1 = getTableCoords(t1, layout);
                    const p2 = getTableCoords(t2, layout);
                    const lift = 22 + (idx % 3) * 12;
                    const mx = (p1.cx + p2.cx) / 2;
                    const my = (p1.cy + p2.cy) / 2 - lift;
                    return (
                      <g key={`rival-${edge.g1}-${edge.g2}-${idx}`}>
                        <motion.path
                          d={`M ${p1.cx} ${p1.cy} Q ${mx} ${my} ${p2.cx} ${p2.cy}`}
                          fill="none"
                          stroke="#9f1239"
                          strokeWidth="1.9"
                          strokeDasharray="5 4"
                          initial={{ pathLength: 0, opacity: 0 }}
                          animate={{ pathLength: 1, opacity: 0.78 }}
                          transition={{
                            duration: 0.65,
                            delay: idx * 0.08,
                            ease: "easeOut",
                          }}
                        />
                        <motion.g
                          transform={`translate(${mx}, ${my + lift * 0.48})`}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ delay: 0.35 + idx * 0.08 }}
                        >
                          <circle
                            r="7.5"
                            fill="#fff1f2"
                            stroke="#9f1239"
                            strokeWidth="1.2"
                          />
                          <text
                            y="3"
                            textAnchor="middle"
                            fill="#9f1239"
                            fontSize="8.5"
                            fontWeight="700"
                          >
                            ×
                          </text>
                        </motion.g>
                      </g>
                    );
                  })}
                </motion.g>
              )}
            </AnimatePresence>

            {/* Dynamic Banquet Tables */}
            {tables.map((t) => {
              const { cx, cy } = getTableCoords(t, layout);
              const groupsHere = byTable[t.table_id] || [];
              const seatedPeople = groupsHere.reduce((s, g) => s + g.size, 0);
              const occupancyRatio = session?.plan
                ? Math.min(1, seatedPeople / t.capacity_seats)
                : 0;
              const targetOffset = ARC_CIRCUMFERENCE * (1 - occupancyRatio);
              const hasElder = groupsHere.some((g) => g.has_elder);
              const hasWc = groupsHere.some((g) => g.wheelchair_count > 0);
              const isLocked = Boolean(session?.locked_tables.includes(t.table_id));
              const isSelected = selectedTableId === t.table_id;
              const isNew = recentTables.has(t.table_id);
              const isMoved = movedTables.has(t.table_id);
              const isHit = matchedTables.has(t.table_id);
              const isRivalTable = rivalTableIds.has(t.table_id);

              let dimmed = false;
              if (hasSearch) {
                dimmed = !isHit;
              } else if (activeLens === "rivals") {
                dimmed = !isRivalTable;
              } else if (activeLens === "wheelchair") {
                dimmed = t.wheelchair_slots === 0;
              } else if (activeLens === "diff") {
                dimmed = !isNew && !isMoved;
              }

              let fill = "#ffffff";
              let stroke = "#d6d2c8";
              let arcColor = "#141413";
              let labelColor = "#141413";
              let subColor = "#85827a";

              if (activeLens === "thermal") {
                const th = getThermalColors(t);
                fill = th.fill;
                stroke = th.stroke;
                arcColor = th.stroke;
                labelColor = th.text;
                subColor = th.text;
              } else if (
                activeLens === "wheelchair" &&
                t.wheelchair_slots > 0
              ) {
                fill = hasWc ? "#ecfdf5" : "#ffffff";
                stroke = hasWc ? "#059669" : "#6ee7b7";
                arcColor = "#059669";
              } else if (activeLens === "rivals" && isRivalTable) {
                fill = "#fff1f2";
                stroke = "#9f1239";
                arcColor = "#9f1239";
              } else if (isNew) {
                fill = "#ecfdf5";
                stroke = "#059669";
                arcColor = "#059669";
              } else if (isMoved) {
                fill = "#fffbeb";
                stroke = "#d97706";
                arcColor = "#d97706";
              } else if (t.draught_risk) {
                fill = "#f8fafc";
                stroke = "#cbd5e1";
                arcColor = "#475569";
              }

              if (isHit) {
                stroke = "#2563eb";
                arcColor = "#2563eb";
              }

              const subText =
                activeLens === "thermal"
                  ? `W${t.warmth_score}`
                  : activeLens === "wheelchair"
                  ? t.wheelchair_slots > 0
                    ? hasWc
                      ? "WC IN USE"
                      : "WC OPEN"
                    : "—"
                  : session?.plan
                  ? `${seatedPeople}/${t.capacity_seats}`
                  : `W${t.warmth_score}`;

              const waveDelay = (t.row * 0.045 + t.col * 0.025) * 0.6;

              return (
                <g
                  key={`${session?.wedding_id || "w"}-${t.table_id}`}
                  data-table-id={t.table_id}
                  transform={`translate(${cx}, ${cy})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTable(t.table_id);
                  }}
                  onMouseMove={(e) => handleTableHover(e, t)}
                  onMouseLeave={() => setHoverInfo(null)}
                  style={{ cursor: "pointer" }}
                >
                  <motion.g
                    initial={{ opacity: 0, scale: 0.85 }}
                    animate={{
                      opacity: dimmed && !isSelected ? 0.18 : 1,
                      scale: isSolving ? [1, 0.97, 1] : 1,
                    }}
                    whileHover={{ scale: 1.09 }}
                    whileTap={{ scale: 0.95 }}
                    transition={
                      isSolving
                        ? {
                            scale: {
                              duration: 1.5,
                              repeat: Infinity,
                              delay: waveDelay,
                              ease: "easeInOut",
                            },
                            opacity: { duration: 0.25 },
                          }
                        : {
                            scale: SPRING_SNAPPY,
                            opacity: { duration: 0.24 },
                          }
                    }
                  >
                    {/* Emerald Sonar Ripple on Newly Seated Late-RSVP Table */}
                    {isNew && (
                      <>
                        <motion.circle
                          r="24"
                          fill="none"
                          stroke="#059669"
                          strokeWidth="2.2"
                          animate={{ r: [24, 44], opacity: [0.85, 0] }}
                          transition={{
                            duration: 2.0,
                            repeat: Infinity,
                            ease: "easeOut",
                          }}
                        />
                        <motion.circle
                          r="24"
                          fill="none"
                          stroke="#059669"
                          strokeWidth="1.4"
                          animate={{ r: [24, 44], opacity: [0.6, 0] }}
                          transition={{
                            duration: 2.0,
                            repeat: Infinity,
                            delay: 0.9,
                            ease: "easeOut",
                          }}
                        />
                      </>
                    )}

                    {/* Occupied WC Ripple in Wheelchair Lens */}
                    {activeLens === "wheelchair" && hasWc && (
                      <motion.circle
                        r="26"
                        fill="none"
                        stroke="#059669"
                        strokeWidth="1.5"
                        animate={{ r: [25, 36], opacity: [0.65, 0] }}
                        transition={{
                          duration: 1.9,
                          repeat: Infinity,
                          ease: "easeOut",
                        }}
                      />
                    )}

                    {/* Selection Reticle */}
                    {isSelected && (
                      <motion.circle
                        r="33"
                        fill="none"
                        stroke="#141413"
                        strokeWidth="2"
                        initial={{ scale: 0.85, opacity: 0 }}
                        animate={{ scale: 1, opacity: 0.92 }}
                        transition={SPRING_SNAPPY}
                      />
                    )}

                    {/* Spring-Drawn Occupancy Progress Arc */}
                    {session?.plan &&
                      (activeLens === "seating" || activeLens === "diff") && (
                        <g transform="rotate(-90)">
                          <circle
                            r={ARC_RADIUS}
                            fill="none"
                            stroke="#ece9e2"
                            strokeWidth="2.5"
                          />
                          <motion.circle
                            key={`arc-${t.table_id}-${planVersionKey}`}
                            r={ARC_RADIUS}
                            fill="none"
                            stroke={arcColor}
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeDasharray={ARC_CIRCUMFERENCE}
                            initial={{ strokeDashoffset: ARC_CIRCUMFERENCE }}
                            animate={{ strokeDashoffset: targetOffset }}
                            transition={{
                              duration: 0.72,
                              delay: waveDelay,
                              ease: [0.22, 1, 0.36, 1],
                            }}
                          />
                        </g>
                      )}

                    {/* Tabletop Circle */}
                    <circle
                      r="23.5"
                      fill={fill}
                      stroke={isSelected ? "#141413" : stroke}
                      strokeWidth={isSelected || isNew || isHit ? 2.2 : 1.3}
                      style={{ transition: "fill 0.25s ease, stroke 0.25s ease" }}
                    />

                    {/* Table ID */}
                    <text
                      y="-2"
                      textAnchor="middle"
                      fill={labelColor}
                      fontSize="10.5"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {t.table_id}
                    </text>

                    {/* Context Sublabel */}
                    <text
                      y="10.5"
                      textAnchor="middle"
                      fill={subColor}
                      fontSize={
                        activeLens === "wheelchair" && t.wheelchair_slots > 0
                          ? "6.6"
                          : "8.6"
                      }
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {subText}
                    </text>

                    {/* Lock Badge */}
                    {isLocked && (
                      <motion.g
                        transform="translate(-20, -20)"
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={SPRING_SNAPPY}
                      >
                        <circle r="7.5" fill="#141413" />
                        <rect
                          x="-3"
                          y="-0.5"
                          width="6"
                          height="4.5"
                          rx="1"
                          fill="#ffffff"
                        />
                        <path
                          d="M -2 -0.5 V -2.3 A 2 2 0 0 1 2 -2.3 V -0.5"
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth="1.2"
                        />
                      </motion.g>
                    )}

                    {/* Elder Marker in Thermal Lens */}
                    {activeLens === "thermal" && hasElder && (
                      <circle
                        cx="19"
                        cy="-18"
                        r="4.5"
                        fill="#9f1239"
                        stroke="#ffffff"
                        strokeWidth="1.3"
                      />
                    )}

                    {/* Occupied WC Marker in Seating Lens */}
                    {activeLens === "seating" && hasWc && (
                      <circle
                        cx="19"
                        cy="-18"
                        r="4.5"
                        fill="#059669"
                        stroke="#ffffff"
                        strokeWidth="1.3"
                      />
                    )}
                  </motion.g>
                </g>
              );
            })}

            {/* Live Compute Scanner Beam */}
            <AnimatePresence>
              {isSolving && (
                <g clipPath="url(#hall-interior-clip)">
                  <motion.g
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
                    <motion.rect
                      x="26"
                      width={layout.width - 52}
                      height="92"
                      fill="url(#solver-scan-beam)"
                      animate={{ y: [0, layout.doorY - 96, 0] }}
                      transition={{
                        duration: 2.6,
                        repeat: Infinity,
                        ease: "easeInOut",
                      }}
                    />
                    <motion.line
                      x1="26"
                      x2={layout.width - 26}
                      stroke="#9f1239"
                      strokeWidth="1.8"
                      opacity="0.55"
                      animate={{
                        y1: [92, layout.doorY - 4, 92],
                        y2: [92, layout.doorY - 4, 92],
                      }}
                      transition={{
                        duration: 2.6,
                        repeat: Infinity,
                        ease: "easeInOut",
                      }}
                    />
                  </motion.g>
                </g>
              )}
            </AnimatePresence>

            {/* Animated Relocation Arcs + Traveling Guest Particles */}
            {(activeLens === "diff" || activeLens === "seating") &&
              movedDetails.map((m, idx) => {
                const fromT = tableMap.get(m.from_table);
                const toT = tableMap.get(m.to_table);
                if (!fromT || !toT) return null;
                const p1 = getTableCoords(fromT, layout);
                const p2 = getTableCoords(toT, layout);
                const lift = Math.min(
                  56,
                  Math.max(26, Math.hypot(p2.cx - p1.cx, p2.cy - p1.cy) * 0.22)
                );
                const mx = (p1.cx + p2.cx) / 2;
                const my = (p1.cy + p2.cy) / 2 - lift;
                const d = `M ${p1.cx} ${p1.cy} Q ${mx} ${my} ${p2.cx} ${p2.cy}`;
                const pathId = `reloc-path-${m.group_id}-${replayKey}`;
                const isFocused = focusedDiffGroupId === m.group_id;

                return (
                  <g
                    key={`diff-${m.group_id}-${idx}-${replayKey}`}
                    opacity={focusedDiffGroupId && !isFocused ? 0.22 : 1}
                    style={{ transition: "opacity 0.2s ease" }}
                  >
                    <path
                      d={d}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="5.5"
                      opacity="0.92"
                    />
                    <motion.path
                      id={pathId}
                      d={d}
                      fill="none"
                      stroke={isFocused ? "#b45309" : "#d97706"}
                      strokeWidth={isFocused ? "3.2" : "2.3"}
                      strokeLinecap="round"
                      markerEnd="url(#diff-arrow)"
                      initial={{ pathLength: 0, opacity: 0.2 }}
                      animate={{ pathLength: 1, opacity: 1 }}
                      transition={{
                        duration: 0.85,
                        delay: idx * 0.16,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                    />

                    <circle
                      r={isFocused ? 5.2 : 4.2}
                      fill="#f59e0b"
                      stroke="#ffffff"
                      strokeWidth="1.2"
                      filter="url(#particle-glow)"
                    >
                      <animateMotion
                        dur={`${1.85 + (idx % 3) * 0.25}s`}
                        begin={`${idx * 0.28}s`}
                        repeatCount="indefinite"
                        calcMode="spline"
                        keyTimes="0;1"
                        keySplines="0.4 0 0.2 1"
                      >
                        <mpath href={`#${pathId}`} />
                      </animateMotion>
                    </circle>

                    <motion.g
                      transform={`translate(${mx}, ${my + lift * 0.45})`}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: 0.42 + idx * 0.16, ...SPRING_GENTLE }}
                    >
                      <rect
                        x="-14"
                        y="-8.5"
                        width="28"
                        height="17"
                        rx="8.5"
                        fill="#141413"
                      />
                      <text
                        y="3"
                        textAnchor="middle"
                        fill="#fcd34d"
                        fontSize="8.5"
                        fontWeight="700"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {m.size}p
                      </text>
                    </motion.g>
                  </g>
                );
              })}
          </svg>
        </div>
      </div>

      {/* Live Step Functions Capsule */}
      <LiveSolveCapsule job={job} />

      {/* Context-Aware Bottom-Left Legend */}
      <div className="canvas-bottom-left">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeLens}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            style={{ display: "inline-flex", alignItems: "center", gap: 12 }}
          >
            {activeLens === "thermal" && (
              <>
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#ea580c" }} />
                  Heated (W7–10)
                </span>
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#2563eb" }} />
                  Draught Airflow
                </span>
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#9f1239" }} />
                  Elder Seated
                </span>
              </>
            )}

            {activeLens === "rivals" && (
              <span className="legend-item">
                <span className="legend-dot" style={{ background: "#9f1239" }} />
                Rival Pair Isolated (Zero Adjacency)
              </span>
            )}

            {activeLens === "wheelchair" && (
              <>
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#059669" }} />
                  Wheelchair Occupied
                </span>
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#6ee7b7" }} />
                  Accessible Aisle Open
                </span>
              </>
            )}

            {(activeLens === "seating" || activeLens === "diff") && (
              <>
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#141413" }} />
                  Occupancy Ring
                </span>
                <span className="legend-item">
                  <span className="legend-dot" style={{ background: "#059669" }} />
                  {hasDiff ? "New Late RSVP" : "Wheelchair Seated"}
                </span>
                {hasDiff && (
                  <span className="legend-item">
                    <span className="legend-dot" style={{ background: "#d97706" }} />
                    Animated Move Route
                  </span>
                )}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Minimal Zoom Controls */}
      <div className="zoom-dock">
        <button
          type="button"
          className="zoom-btn"
          onClick={() => stepZoom(-0.15)}
          aria-label="Zoom out"
        >
          <ZoomOut size={14} />
        </button>
        <span className="zoom-pct">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          className="zoom-btn"
          onClick={() => stepZoom(0.15)}
          aria-label="Zoom in"
        >
          <ZoomIn size={14} />
        </button>
        <button
          type="button"
          className="zoom-btn"
          onClick={resetCamera}
          aria-label="Fit floorplan"
          title="Fit to screen"
        >
          <Maximize2 size={13} />
        </button>
      </div>

      {/* Spring Hover Tooltip */}
      <AnimatePresence>
        {hoverInfo && (
          <motion.div
            key="table-hover-tip"
            className="hover-tip"
            style={{
              left: `${hoverInfo.x}px`,
              top: `${hoverInfo.y}px`,
              zIndex: 60,
              pointerEvents: "none",
              backgroundColor: "#141413",
              color: "#ffffff",
              boxShadow: "0 10px 28px rgba(20, 20, 19, 0.24)",
              border: "1px solid rgba(255, 255, 255, 0.12)",
            }}
            initial={{ opacity: 0, scale: 0.94, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.14 }}
          >
            <div className="hover-tip-head">
              <span>Table {hoverInfo.table.table_id}</span>
              <span style={{ color: "#a8a29e" }}>
                {hoverSeats}/{hoverInfo.table.capacity_seats} · W{hoverInfo.table.warmth_score}
              </span>
            </div>
            {hoverGroups.length === 0 ? (
              <div style={{ color: "#a8a29e" }}>
                {session?.plan ? "Open buffer table" : "Unassigned"}
              </div>
            ) : (
              hoverGroups.map((g) => (
                <div key={g.group_id} className="hover-tip-row">
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {g.label}
                  </span>
                  <span
                    style={{
                      fontFamily: "var(--font-mono)",
                      color: "#fcd34d",
                    }}
                  >
                    {g.size}p
                  </span>
                </div>
              ))
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};