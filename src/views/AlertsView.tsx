import { useEffect, useState } from "react";
import { Bell, Thermometer } from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import type { AlertEvent, AlertRule } from "@/lib/types";
import { useMonitorStore } from "@/store/useMonitorStore";
import { Button, LiquidSurface, Switch } from "@/components/LiquidGlass";

export function AlertsView() {
  const setRoute = useMonitorStore((s) => s.setRoute);
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [events, setEvents] = useState<AlertEvent[]>([]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    backend.listAlertRules().then(setRules).catch(() => {});
    backend.listAlertEvents().then(setEvents).catch(() => {});
  }, []);

  const updateRule = async (next: AlertRule) => {
    setRules((prev) => prev.map((r) => (r.id === next.id ? next : r)));
    if (isTauriRuntime()) {
      await backend.updateAlertRule(next);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
          Hardware Alerts
        </h1>
        <p className="text-[12px] text-[var(--text-secondary)]">
          Per-sensor thresholds with minimum breach duration and cooldown (unavailable sensors never trigger false alerts)
        </p>
      </div>

      <LiquidSurface className="p-4">
        <h2 className="mb-3 text-[13px] font-semibold text-[var(--text-primary)]">Alert Rules</h2>
        {rules.length === 0 ? (
          <p className="text-[12px] text-[var(--text-secondary)]">
            {isTauriRuntime() ? "Loading alert rules..." : "SQLite alert rules require the native desktop app."}
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
            {rules.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div>
                  <div className="font-medium text-[var(--text-primary)]">{r.label}</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Severity: {r.severity} · Cooldown: {r.cooldown_secs}s · Min duration: {r.min_duration_secs}s
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    Threshold
                    <input
                      type="number"
                      value={r.threshold}
                      onChange={(e) => updateRule({ ...r, threshold: Number(e.target.value) })}
                      className="w-16 rounded border border-[var(--border-subtle)] bg-[var(--surface)] px-2 py-0.5 text-right tabular-nums text-[var(--text-primary)]"
                    />
                    {r.unit}
                  </label>
                  <Switch
                    aria-label={`Enable ${r.label}`}
                    checked={r.enabled}
                    onCheckedChange={(v) => updateRule({ ...r, enabled: v })}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </LiquidSurface>

      <LiquidSurface className="p-4">
        <h2 className="mb-3 text-[13px] font-semibold text-[var(--text-primary)]">
          Triggered Alert Log ({events.length})
        </h2>
        {events.length === 0 ? (
          <p className="text-[12px] text-[var(--text-secondary)]">No alert events recorded.</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
            {events.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-3 py-2">
                <div className="flex items-center gap-2">
                  <Bell className="h-3.5 w-3.5 text-[#FF453A]" />
                  <span>{ev.message}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                    {new Date(ev.timestamp_ms).toLocaleTimeString()}
                  </span>
                  <Button
                    size="sm"
                    icon={<Thermometer className="h-3 w-3" />}
                    onClick={() => setRoute("temperatures")}
                  >
                    Inspect
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </LiquidSurface>
    </div>
  );
}
