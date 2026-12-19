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

  // Tighter margins so tables fill the viewport larger & crisper
  const colSpacing = 98;
  const aisleGap = cols >= 2 ? 40 : 0;
  const baseMarginX = 66;
  const rawWidth = baseMarginX * 2 + Math.max(0, cols - 1) * colSpacing + aisleGap;
  const width = Math.max(640, rawWidth);
  const leftStart = baseMarginX + (width - rawWidth) / 2;
  const centerX = width / 2;

  const rowSpacing = 70;
  const zoneAY = 66;
  const row0Y = 122;
  const zoneAHeight =
    warmRows > 0 ? row0Y - zoneAY + (warmRows - 1) * rowSpacing + 46 : 0;

  const zoneBY = zoneAY + zoneAHeight + 10;
  const draughtRow0Y = zoneBY + 54;
  const zoneBHeight =
    draughtRows > 0 ? 54 + (draughtRows - 1) * rowSpacing + 46 : 0;

  const lastZoneBottom =
    draughtRows > 0 ? zoneBY + zoneBHeight : zoneAY + zoneAHeight;
  const doorY = lastZoneBottom + 10;
  const height = doorY + 40;

  const stageW = Math.min(310, Math.max(210, width * 0.36));
  const doorW = Math.min(240, Math.max(195, width * 0.28));

  const stageLeft = centerX - stageW / 2;
  const stageRight = centerX + stageW / 2;
  const heaterXs =
    width >= 780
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

/**
 * Compute a curved quadratic Bezier arc that starts & ends strictly outside
 * both tables' occupancy rings so arrowheads and lines never cover table labels.
 */
function buildTrimmedArc(
  p1: { cx: number; cy: number },
  p2: { cx: number; cy: number },
  idx: number,
  startTrim: number,
  endTrim: number,
  minY = 72
): { d: string; labelX: number; labelY: number } | null {
  const dx = p2.cx - p1.cx;
  const dy = p2.cy - p1.cy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return null;

  const ux = dx / dist;
  const uy = dy / dist;

  // Perpendicular normal — bias upward so horizontal arcs rise over the gap
  let nx = -uy;
  let ny = ux;
  if (ny > 0.15) {
    nx = -nx;
    ny = -ny;
  }

  const arch = Math.min(76, Math.max(40, dist * 0.28)) + (idx % 3) * 10;
  const midX = (p1.cx + p2.cx) / 2;
  const midY = (p1.cy + p2.cy) / 2;

  let ctrlX = midX + nx * arch;
  let ctrlY = midY + ny * arch;

  // Keep control point below the Stage/Mandap bar
  if (ctrlY < minY) {
    ctrlX = midX - nx * arch;
    ctrlY = midY - ny * arch;
  }

  // Trim start point along tangent p1 -> ctrl
  const sdx = ctrlX - p1.cx;
  const sdy = ctrlY - p1.cy;
  const sLen = Math.hypot(sdx, sdy) || 1;
  const sx = p1.cx + (sdx / sLen) * startTrim;
  const sy = p1.cy + (sdy / sLen) * startTrim;

  // Trim end point along tangent p2 -> ctrl
  const edx = ctrlX - p2.cx;
  const edy = ctrlY - p2.cy;
  const eLen = Math.hypot(edx, edy) || 1;
  const ex = p2.cx + (edx / eLen) * endTrim;
  const ey = p2.cy + (edy / eLen) * endTrim;

  // Exact Bezier midpoint at t = 0.5
  const labelX = 0.25 * sx + 0.5 * ctrlX + 0.25 * ex;
  const labelY = 0.25 * sy + 0.5 * ctrlY + 0.25 * ey;

  return {
    d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    labelX,
    labelY,
  };
}

function getThermalColors(t: TableInfo): {
  fill: string;
  stroke: string;
  text: string;
} {
  if (t.draught_risk) {
    return t.warmth_score <= 2
      ? { fill: "#dbeafe", stroke: "#1d4ed8", text: "#1e3a8a" }
      : { fill: "#e0f2fe", stroke: "#2563eb", text: "#1e40af" };
  }
  if (t.warmth_score >= 10)
    return { fill: "#ffe4d6", stroke: "#c2410c", text: "#7c2d12" };
  if (t.warmth_score >= 9)
    return { fill: "#ffedd5", stroke: "#ea580c", text: "#9a3412" };
  if (t.warmth_score >= 8)
    return { fill: "#fef3c7", stroke: "#d97706", text: "#78350f" };
  return { fill: "#fef9e7", stroke: "#b45309", text: "#713f12" };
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
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });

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

  // Measure viewport dynamically so the floorplan auto-fits to fill all available space
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      setViewportSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset camera automatically when switching events or hall dimensions
  useEffect(() => {
    setSmoothTransform(true);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [session?.wedding_id, tables.length]);

  const fittedStageStyle = useMemo<React.CSSProperties>(() => {
    if (viewportSize.width === 0 || viewportSize.height === 0) {
      return {
        width: "100%",
        height: "100%",
      };
    }
    // Subtract viewport padding (58px top + 50px bottom = 108px, 14px*2 = 28px sides)
    const availW = Math.max(240, viewportSize.width - 28);
    const availH = Math.max(200, viewportSize.height - 108);
    const scale = Math.min(availW / layout.width, availH / layout.height);
    return {
      width: `${Math.floor(layout.width * scale)}px`,
      height: `${Math.floor(layout.height * scale)}px`,
    };
  }, [viewportSize.width, viewportSize.height, layout.width, layout.height]);

  const hasDiff = movedDetails.length > 0;
  const hasSearch = matchedTables.size > 0;
  const isSolving = Boolean(
    job && (job.status === "QUEUED" || job.status === "RUNNING")
  );
  const planVersionKey = session?.plan
    ? `${session.wedding_id}-${session.plan.version}-${session.plan.committed_profile}-${replayKey}`
    : `${session?.wedding_id || "draft"}`;

  const wcStats = useMemo(() => {
    let seatedUsers = 0;
    let occupiedTables = 0;
    let openTables = 0;
    for (const t of tables) {
      if (t.wheelchair_slots <= 0) continue;
      const count = (byTable[t.table_id] || []).reduce(
        (s, g) => s + g.wheelchair_count,
        0
      );
      if (count > 0) {
        occupiedTables += 1;
        seatedUsers += count;
      } else {
        openTables += 1;
      }
    }
    return { seatedUsers, occupiedTables, openTables };
  }, [tables, byTable]);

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
        Math.min(2.2, Math.max(0.65, Number((z + delta).toFixed(2))))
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
      Math.min(2.2, Math.max(0.65, Number((z + delta).toFixed(2))))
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
        x: Math.min(Math.max(14, rawX), Math.max(14, rect.width - 260)),
        y: Math.min(Math.max(66, rawY), Math.max(66, rect.height - 175)),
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

      {/* Pannable & Zoomable Auto-Fitted Blueprint Viewport */}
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
            ...fittedStageStyle,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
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
                  x="22"
                  y="64"
                  width={layout.width - 44}
                  height={layout.doorY - 72}
                  rx="10"
                />
              </clipPath>

              <marker
                id="diff-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6.2"
                markerHeight="6.2"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#b45309" />
              </marker>
            </defs>

            {/* Architectural Floorplan Sheet */}
            <rect
              x="8"
              y="8"
              width={layout.width - 16}
              height={layout.height - 16}
              rx="14"
              fill="#ffffff"
              stroke="#dfd9ce"
              strokeWidth="1.5"
              filter="url(#soft-lift)"
            />

            {/* Zone A: Heated Hall */}
            {layout.warmRows > 0 && (
              <motion.rect
                x="22"
                y={layout.zoneAY}
                width={layout.width - 44}
                height={layout.zoneAHeight}
                rx="10"
                animate={{
                  fill: activeLens === "thermal" ? "#fffaf5" : "#faf9f6",
                  stroke: activeLens === "thermal" ? "#fdba74" : "#e5e1d8",
                }}
                transition={{ duration: 0.35 }}
                strokeWidth="1"
              />
            )}

            {/* Zone B: Draught Corridor */}
            {layout.draughtRows > 0 && (
              <motion.rect
                x="22"
                y={layout.zoneBY}
                width={layout.width - 44}
                height={layout.zoneBHeight}
                rx="10"
                animate={{
                  fill: activeLens === "thermal" ? "#f0f7ff" : "#f5f7fa",
                  stroke: activeLens === "thermal" ? "#93c5fd" : "#dce2ec",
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
                      ax + (ax < layout.centerX ? -40 : ax > layout.centerX ? 40 : 0);
                    const startY = layout.doorY - 2;
                    const endY = layout.zoneBY + 18;
                    const midY = (startY + endY) / 2;
                    return (
                      <motion.path
                        key={ax}
                        d={`M ${ax} ${startY} Q ${ax} ${midY} ${curveX} ${endY}`}
                        fill="none"
                        stroke="#2563eb"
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

            {/* Subtle Wheelchair Aisle Lane Guides (Wheelchair Lens) */}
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
                        x={cx - 38}
                        y={layout.zoneAY + 24}
                        width="76"
                        height={Math.max(60, layout.zoneAHeight - 34)}
                        rx="8"
                        fill="#047857"
                        stroke="#047857"
                        strokeOpacity="0.18"
                        strokeDasharray="4 4"
                        initial={{ opacity: 0, scaleY: 0.94 }}
                        animate={{ opacity: 0.05, scaleY: 1 }}
                        transition={{ duration: 0.35, delay: idx * 0.04 }}
                      />
                    );
                  })}
                </motion.g>
              )}
            </AnimatePresence>

            {/* Subtle Central Aisle Line */}
            <line
              x1={layout.centerX}
              y1="62"
              x2={layout.centerX}
              y2={layout.doorY - 6}
              stroke="#dfd9ce"
              strokeWidth="1"
              strokeDasharray="4 5"
            />

            {/* Dynamic Zone Headers (Higher Contrast) */}
            {layout.warmRows > 0 && (
              <text
                x="36"
                y={layout.zoneAY + 16}
                fill={activeLens === "thermal" ? "#9a3412" : "#57534e"}
                fontSize="9.2"
                fontWeight="700"
                letterSpacing="0.09em"
                fontFamily="JetBrains Mono, monospace"
              >
                HEATED HALL · ELDER-SAFE ({layout.warmSeats} SEATS)
              </text>
            )}

            {layout.draughtRows > 0 && (
              <text
                x="36"
                y={layout.zoneBY + 16}
                fill={activeLens === "thermal" ? "#1e40af" : "#57534e"}
                fontSize="9.2"
                fontWeight="700"
                letterSpacing="0.09em"
                fontFamily="JetBrains Mono, monospace"
              >
                ENTRANCE DRAUGHT ZONE · NO ELDERS ({layout.draughtSeats} SEATS)
              </text>
            )}

            {/* Radiant Space Heaters */}
            {layout.heaterXs.map((hx, i) => (
              <g key={hx} opacity={activeLens === "thermal" ? 1 : 0.48}>
                {activeLens === "thermal" && (
                  <>
                    <motion.circle
                      cx={hx}
                      cy={40}
                      r="84"
                      fill="url(#thermal-heater)"
                      animate={{ r: [70, 96, 70], opacity: [0.65, 1, 0.65] }}
                      transition={{
                        duration: 3.2,
                        repeat: Infinity,
                        delay: i * 0.4,
                        ease: "easeInOut",
                      }}
                    />
                    <motion.circle
                      cx={hx}
                      cy={38}
                      r="10"
                      fill="none"
                      stroke="#fb923c"
                      strokeWidth="1.2"
                      animate={{ r: [9, 25], opacity: [0.7, 0] }}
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
                  cy={38}
                  r="8"
                  fill="#fff7ed"
                  stroke="#ea580c"
                  strokeWidth="1.3"
                />
                <circle cx={hx} cy={38} r="2.6" fill="#ea580c" />
              </g>
            ))}

            {/* Stage / Mandap */}
            <rect
              x={layout.centerX - layout.stageW / 2}
              y="22"
              width={layout.stageW}
              height="32"
              rx="8"
              fill="#141413"
            />
            <text
              x={layout.centerX}
              y="42"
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
              fill={activeLens === "thermal" ? "#dbeafe" : "#efede7"}
              stroke={activeLens === "thermal" ? "#2563eb" : "#c7c1b5"}
              strokeWidth="1"
            />
            <text
              x={layout.centerX}
              y={layout.doorY + 15.5}
              textAnchor="middle"
              fill={activeLens === "thermal" ? "#1e3a8a" : "#3f3d39"}
              fontSize="9.5"
              fontWeight="700"
              letterSpacing="0.12em"
              fontFamily="JetBrains Mono, monospace"
            >
              MAIN ENTRANCE DOORS
            </text>

            {/* Rival Separation Arcs (Rim-to-Rim so labels stay clear) */}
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
                    const arc = buildTrimmedArc(p1, p2, idx, 29, 29, 72);
                    if (!arc) return null;
                    return (
                      <g key={`rival-${edge.g1}-${edge.g2}-${idx}`}>
                        <motion.path
                          d={arc.d}
                          fill="none"
                          stroke="#9f1239"
                          strokeWidth="1.9"
                          strokeDasharray="5 4"
                          initial={{ pathLength: 0, opacity: 0 }}
                          animate={{ pathLength: 1, opacity: 0.82 }}
                          transition={{
                            duration: 0.65,
                            delay: idx * 0.08,
                            ease: "easeOut",
                          }}
                        />
                        <motion.g
                          transform={`translate(${arc.labelX}, ${arc.labelY})`}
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
              const wcSeatedCount = groupsHere.reduce(
                (s, g) => s + g.wheelchair_count,
                0
              );
              const occupancyRatio = session?.plan
                ? Math.min(1, seatedPeople / t.capacity_seats)
                : 0;
              const targetOffset = ARC_CIRCUMFERENCE * (1 - occupancyRatio);
              const hasElder = groupsHere.some((g) => g.has_elder);
              const hasWc = wcSeatedCount > 0;
              const isLocked = Boolean(session?.locked_tables.includes(t.table_id));
              const isSelected = selectedTableId === t.table_id;
              const isNew = recentTables.has(t.table_id);
              const isMoved = movedTables.has(t.table_id);
              const isHit = matchedTables.has(t.table_id);
              const isRivalTable = rivalTableIds.has(t.table_id);

              let targetOpacity = 1;
              if (hasSearch) {
                targetOpacity = isHit ? 1 : 0.16;
              } else if (activeLens === "rivals") {
                targetOpacity = isRivalTable ? 1 : 0.16;
              } else if (activeLens === "wheelchair") {
                if (hasWc) targetOpacity = 1;
                else if (t.wheelchair_slots > 0) targetOpacity = 0.65;
                else targetOpacity = 0.14;
              } else if (activeLens === "diff") {
                targetOpacity = isNew || isMoved ? 1 : 0.18;
              }
              if (isSelected) targetOpacity = 1;

              let fill = "#ffffff";
              let stroke = "#cfc9bc";
              let strokeDash: string | undefined = undefined;
              let arcColor = "#141413";
              let labelColor = "#141413";
              let subColor = "#57534e";

              if (activeLens === "thermal") {
                const th = getThermalColors(t);
                fill = th.fill;
                stroke = th.stroke;
                arcColor = th.stroke;
                labelColor = th.text;
                subColor = th.text;
              } else if (activeLens === "wheelchair" && t.wheelchair_slots > 0) {
                if (hasWc) {
                  fill = "#d1fae5";
                  stroke = "#047857";
                  arcColor = "#047857";
                  labelColor = "#064e3b";
                  subColor = "#065f46";
                } else {
                  fill = "#fafaf9";
                  stroke = "#94a3b8";
                  strokeDash = "3.5 2.5";
                  arcColor = "#94a3b8";
                  labelColor = "#57534e";
                  subColor = "#57534e";
                }
              } else if (activeLens === "rivals" && isRivalTable) {
                fill = "#fff1f2";
                stroke = "#9f1239";
                arcColor = "#9f1239";
              } else if (isNew) {
                fill = "#ecfdf5";
                stroke = "#047857";
                arcColor = "#047857";
              } else if (isMoved) {
                fill = "#fffbeb";
                stroke = "#b45309";
                arcColor = "#b45309";
              } else if (t.draught_risk) {
                fill = "#f8fafc";
                stroke = "#b6c2d1";
                arcColor = "#475569";
              }

              if (isHit) {
                stroke = "#1d4ed8";
                arcColor = "#1d4ed8";
                strokeDash = undefined;
              }

              const subText =
                activeLens === "thermal"
                  ? `W${t.warmth_score}`
                  : activeLens === "wheelchair"
                  ? t.wheelchair_slots > 0
                    ? hasWc
                      ? `W ${wcSeatedCount}/${t.wheelchair_slots}`
                      : "OPEN"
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
                      opacity: targetOpacity,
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
                          stroke="#047857"
                          strokeWidth="2.2"
                          animate={{ r: [24, 42], opacity: [0.85, 0] }}
                          transition={{
                            duration: 2.0,
                            repeat: Infinity,
                            ease: "easeOut",
                          }}
                        />
                        <motion.circle
                          r="24"
                          fill="none"
                          stroke="#047857"
                          strokeWidth="1.4"
                          animate={{ r: [24, 42], opacity: [0.6, 0] }}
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
                        stroke="#047857"
                        strokeWidth="1.6"
                        animate={{ r: [25, 36], opacity: [0.7, 0] }}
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
                        r="32.5"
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
                            stroke="#e5e1d8"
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
                      strokeWidth={
                        isSelected ||
                        isNew ||
                        isHit ||
                        (activeLens === "wheelchair" && hasWc)
                          ? 2.4
                          : 1.4
                      }
                      strokeDasharray={strokeDash}
                      style={{ transition: "fill 0.25s ease, stroke 0.25s ease" }}
                    />

                    {/* Table ID */}
                    <text
                      y="-2"
                      textAnchor="middle"
                      fill={labelColor}
                      fontSize="10.8"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {t.table_id}
                    </text>

                    {/* Context Sublabel */}
                    <text
                      y="10.8"
                      textAnchor="middle"
                      fill={subColor}
                      fontSize={
                        activeLens === "wheelchair" && t.wheelchair_slots > 0
                          ? "7.6"
                          : "8.8"
                      }
                      fontWeight="700"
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

                    {/* Elder Diamond + 'E' Badge in Thermal Lens */}
                    {activeLens === "thermal" && hasElder && (
                      <g transform="translate(19, -18)">
                        <polygon
                          points="0,-8 8,0 0,8 -8,0"
                          fill="#9f1239"
                          stroke="#ffffff"
                          strokeWidth="1.2"
                        />
                        <text
                          y="2.7"
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize="7.4"
                          fontWeight="800"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          E
                        </text>
                      </g>
                    )}

                    {/* Wheelchair Square + 'W' Badge in Seating & Wheelchair Lenses */}
                    {(activeLens === "seating" || activeLens === "wheelchair") &&
                      hasWc && (
                        <g transform="translate(19, -18)">
                          <rect
                            x="-7"
                            y="-7"
                            width="14"
                            height="14"
                            rx="3.5"
                            fill="#047857"
                            stroke="#ffffff"
                            strokeWidth="1.3"
                          />
                          <text
                            y="2.6"
                            textAnchor="middle"
                            fill="#ffffff"
                            fontSize="7.5"
                            fontWeight="800"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            W
                          </text>
                        </g>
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
                      x="22"
                      width={layout.width - 44}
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
                      x1="22"
                      x2={layout.width - 22}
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

            {/* Rim-to-Rim Animated Relocation Arcs (Never Cover Table Labels) */}
            {(activeLens === "diff" || activeLens === "seating") &&
              movedDetails.map((m, idx) => {
                const fromT = tableMap.get(m.from_table);
                const toT = tableMap.get(m.to_table);
                if (!fromT || !toT) return null;
                const p1 = getTableCoords(fromT, layout);
                const p2 = getTableCoords(toT, layout);
                const arc = buildTrimmedArc(p1, p2, idx, 30, 34, 72);
                if (!arc) return null;
                const pathId = `reloc-path-${m.group_id}-${replayKey}`;
                const isFocused = focusedDiffGroupId === m.group_id;

                return (
                  <g
                    key={`diff-${m.group_id}-${idx}-${replayKey}`}
                    opacity={focusedDiffGroupId && !isFocused ? 0.2 : 1}
                    style={{ transition: "opacity 0.2s ease", pointerEvents: "none" }}
                  >
                    <path
                      d={arc.d}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="4.2"
                      opacity="0.92"
                    />
                    <motion.path
                      id={pathId}
                      d={arc.d}
                      fill="none"
                      stroke={isFocused ? "#92400e" : "#b45309"}
                      strokeWidth={isFocused ? "3" : "2.2"}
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
                      r={isFocused ? 4.8 : 3.8}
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
                      transform={`translate(${arc.labelX}, ${arc.labelY})`}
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
                        stroke="#ffffff"
                        strokeWidth="1.1"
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

      {/* Context-Aware Bottom-Left Legend (Shape + Letter Encoded) */}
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
                  Draught Zone
                </span>
                <span className="legend-item">
                  <span className="shape-badge elder" aria-hidden="true">
                    <span>E</span>
                  </span>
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
                  <span className="shape-badge wc" aria-hidden="true">
                    W
                  </span>
                  Wheelchair Seated ({wcStats.seatedUsers}p · {wcStats.occupiedTables} tables)
                </span>
                <span className="legend-item">
                  <span className="shape-badge open-wc" aria-hidden="true">
                    0
                  </span>
                  Open Accessible Aisle ({wcStats.openTables} tables)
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
                  <span className="shape-badge wc" aria-hidden="true">
                    W
                  </span>
                  {hasDiff ? "New Late RSVP / WC" : "Wheelchair Seated"}
                </span>
                {hasDiff && (
                  <span className="legend-item">
                    <span className="legend-dot" style={{ background: "#b45309" }} />
                    Relocation Route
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

      {/* Spring Hover Tooltip (With Bride/Groom/WC Shape+Letter Markers) */}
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
              border: "1px solid rgba(255, 255, 255, 0.14)",
            }}
            initial={{ opacity: 0, scale: 0.94, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.14 }}
          >
            <div className="hover-tip-head">
              <span>Table {hoverInfo.table.table_id}</span>
              <span style={{ color: "#d6d3d1" }}>
                {hoverSeats}/{hoverInfo.table.capacity_seats} · W{hoverInfo.table.warmth_score}
              </span>
            </div>
            {hoverGroups.length === 0 ? (
              <div style={{ color: "#d6d3d1" }}>
                {session?.plan ? "Open buffer table" : "Unassigned"}
              </div>
            ) : (
              hoverGroups.map((g) => (
                <div key={g.group_id} className="hover-tip-row">
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      minWidth: 0,
                    }}
                  >
                    <span
                      className={`shape-badge ${g.side}`}
                      aria-label={g.side === "bride" ? "Bride side" : "Groom side"}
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
                  </span>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      flexShrink: 0,
                    }}
                  >
                    {g.wheelchair_count > 0 && (
                      <span className="shape-badge wc" title="Wheelchair guest">
                        W
                      </span>
                    )}
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        color: "#fcd34d",
                      }}
                    >
                      {g.size}p
                    </span>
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