import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Download,
  FileSpreadsheet,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { SPRING_SNAPPY } from "./MotionPrimitives";

export interface CustomFamilyRow {
  label: string;
  side: "bride" | "groom";
  size: number;
  has_elder: boolean;
  wheelchair_count: number;
  tier?: "elder" | "toddler" | "vip" | "adult" | "friend";
  rival_with?: string;
  prefer_near?: string;
}

export interface DynamicSessionPayload {
  seed?: number;
  target_guests?: number;
  seats_per_table?: number;
  draught_rows?: number;
  rival_pairs?: number;
  wheelchair_users?: number;
  elder_ratio?: number;
  groups?: CustomFamilyRow[];
}

export interface EventSetupModalProps {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onCreateSession: (payload: DynamicSessionPayload, autoSolve: boolean) => void;
}

interface HallPreset {
  id: string;
  name: string;
  subtitle: string;
  target_guests: number;
  seats_per_table: number;
  draught_rows: number;
  rival_pairs: number;
  wheelchair_users: number;
  elder_ratio: number;
}

const PRESETS: HallPreset[] = [
  {
    id: "mehendi",
    name: "Intimate Mehendi",
    subtitle: "100 guests · 8/table",
    target_guests: 100,
    seats_per_table: 8,
    draught_rows: 1,
    rival_pairs: 2,
    wheelchair_users: 2,
    elder_ratio: 0.3,
  },
  {
    id: "reception",
    name: "Classic Reception",
    subtitle: "240 guests · 10/table",
    target_guests: 240,
    seats_per_table: 10,
    draught_rows: 1,
    rival_pairs: 4,
    wheelchair_users: 6,
    elder_ratio: 0.32,
  },
  {
    id: "hero400",
    name: "Delhi Winter Shaadi",
    subtitle: "400 guests · Hero preset",
    target_guests: 400,
    seats_per_table: 10,
    draught_rows: 2,
    rival_pairs: 6,
    wheelchair_users: 12,
    elder_ratio: 0.35,
  },
  {
    id: "grand",
    name: "Grand Banquet",
    subtitle: "520 guests · 10/table",
    target_guests: 520,
    seats_per_table: 10,
    draught_rows: 2,
    rival_pairs: 8,
    wheelchair_users: 16,
    elder_ratio: 0.34,
  },
];

const STARTER_CUSTOM_FAMILIES: CustomFamilyRow[] = [
  {
    label: "Sharma Elders (Bride)",
    side: "bride",
    size: 4,
    has_elder: true,
    wheelchair_count: 1,
    tier: "elder",
    rival_with: "Verma Uncle (Groom)",
    prefer_near: "Kapoor Family (Bride)",
  },
  {
    label: "Kapoor Family (Bride)",
    side: "bride",
    size: 4,
    has_elder: true,
    wheelchair_count: 0,
    tier: "elder",
    prefer_near: "Sharma Elders (Bride)",
  },
  {
    label: "Verma Uncle (Groom)",
    side: "groom",
    size: 4,
    has_elder: true,
    wheelchair_count: 1,
    tier: "elder",
    rival_with: "Sharma Elders (Bride)",
  },
  {
    label: "Mehta Parents (Groom)",
    side: "groom",
    size: 5,
    has_elder: true,
    wheelchair_count: 0,
    tier: "elder",
    prefer_near: "Agarwal Chacha (Groom)",
  },
  {
    label: "Agarwal Chacha (Groom)",
    side: "groom",
    size: 4,
    has_elder: true,
    wheelchair_count: 0,
    tier: "elder",
    prefer_near: "Mehta Parents (Groom)",
  },
  {
    label: "Malhotra Cousins (Bride)",
    side: "bride",
    size: 5,
    has_elder: false,
    wheelchair_count: 0,
    tier: "toddler",
  },
  {
    label: "Bride College Friends",
    side: "bride",
    size: 5,
    has_elder: false,
    wheelchair_count: 0,
    tier: "friend",
    rival_with: "Groom College Crew",
  },
  {
    label: "Groom College Crew",
    side: "groom",
    size: 5,
    has_elder: false,
    wheelchair_count: 0,
    tier: "friend",
    rival_with: "Bride College Friends",
  },
];

const SAMPLE_CSV_CONTENT = [
  "family_name,side,size,has_elder,wheelchair_count,tier,rival_with,prefer_near",
  "Ramesh Uncle (Bride),bride,4,yes,1,elder,Suresh Uncle (Bride),Neha Bua (Bride)",
  "Suresh Uncle (Bride),bride,4,yes,0,elder,Ramesh Uncle (Bride),",
  "Neha Bua (Bride),bride,3,yes,0,elder,,Ramesh Uncle (Bride)",
  "Mahesh Chacha (Groom),groom,4,yes,1,elder,Dinesh Tauji (Groom),Gupta Elders (Groom)",
  "Dinesh Tauji (Groom),groom,3,yes,0,elder,Mahesh Chacha (Groom),",
  "Gupta Elders (Groom),groom,4,yes,0,elder,,Mahesh Chacha (Groom)",
  "Khanna Young Family,bride,5,no,0,toddler,,Joshi Young Family",
  "Joshi Young Family,groom,4,no,0,toddler,,Khanna Young Family",
  "Vikram Mama (Bride),bride,4,no,0,vip,Rajesh Fufa (Groom),",
  "Rajesh Fufa (Groom),groom,4,no,0,vip,Vikram Mama (Bride),",
  "Bhatia Cousins,bride,5,no,0,adult,,",
  "Srivastava Cousins,groom,5,no,0,adult,,",
  "Arjun & College Friends,bride,6,no,0,friend,Kabir & Ex-Roommates,",
  "Kabir & Ex-Roommates,groom,5,no,0,friend,Arjun & College Friends,",
].join("\n");

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const parsed = parseInt(raw, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseBool(v: string | undefined): boolean {
  const s = (v || "").trim().toLowerCase();
  return s === "yes" || s === "true" || s === "1" || s === "y";
}

function parseCsvText(text: string): CustomFamilyRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error("CSV needs a header row and at least one family row.");
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  const colIdx = (names: string[]) => headers.findIndex((h) => names.includes(h));

  const iName = colIdx(["family_name", "label", "name", "group", "family"]);
  const iSide = colIdx(["side", "party"]);
  const iSize = colIdx(["size", "guests", "count", "people"]);
  const iElder = colIdx(["has_elder", "elder", "elders"]);
  const iWc = colIdx(["wheelchair_count", "wheelchair", "wc"]);
  const iTier = colIdx(["tier", "category"]);
  const iRival = colIdx(["rival_with", "rival", "avoid"]);
  const iNear = colIdx(["prefer_near", "near", "affinity"]);

  if (iName === -1 || iSize === -1) {
    throw new Error("CSV must include 'family_name' (or 'label') and 'size' (or 'guests') columns.");
  }

  const parsed: CustomFamilyRow[] = [];
  for (let r = 1; r < lines.length; r++) {
    const cells = splitCsvLine(lines[r]);
    const label = (cells[iName] || "").trim();
    if (!label) continue;

    const rawSide = iSide >= 0 ? (cells[iSide] || "").toLowerCase() : "bride";
    const side: "bride" | "groom" = rawSide.startsWith("g") ? "groom" : "bride";
    const size = Math.max(1, Math.min(10, parseInt(cells[iSize] || "2", 10) || 2));
    const has_elder = iElder >= 0 ? parseBool(cells[iElder]) : false;
    const wheelchair_count =
      iWc >= 0 ? Math.max(0, Math.min(size, parseInt(cells[iWc] || "0", 10) || 0)) : 0;
    const rawTier = iTier >= 0 ? (cells[iTier] || "").toLowerCase() : "";
    const validTiers = ["elder", "toddler", "vip", "adult", "friend"] as const;
    const tier = (validTiers as readonly string[]).includes(rawTier)
      ? (rawTier as CustomFamilyRow["tier"])
      : has_elder
      ? "elder"
      : "adult";

    parsed.push({
      label,
      side,
      size,
      has_elder,
      wheelchair_count,
      tier,
      rival_with: iRival >= 0 && cells[iRival] ? cells[iRival] : undefined,
      prefer_near: iNear >= 0 && cells[iNear] ? cells[iNear] : undefined,
    });
  }

  if (parsed.length === 0) {
    throw new Error("No valid family rows found in the CSV.");
  }
  return parsed;
}

export const EventSetupModal: React.FC<EventSetupModalProps> = ({
  open,
  busy,
  onClose,
  onCreateSession,
}) => {
  const [mode, setMode] = useState<"configure" | "custom">("configure");
  const [autoSolve, setAutoSolve] = useState(true);

  // Configure Hall state (string-backed inputs allow free backspace & typing on mobile + desktop)
  const [activePreset, setActivePreset] = useState<string>("hero400");
  const [targetGuestsInput, setTargetGuestsInput] = useState<string>("400");
  const [seatsPerTable, setSeatsPerTable] = useState<number>(10);
  const [draughtRows, setDraughtRows] = useState<number>(2);
  const [rivalPairsInput, setRivalPairsInput] = useState<string>("6");
  const [wheelchairUsersInput, setWheelchairUsersInput] = useState<string>("12");
  const [elderPct, setElderPct] = useState<number>(35);

  // Clamped numeric values used for live layout estimates & submission
  const targetGuests = clampInt(targetGuestsInput, 40, 600, 400);
  const rivalPairs = clampInt(rivalPairsInput, 0, 12, 6);
  const wheelchairUsers = clampInt(wheelchairUsersInput, 0, 24, 12);

  // Custom / CSV state
  const [families, setFamilies] = useState<CustomFamilyRow[]>(STARTER_CUSTOM_FAMILIES);
  const [customSeatsPerTable, setCustomSeatsPerTable] = useState<number>(10);
  const [customDraughtRows, setCustomDraughtRows] = useState<number>(1);
  const [csvError, setCsvError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // New manual row inputs
  const [newLabel, setNewLabel] = useState("");
  const [newSide, setNewSide] = useState<"bride" | "groom">("bride");
  const [newSizeInput, setNewSizeInput] = useState<string>("4");
  const [newElder, setNewElder] = useState<boolean>(false);
  const [newWc, setNewWc] = useState<number>(0);
  const [newRival, setNewRival] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const applyPreset = (p: HallPreset) => {
    setActivePreset(p.id);
    setTargetGuestsInput(String(p.target_guests));
    setSeatsPerTable(p.seats_per_table);
    setDraughtRows(p.draught_rows);
    setRivalPairsInput(String(p.rival_pairs));
    setWheelchairUsersInput(String(p.wheelchair_users));
    setElderPct(Math.round(p.elder_ratio * 100));
  };

  // Live hall estimate for Configure tab
  const hallEstimate = useMemo(() => {
    const minTables = Math.ceil(targetGuests / (seatsPerTable * 0.82));
    const cols = minTables <= 16 ? 4 : minTables <= 30 ? 6 : minTables <= 64 ? 8 : 10;
    const baseRows = Math.max(3, Math.ceil(minTables / cols));
    const elderGuests = Math.round(targetGuests * (elderPct / 100));
    const clampedDraught = Math.min(draughtRows, baseRows - 1);
    let warmRows = Math.max(1, baseRows - clampedDraught);
    while (warmRows * cols * seatsPerTable < Math.ceil(elderGuests * 1.38)) warmRows++;
    const totalRows = warmRows + clampedDraught;
    const totalTables = totalRows * cols;
    return {
      rows: totalRows,
      cols,
      totalTables,
      totalSeats: totalTables * seatsPerTable,
    };
  }, [targetGuests, seatsPerTable, draughtRows, elderPct]);

  const customTotals = useMemo(() => {
    const guests = families.reduce((s, f) => s + f.size, 0);
    const elders = families.reduce((s, f) => s + (f.has_elder ? f.size : 0), 0);
    const wc = families.reduce((s, f) => s + f.wheelchair_count, 0);
    return { guests, elders, wc };
  }, [families]);

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CSV_CONTENT], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "shaadi-sample-guests.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || "");
        const rows = parseCsvText(text);
        setFamilies(rows);
      } catch (err) {
        setCsvError(err instanceof Error ? err.message : "Could not parse CSV file.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleAddManualFamily = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLabel.trim();
    if (!trimmed) return;
    const size = clampInt(newSizeInput, 1, 10, 4);
    setFamilies((prev) => [
      ...prev,
      {
        label: trimmed,
        side: newSide,
        size,
        has_elder: newElder,
        wheelchair_count: newWc,
        tier: newElder ? "elder" : "adult",
        rival_with: newRival.trim() || undefined,
      },
    ]);
    setNewLabel("");
    setNewSizeInput("4");
    setNewRival("");
    setNewWc(0);
    setCsvError(null);
  };

  const handleLaunchConfigure = () => {
    setTargetGuestsInput(String(targetGuests));
    setRivalPairsInput(String(rivalPairs));
    setWheelchairUsersInput(String(wheelchairUsers));

    const isExactHero =
      targetGuests === 400 &&
      seatsPerTable === 10 &&
      draughtRows === 2 &&
      rivalPairs === 6 &&
      wheelchairUsers === 12 &&
      elderPct === 35;

    onCreateSession(
      isExactHero
        ? { seed: 42 }
        : {
            seed: 42,
            target_guests: targetGuests,
            seats_per_table: seatsPerTable,
            draught_rows: draughtRows,
            rival_pairs: rivalPairs,
            wheelchair_users: wheelchairUsers,
            elder_ratio: Number((elderPct / 100).toFixed(2)),
          },
      autoSolve
    );
  };

  const handleLaunchCustom = () => {
    if (families.length === 0) {
      setCsvError("Add at least one family or upload a CSV first.");
      return;
    }
    onCreateSession(
      {
        seats_per_table: customSeatsPerTable,
        draught_rows: customDraughtRows,
        groups: families,
      },
      autoSolve
    );
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="event-setup-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            if (!busy) onClose();
          }}
        >
          <motion.div
            className="modal-card"
            style={{ maxWidth: 620, maxHeight: "90vh", display: "flex", flexDirection: "column" }}
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={SPRING_SNAPPY}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="modal-head">
              <div>
                <h2 id="event-setup-title">Configure Wedding & Guest List</h2>
                <div style={{ fontSize: "0.73rem", color: "var(--ink-muted)", marginTop: 2 }}>
                  Auto-sizes the banquet hall & runs OR-Tools CP-SAT for any guest count
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={onClose}
                disabled={busy}
                aria-label="Close setup modal"
              >
                <X size={16} />
              </button>
            </div>

            {/* 2-Tab Switcher */}
            <div style={{ padding: "12px 18px 0" }}>
              <div
                className="inspector-seg"
                style={{ gridTemplateColumns: "1fr 1fr" }}
                role="tablist"
              >
                {(
                  [
                    ["configure", "Configure Hall", <Sliders key="s" size={13} />],
                    ["custom", "CSV / Custom Guest List", <FileSpreadsheet key="c" size={13} />],
                  ] as const
                ).map(([id, label, icon]) => {
                  const active = mode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className="seg-tab"
                      style={{
                        position: "relative",
                        background: "transparent",
                        color: active ? "var(--ink)" : "var(--ink-muted)",
                      }}
                      onClick={() => setMode(id)}
                    >
                      {active && (
                        <motion.span
                          layoutId="setup-tab-pill"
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
                      <span
                        style={{
                          position: "relative",
                          zIndex: 1,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        {icon}
                        {label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="modal-body" style={{ overflowY: "auto", flex: 1 }}>
              {mode === "configure" ? (
                <>
                  {/* 4 Quick Presets */}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: 8,
                    }}
                  >
                    {PRESETS.map((p) => {
                      const isSel = activePreset === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => applyPreset(p)}
                          style={{
                            textAlign: "left",
                            padding: "10px 12px",
                            borderRadius: 9,
                            border: `1px solid ${isSel ? "var(--ink)" : "var(--border)"}`,
                            boxShadow: isSel ? "0 0 0 1px var(--ink)" : "none",
                            background: isSel ? "var(--surface)" : "var(--surface-soft)",
                            cursor: "pointer",
                            fontFamily: "var(--font-sans)",
                          }}
                        >
                          <div
                            style={{
                              fontSize: "0.8rem",
                              fontWeight: 700,
                              color: "var(--ink)",
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                            }}
                          >
                            <span>{p.name}</span>
                            {p.id === "hero400" && <span className="chip bride">HERO</span>}
                          </div>
                          <div
                            style={{
                              fontSize: "0.71rem",
                              color: "var(--ink-muted)",
                              marginTop: 2,
                              fontFamily: "var(--font-mono)",
                            }}
                          >
                            {p.subtitle}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Dynamic Parameters Grid */}
                  <div className="form-grid">
                    <label className="field">
                      Total Guests (40 – 600)
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="40–600"
                        value={targetGuestsInput}
                        onChange={(e) => {
                          setActivePreset("custom");
                          setTargetGuestsInput(e.target.value.replace(/\D/g, "").slice(0, 3));
                        }}
                        onBlur={() => setTargetGuestsInput(String(targetGuests))}
                      />
                    </label>

                    <label className="field">
                      Seats per Round Table
                      <select
                        value={seatsPerTable}
                        onChange={(e) => {
                          setActivePreset("custom");
                          setSeatsPerTable(Number(e.target.value));
                        }}
                      >
                        <option value={6}>6 seats (12 units)</option>
                        <option value={8}>8 seats (16 units)</option>
                        <option value={10}>10 seats (20 units)</option>
                        <option value={12}>12 seats (24 units)</option>
                      </select>
                    </label>

                    <label className="field">
                      Cold Entrance Draught Rows
                      <select
                        value={draughtRows}
                        onChange={(e) => {
                          setActivePreset("custom");
                          setDraughtRows(Number(e.target.value));
                        }}
                      >
                        <option value={0}>0 rows (Fully Heated)</option>
                        <option value={1}>1 draught row</option>
                        <option value={2}>2 draught rows</option>
                        <option value={3}>3 draught rows</option>
                      </select>
                    </label>

                    <label className="field">
                      Rival Conflict Pairs (0 – 12)
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0–12"
                        value={rivalPairsInput}
                        onChange={(e) => {
                          setActivePreset("custom");
                          setRivalPairsInput(e.target.value.replace(/\D/g, "").slice(0, 2));
                        }}
                        onBlur={() => setRivalPairsInput(String(rivalPairs))}
                      />
                    </label>

                    <label className="field">
                      Wheelchair Guests (0 – 24)
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0–24"
                        value={wheelchairUsersInput}
                        onChange={(e) => {
                          setActivePreset("custom");
                          setWheelchairUsersInput(e.target.value.replace(/\D/g, "").slice(0, 2));
                        }}
                        onBlur={() => setWheelchairUsersInput(String(wheelchairUsers))}
                      />
                    </label>

                    <label className="field">
                      Elder Guests Share ({elderPct}%)
                      <input
                        type="range"
                        min={15}
                        max={50}
                        value={elderPct}
                        style={{ padding: "6px 0", accentColor: "var(--crimson)" }}
                        onChange={(e) => {
                          setActivePreset("custom");
                          setElderPct(Number(e.target.value));
                        }}
                      />
                    </label>
                  </div>

                  {/* Live Auto-Sized Hall Summary */}
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 9,
                      background: "var(--surface-soft)",
                      border: "1px solid var(--border)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "0.74rem",
                    }}
                  >
                    <span style={{ color: "var(--ink-secondary)" }}>
                      Auto-sized banquet layout:
                    </span>
                    <strong style={{ fontFamily: "var(--font-mono)", color: "var(--ink)" }}>
                      {hallEstimate.rows}×{hallEstimate.cols} = {hallEstimate.totalTables} tables (
                      {hallEstimate.totalSeats} seats)
                    </strong>
                  </div>
                </>
              ) : (
                <>
                  {/* CSV Import Toolbar */}
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 8,
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "10px 12px",
                      borderRadius: 9,
                      background: "var(--surface-soft)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv,text/csv"
                        onChange={handleCsvUpload}
                        style={{ display: "none" }}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-dark"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload size={13} />
                        Upload CSV
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={handleDownloadSampleCsv}
                      >
                        <Download size={13} />
                        Sample CSV
                      </button>
                    </div>

                    <div
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "0.71rem",
                        color: "var(--ink-secondary)",
                      }}
                    >
                      {families.length} groups · <strong>{customTotals.guests}p</strong> ·{" "}
                      {customTotals.elders} elders · {customTotals.wc} WC
                    </div>
                  </div>

                  {csvError && (
                    <div
                      style={{
                        padding: "8px 11px",
                        borderRadius: 7,
                        background: "var(--danger-soft)",
                        border: "1px solid #fecaca",
                        color: "#991b1b",
                        fontSize: "0.75rem",
                      }}
                    >
                      {csvError}
                    </div>
                  )}

                  {/* Quick Hall Settings for Custom List */}
                  <div className="form-grid">
                    <label className="field">
                      Seats per Table
                      <select
                        value={customSeatsPerTable}
                        onChange={(e) => setCustomSeatsPerTable(Number(e.target.value))}
                      >
                        <option value={6}>6 seats</option>
                        <option value={8}>8 seats</option>
                        <option value={10}>10 seats</option>
                        <option value={12}>12 seats</option>
                      </select>
                    </label>
                    <label className="field">
                      Cold Draught Rows
                      <select
                        value={customDraughtRows}
                        onChange={(e) => setCustomDraughtRows(Number(e.target.value))}
                      >
                        <option value={0}>0 draught rows</option>
                        <option value={1}>1 draught row</option>
                        <option value={2}>2 draught rows</option>
                      </select>
                    </label>
                  </div>

                  {/* Manual Quick-Add Family Row */}
                  <form
                    onSubmit={handleAddManualFamily}
                    style={{
                      padding: 10,
                      borderRadius: 9,
                      border: "1px dashed var(--border-strong)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "grid", gridTemplateColumns: "1.6fr 0.8fr 0.7fr", gap: 8 }}>
                      <input
                        type="text"
                        placeholder="Family name (e.g. Joshi Family)"
                        value={newLabel}
                        onChange={(e) => setNewLabel(e.target.value)}
                        style={{
                          padding: "7px 9px",
                          borderRadius: 7,
                          border: "1px solid var(--border-strong)",
                          fontSize: "0.78rem",
                          fontFamily: "var(--font-sans)",
                        }}
                      />
                      <select
                        value={newSide}
                        onChange={(e) => setNewSide(e.target.value as "bride" | "groom")}
                        style={{
                          padding: "7px 8px",
                          borderRadius: 7,
                          border: "1px solid var(--border-strong)",
                          fontSize: "0.78rem",
                        }}
                      >
                        <option value="bride">Bride</option>
                        <option value="groom">Groom</option>
                      </select>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="1–10"
                        value={newSizeInput}
                        onChange={(e) =>
                          setNewSizeInput(e.target.value.replace(/\D/g, "").slice(0, 2))
                        }
                        onBlur={() =>
                          setNewSizeInput(String(clampInt(newSizeInput, 1, 10, 4)))
                        }
                        title="Party size"
                        style={{
                          padding: "7px 8px",
                          borderRadius: 7,
                          border: "1px solid var(--border-strong)",
                          fontSize: "0.78rem",
                        }}
                      />
                    </div>

                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 10,
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: "0.74rem" }}>
                        <label style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={newElder}
                            onChange={(e) => setNewElder(e.target.checked)}
                          />
                          Elders
                        </label>
                        <label style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={newWc > 0}
                            onChange={(e) => setNewWc(e.target.checked ? 1 : 0)}
                          />
                          1 WC
                        </label>
                        <input
                          type="text"
                          placeholder="Rival family (optional)"
                          value={newRival}
                          onChange={(e) => setNewRival(e.target.value)}
                          style={{
                            padding: "5px 8px",
                            borderRadius: 6,
                            border: "1px solid var(--border-strong)",
                            fontSize: "0.74rem",
                            width: 155,
                          }}
                        />
                      </div>

                      <button type="submit" className="btn btn-sm">
                        <Plus size={13} />
                        Add Row
                      </button>
                    </div>
                  </form>

                  {/* Staged Family Rows */}
                  <div
                    className="family-stack"
                    style={{ maxHeight: 190, overflowY: "auto", paddingRight: 2 }}
                  >
                    {families.map((f, idx) => (
                      <div
                        key={`${f.label}-${idx}`}
                        className="family-card"
                        style={{
                          padding: "7px 10px",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: "0.78rem",
                              fontWeight: 600,
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <span className={`side-dot ${f.side}`} />
                            <span
                              style={{
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {f.label}
                            </span>
                            <span className="chip">{f.size}p</span>
                            {f.has_elder && <span className="chip">elder</span>}
                            {f.wheelchair_count > 0 && <span className="chip">WC</span>}
                          </div>
                          {(f.rival_with || f.prefer_near) && (
                            <div style={{ fontSize: "0.68rem", color: "var(--ink-muted)", marginTop: 2 }}>
                              {f.rival_with ? `≠ ${f.rival_with}` : ""}
                              {f.rival_with && f.prefer_near ? " · " : ""}
                              {f.prefer_near ? `♥ ${f.prefer_near}` : ""}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          style={{ width: 26, height: 26 }}
                          onClick={() =>
                            setFamilies((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label={`Remove ${f.label}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div
              style={{
                padding: "12px 18px",
                borderTop: "1px solid var(--border)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                background: "var(--surface-soft)",
              }}
            >
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: "0.75rem",
                  color: "var(--ink-secondary)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={autoSolve}
                  onChange={(e) => setAutoSolve(e.target.checked)}
                />
                Optimize seating immediately
              </label>

              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn" onClick={onClose} disabled={busy}>
                  Cancel
                </button>
                <motion.button
                  type="button"
                  className="btn btn-crimson"
                  disabled={busy}
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.985 }}
                  onClick={mode === "configure" ? handleLaunchConfigure : handleLaunchCustom}
                >
                  <Sparkles size={14} />
                  {autoSolve ? "Create & Arrange" : "Create Draft Hall"}
                </motion.button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};