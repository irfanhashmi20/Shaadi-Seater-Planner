import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Accessibility,
  Lock,
  ShieldAlert,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import { SPRING_SNAPPY } from "./MotionPrimitives";

export interface CustomRsvpPayload {
  label?: string;
  side?: "bride" | "groom";
  size?: number;
  has_elder?: boolean;
  wheelchair_count?: number;
}

export interface LateRsvpModalProps {
  open: boolean;
  rsvpCount: number;
  lockedTables: string[];
  busy: boolean;
  onClose: () => void;
  onSubmitHero: () => void;
  onSubmitCustom: (payload: CustomRsvpPayload) => void;
}

export const LateRsvpModal: React.FC<LateRsvpModalProps> = ({
  open,
  rsvpCount,
  lockedTables,
  busy,
  onClose,
  onSubmitHero,
  onSubmitCustom,
}) => {
  const [label, setLabel] = useState("Malhotra Relatives (Late)");
  const [side, setSide] = useState<"bride" | "groom">("groom");
  const [size, setSize] = useState<number>(4);
  const [hasElder, setHasElder] = useState<boolean>(true);
  const [wheelchairCount, setWheelchairCount] = useState<number>(0);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, busy, onClose]);

  const isHeroNext = rsvpCount === 0;
  const computedUnits = 2 * size + wheelchairCount;

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmitCustom({
      label: label.trim() || `Late RSVP Family #${rsvpCount + 1}`,
      side,
      size,
      has_elder: hasElder,
      wheelchair_count: wheelchairCount,
    });
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="late-rsvp-modal-title"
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
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={SPRING_SNAPPY}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <h2 id="late-rsvp-modal-title">Simulate Late-RSVP Repair</h2>
                <div
                  style={{
                    fontSize: "0.73rem",
                    color: "var(--ink-muted)",
                    marginTop: 2,
                  }}
                >
                  Runs 3 parallel CP-SAT repair tiers: P0 (0 moves), P10 (≤10p), P20 (≤20p)
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={onClose}
                disabled={busy}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>

            <div className="modal-body">
              {lockedTables.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "8px 11px",
                    borderRadius: 8,
                    background: "var(--surface-soft)",
                    border: "1px solid var(--border)",
                    fontSize: "0.75rem",
                    color: "var(--ink-secondary)",
                  }}
                >
                  <Lock size={14} style={{ color: "var(--ink)", flexShrink: 0 }} />
                  <span>
                    Locked tables respected:{" "}
                    <strong style={{ fontFamily: "var(--font-mono)", color: "var(--ink)" }}>
                      {lockedTables.join(", ")}
                    </strong>
                  </span>
                </div>
              )}

              {isHeroNext ? (
                <div className="hero-preset-box">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: "0.84rem",
                        fontWeight: 700,
                        color: "var(--crimson)",
                      }}
                    >
                      <Sparkles size={15} />
                      Hero Stress Test · Bhatnagar Family
                    </span>
                    <span className="chip bride">13 units</span>
                  </div>

                  <p
                    style={{
                      margin: "8px 0 10px",
                      fontSize: "0.77rem",
                      color: "var(--ink-secondary)",
                      lineHeight: 1.48,
                    }}
                  >
                    Injects a realistic winter wedding disruption: a{" "}
                    <strong>6-guest bride-side family</strong> requiring heated elder-safe seating,
                    a wide wheelchair aisle slot, and hard rival isolation from{" "}
                    <strong>Mahesh Chacha (G003)</strong>.
                  </p>

                  <div className="tag-row" style={{ marginBottom: 12 }}>
                    <span className="chip bride">6 guests · Bride</span>
                    <span className="chip">Elder-Safe Zone</span>
                    <span
                      className="chip"
                      style={{ display: "inline-flex", alignItems: "center", gap: 3 }}
                    >
                      <Accessibility size={11} /> 1 WC Slot
                    </span>
                    <span
                      className="chip"
                      style={{ display: "inline-flex", alignItems: "center", gap: 3 }}
                    >
                      <ShieldAlert size={11} /> Rival ≠ G003
                    </span>
                  </div>

                  <motion.button
                    type="button"
                    className="btn btn-crimson"
                    style={{ width: "100%" }}
                    disabled={busy}
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.985 }}
                    onClick={onSubmitHero}
                  >
                    <Sparkles size={14} />
                    Launch Hero Repair Workflow (P0 / P10 / P20)
                  </motion.button>

                  <div
                    style={{
                      marginTop: 8,
                      fontSize: "0.7rem",
                      color: "var(--ink-muted)",
                      textAlign: "center",
                    }}
                  >
                    Custom family builder unlocks automatically for additional RSVPs (#2+).
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleCustomSubmit}
                  style={{ display: "flex", flexDirection: "column", gap: 12 }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "0.8rem",
                      fontWeight: 700,
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <UserPlus size={15} style={{ color: "var(--crimson)" }} />
                      Add Custom Late-RSVP Family (#{rsvpCount + 1})
                    </span>
                    <motion.span
                      key={computedUnits}
                      initial={{ scale: 1.15 }}
                      animate={{ scale: 1 }}
                      transition={SPRING_SNAPPY}
                      className="chip"
                      style={{ fontFamily: "var(--font-mono)" }}
                    >
                      {computedUnits} seat units
                    </motion.span>
                  </div>

                  <label className="field">
                    Family / Group Label
                    <input
                      type="text"
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      placeholder="e.g. Kapoor Relatives (Late)"
                      required
                    />
                  </label>

                  <div className="form-grid">
                    <label className="field">
                      Wedding Side
                      <select
                        value={side}
                        onChange={(e) => setSide(e.target.value as "bride" | "groom")}
                      >
                        <option value="bride">Bride Side</option>
                        <option value="groom">Groom Side</option>
                      </select>
                    </label>

                    <label className="field">
                      Party Size (Guests)
                      <select
                        value={size}
                        onChange={(e) => setSize(Number(e.target.value))}
                      >
                        {[2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n} guests ({2 * n} base units)
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      Includes Elders?
                      <select
                        value={hasElder ? "yes" : "no"}
                        onChange={(e) => setHasElder(e.target.value === "yes")}
                      >
                        <option value="yes">Yes (Heated Zone Only)</option>
                        <option value="no">No (Any Zone)</option>
                      </select>
                    </label>

                    <label className="field">
                      Wheelchair Slots
                      <select
                        value={wheelchairCount}
                        onChange={(e) => setWheelchairCount(Number(e.target.value))}
                      >
                        <option value={0}>0 wheelchair users</option>
                        <option value={1}>1 wheelchair (+1 unit, aisle)</option>
                      </select>
                    </label>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      gap: 8,
                      marginTop: 4,
                      paddingTop: 12,
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <button
                      type="button"
                      className="btn"
                      onClick={onClose}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                    <motion.button
                      type="submit"
                      className="btn btn-crimson"
                      disabled={busy}
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.985 }}
                    >
                      <UserPlus size={14} />
                      Run Minimal-Churn Repair
                    </motion.button>
                  </div>
                </form>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};