import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useSpring } from "framer-motion";
import { Cpu, Loader2 } from "lucide-react";
import type { JobStatus } from "../types";

export const SPRING_SNAPPY = {
  type: "spring" as const,
  stiffness: 420,
  damping: 32,
  mass: 0.7,
};

export const SPRING_GENTLE = {
  type: "spring" as const,
  stiffness: 240,
  damping: 26,
  mass: 0.9,
};

export interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
}

/**
 * 60fps mechanical odometer counter powered by Framer Motion springs
 * (updates DOM directly without React re-renders).
 */
export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
}) => {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const motionVal = useMotionValue(value);
  const springVal = useSpring(motionVal, {
    stiffness: 160,
    damping: 24,
    mass: 0.6,
  });

  useEffect(() => {
    motionVal.set(value);
  }, [value, motionVal]);

  useEffect(() => {
    const format = (v: number) => `${prefix}${v.toFixed(decimals)}${suffix}`;
    if (spanRef.current) {
      spanRef.current.textContent = format(springVal.get());
    }
    const unsub = springVal.on("change", (latest) => {
      if (spanRef.current) {
        spanRef.current.textContent = format(latest);
      }
    });
    return () => unsub();
  }, [springVal, decimals, prefix, suffix]);

  return (
    <span ref={spanRef}>
      {prefix}
      {value.toFixed(decimals)}
      {suffix}
    </span>
  );
};

export interface LiveSolveCapsuleProps {
  job: JobStatus | null;
}

/**
 * Floating dark-glass AWS Step Functions live progress pill with pulsing
 * parallel branch indicators and a live millisecond timer.
 */
export const LiveSolveCapsule: React.FC<LiveSolveCapsuleProps> = ({ job }) => {
  const isSolving = Boolean(job && (job.status === "QUEUED" || job.status === "RUNNING"));
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!isSolving) {
      setElapsedMs(0);
      return;
    }
    const started = performance.now();
    const timer = window.setInterval(() => {
      setElapsedMs(performance.now() - started);
    }, 100);
    return () => window.clearInterval(timer);
  }, [isSolving, job?.job_id]);

  const branches =
    job?.mode === "REPAIR" ? ["P0", "P10", "P20"] : ["A", "B", "C"];
  const stepLabel = job ? job.current_step.replace(/_/g, " ") : "QUEUED";

  return (
    <AnimatePresence>
      {isSolving && job && (
        <motion.div
          className="live-solve-pill"
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 20, x: "-50%", scale: 0.94 }}
          animate={{ opacity: 1, y: 0, x: "-50%", scale: 1 }}
          exit={{ opacity: 0, y: 14, x: "-50%", scale: 0.95 }}
          transition={SPRING_SNAPPY}
          style={{ left: "50%" }}
        >
          <Loader2 size={14} className="spin-icon" style={{ color: "#fcd34d" }} />
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Cpu size={13} style={{ opacity: 0.7 }} />
            <span>Step Functions</span>
            <span style={{ opacity: 0.4 }}>·</span>
            <strong style={{ color: "#ffffff", letterSpacing: "0.02em" }}>
              {stepLabel}
            </strong>
          </span>

          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              paddingLeft: 4,
            }}
          >
            {branches.map((code, idx) => (
              <motion.span
                key={code}
                className="live-solve-tag"
                animate={
                  job.current_step === "SOLVING_PARALLEL"
                    ? { opacity: [0.45, 1, 0.45], scale: [0.96, 1.04, 0.96] }
                    : { opacity: 0.85, scale: 1 }
                }
                transition={{
                  duration: 1.15,
                  repeat: Infinity,
                  delay: idx * 0.22,
                  ease: "easeInOut",
                }}
              >
                {code}
              </motion.span>
            ))}
          </div>

          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "0.7rem",
              color: "#a8a29e",
              minWidth: 34,
              textAlign: "right",
            }}
          >
            {(elapsedMs / 1000).toFixed(1)}s
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
};