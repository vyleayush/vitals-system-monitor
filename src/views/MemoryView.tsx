import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft } from "lucide-react";
import { backend } from "@/lib/backend";
import { formatBytes, formatPct } from "@/lib/format";
import { SPRING_PANEL } from "@/lib/motion";
import type { ProcessRow } from "@/lib/types";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface } from "@/components/LiquidGlass";
import { LiveChart } from "@/components/LiveChart";

export function MemoryView() {
  const tick = useMonitorStore((s) => s.latestTick);
  const inv = useMonitorStore((s) => s.inventory);
  const series = useMonitorStore((s) => s.series);
  const settings = useMonitorStore((s) => s.settings);
  const setRoute = useMonitorStore((s) => s.setRoute);
  const [topProcs, setTopProcs] = useState<ProcessRow[]>([]);

  useEffect(() => {
    const load = () => {
      backend
        .getProcesses()
        .then((rows) => {
          const sorted = rows.slice().sort((a, b) => b.memory_bytes - a.memory_bytes).slice(0, 12);
          setTopProcs(sorted);
        })
        .catch(() => {});
    };
    load();
    const id = window.setInterval(load, 2500);
    return () => window.clearInterval(id);
  }, []);

  const mem = tick?.memory;
  const total = mem?.total_bytes || 1;
  const usedPct = ((mem?.used_bytes ?? 0) / total) * 100;
  const cachedPct = Math.min(100 - usedPct, ((mem?.cached_bytes ?? 0) / total) * 100);

  return (
    <div className="space-y-4">
      <motion.div layoutId="panel-memory" transition={SPRING_PANEL}>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setRoute("overview")}
            className="vitals-press flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
              Memory
            </h1>
            <p className="text-[12px] text-[var(--text-secondary)]">
              {formatBytes(mem?.total_bytes, settings.storage_unit)} Usable RAM ·{" "}
              {inv?.memory_modules.length ?? 0} of {inv?.memory_total_slots ?? "—"} slots populated
            </p>
          </div>
        </div>
      </motion.div>

      {/* Memory composition bar */}
      <LiquidSurface tint="memory" className="p-4">
        <div className="mb-2 flex items-center justify-between text-[12px]">
          <span className="font-medium text-[var(--text-primary)]">Physical Memory Composition</span>
          <span className="tabular-nums text-[var(--text-secondary)]">
            {formatPct(mem?.utilization_pct)} utilized
          </span>
        </div>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full bg-[#AF52DE]" style={{ width: `${usedPct}%` }} title="In Use" />
          <div className="h-full bg-[#0A84FF]/70" style={{ width: `${cachedPct}%` }} title="Cached" />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-4 lg:grid-cols-6">
          <div>
            <div className="text-[11px] text-[var(--text-secondary)]">In Use</div>
            <div className="tabular-nums font-semibold text-[#AF52DE]">{formatBytes(mem?.used_bytes, settings.storage_unit)}</div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-secondary)]">Available</div>
            <div className="tabular-nums font-semibold text-[var(--text-primary)]">{formatBytes(mem?.available_bytes, settings.storage_unit)}</div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-secondary)]">Cached</div>
            <div className="tabular-nums font-semibold text-[#0A84FF]">{formatBytes(mem?.cached_bytes, settings.storage_unit)}</div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-secondary)]">Committed / Limit</div>
            <div className="tabular-nums font-semibold text-[var(--text-primary)]">
              {formatBytes(mem?.committed_bytes, settings.storage_unit)} / {formatBytes(mem?.commit_limit_bytes, settings.storage_unit)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-secondary)]">Paged / Non-Paged</div>
            <div className="tabular-nums font-semibold text-[var(--text-primary)]">
              {formatBytes(mem?.paged_pool_bytes, settings.storage_unit)} / {formatBytes(mem?.non_paged_pool_bytes, settings.storage_unit)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-secondary)]">HW Reserved / Swap</div>
            <div className="tabular-nums font-semibold text-[var(--text-primary)]">
              {formatBytes(mem?.hardware_reserved_bytes, settings.storage_unit)} · {formatBytes(mem?.swap_used_bytes, settings.storage_unit)}
            </div>
          </div>
        </div>
      </LiquidSurface>

      <LiquidSurface refract className="p-4">
        <LiveChart
          chartKey="memory-usage"
          title="RAM Utilization History"
          unit="%"
          timestamps={series.timestamps}
          series={[{ label: "RAM", color: "#AF52DE", data: series.ram, fillAlpha: 0.14 }]}
          height={190}
          minY={0}
          maxY={100}
        />
      </LiquidSurface>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <LiquidSurface className="p-4">
          <h2 className="mb-2.5 text-[13px] font-semibold text-[var(--text-primary)]">
            Installed Memory Modules (SMBIOS)
          </h2>
          {inv?.memory_modules.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                    <th className="py-1.5 font-normal">Slot</th>
                    <th className="py-1.5 font-normal">Manufacturer</th>
                    <th className="py-1.5 font-normal">Type</th>
                    <th className="py-1.5 text-right font-normal">Speed</th>
                    <th className="py-1.5 text-right font-normal">Capacity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {inv.memory_modules.map((m, i) => (
                    <tr key={i}>
                      <td className="py-2 font-medium text-[var(--text-primary)]">{m.slot}</td>
                      <td className="py-2 text-[var(--text-secondary)]">{m.manufacturer}</td>
                      <td className="py-2 text-[var(--text-secondary)]">{m.memory_type}</td>
                      <td className="tabular-nums py-2 text-right text-[var(--text-primary)]">
                        {m.speed_mhz ? `${m.speed_mhz} MT/s` : "—"}
                      </td>
                      <td className="tabular-nums py-2 text-right font-medium text-[var(--text-primary)]">
                        {formatBytes(m.capacity_bytes, settings.storage_unit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[12px] text-[var(--text-secondary)]">
              SMBIOS memory module details are unavailable in this environment.
            </p>
          )}
        </LiquidSurface>

        <LiquidSurface className="p-4">
          <h2 className="mb-2.5 text-[13px] font-semibold text-[var(--text-primary)]">
            Top Memory Consumers
          </h2>
          {topProcs.length > 0 ? (
            <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
              {topProcs.map((p) => (
                <div key={p.pid} className="flex items-center justify-between py-1.5">
                  <div className="min-w-0">
                    <span className="font-medium text-[var(--text-primary)]">{p.name}</span>
                    <span className="ml-2 tabular-nums text-[11px] text-[var(--text-secondary)]">PID {p.pid}</span>
                  </div>
                  <span className="tabular-nums font-medium text-[#AF52DE]">
                    {formatBytes(p.memory_bytes, settings.storage_unit)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[12px] text-[var(--text-secondary)]">
              Per-process memory breakdown requires the native Windows app.
            </p>
          )}
        </LiquidSurface>
      </div>
    </div>
  );
}
