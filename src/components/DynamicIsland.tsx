import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Loader2, X, AlertCircle } from "lucide-react";
import { SPRING_CONTROL } from "@/lib/motion";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface } from "./LiquidGlass";

export function DynamicIsland() {
  const activities = useMonitorStore((s) => s.activities);
  const removeActivity = useMonitorStore((s) => s.removeActivity);
  const [expanded, setExpanded] = useState(false);

  if (activities.length === 0) return null;

  const primary = activities[0]!;

  return (
    <div className="pointer-events-none fixed top-11 left-1/2 z-40 -translate-x-1/2">
      <AnimatePresence>
        <motion.div
          layout
          initial={{ opacity: 0, transform: "translateY(-8px) scale(0.95)" }}
          animate={{ opacity: 1, transform: "translateY(0px) scale(1)" }}
          exit={{ opacity: 0, transform: "translateY(-8px) scale(0.95)" }}
          transition={SPRING_CONTROL}
          className="pointer-events-auto"
        >
          <LiquidSurface
            refract
            elevated
            className="min-w-[240px] max-w-[440px] overflow-hidden rounded-full px-3.5 py-1.5"
            style={{ borderRadius: expanded ? 18 : 999 }}
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                {primary.status === "processing" && (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
                )}
                {primary.status === "success" && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[#30D158]" />
                )}
                {primary.status === "error" && (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#FF453A]" />
                )}
                <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                  {primary.title}
                </span>
                {primary.progress !== null && (
                  <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                    {Math.round(primary.progress)}%
                  </span>
                )}
                <ChevronDown
                  className={`h-3 w-3 shrink-0 text-[var(--text-secondary)] transition-transform duration-150 ${
                    expanded ? "rotate-180" : ""
                  }`}
                />
              </button>

              {primary.cancellable && primary.onCancel ? (
                <button
                  type="button"
                  onClick={primary.onCancel}
                  className="vitals-press rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-[var(--text-primary)] hover:bg-white/15"
                >
                  Cancel
                </button>
              ) : primary.status !== "processing" ? (
                <button
                  type="button"
                  aria-label="Dismiss activity"
                  onClick={() => removeActivity(primary.id)}
                  className="vitals-press rounded-full p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </div>

            {primary.progress !== null && primary.status === "processing" && (
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-[var(--accent)] transition-[width] duration-150"
                  style={{ width: `${Math.min(100, Math.max(0, primary.progress))}%` }}
                />
              </div>
            )}

            <AnimatePresence>
              {expanded && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="mt-2 space-y-1.5 border-t border-[var(--border-subtle)] pt-2"
                >
                  {activities.map((a) => (
                    <div key={a.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-[var(--text-secondary)]">{a.detail}</span>
                      {a.cancellable && a.onCancel && (
                        <button
                          type="button"
                          onClick={a.onCancel}
                          className="text-[#FF453A] hover:underline"
                        >
                          Stop
                        </button>
                      )}
                    </div>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </LiquidSurface>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
