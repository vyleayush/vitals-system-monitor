import { useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft } from "lucide-react";
import { formatFreqMhz, formatPct, formatTemp } from "@/lib/format";
import { SPRING_PANEL } from "@/lib/motion";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface, SegmentedControl } from "@/components/LiquidGlass";
import { LiveChart } from "@/components/LiveChart";

export function CpuView() {
  const tick = useMonitorStore((s) => s.latestTick);
  const inv = useMonitorStore((s) => s.inventory);
  const series = useMonitorStore((s) => s.series);
  const settings = useMonitorStore((s) => s.settings);
  const setRoute = useMonitorStore((s) => s.setRoute);
  const [viewMode, setViewMode] = useState<string>("logical");

  const cpu = tick?.cpu;
  const staticCpu = inv?.cpu;
  const topology = staticCpu?.topology ?? [];

  return (
    <div className="space-y-4">
      <motion.div layoutId="panel-cpu" transition={SPRING_PANEL}>
        <div className="flex flex-wrap items-center justify-between gap-3">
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
                {staticCpu?.name ?? "Processor"}
              </h1>
              <p className="text-[12px] text-[var(--text-secondary)]">
                {staticCpu
                  ? `${staticCpu.architecture} · Socket ${staticCpu.socket} · ${staticCpu.physical_cores} Physical / ${staticCpu.logical_processors} Logical`
                  : "Loading topology..."}
              </p>
            </div>
          </div>

          <SegmentedControl
            size="sm"
            value={viewMode}
            onValueChange={setViewMode}
            items={[
              { value: "overall", label: "Overall" },
              { value: "logical", label: "Logical Cores" },
              { value: "physical", label: "P / E Topology" },
              { value: "heatmap", label: "Heatmap" },
            ]}
          />
        </div>
      </motion.div>

      <LiquidSurface tint="cpu" className="grid grid-cols-2 divide-y divide-[var(--border-subtle)] sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Utilization</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[#0A84FF]">
            {formatPct(cpu?.total_utilization_pct)}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Average Clock</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[var(--text-primary)]">
            {formatFreqMhz(cpu?.avg_freq_mhz)}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            Base {formatFreqMhz(staticCpu?.base_clock_mhz)}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Package Temp</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[var(--text-primary)]">
            {formatTemp(cpu?.package_temp_c, settings.temp_unit)}
          </div>
          <div className="truncate text-[10px] text-[var(--text-secondary)]">
            {cpu?.package_temp_source ?? "—"}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Context Switches</div>
          <div className="tabular-nums mt-0.5 text-[16px] font-semibold text-[var(--text-primary)]">
            {cpu?.context_switches_per_sec ? `${Math.round(cpu.context_switches_per_sec).toLocaleString()}/s` : "—"}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Interrupts</div>
          <div className="tabular-nums mt-0.5 text-[16px] font-semibold text-[var(--text-primary)]">
            {cpu?.interrupts_per_sec ? `${Math.round(cpu.interrupts_per_sec).toLocaleString()}/s` : "—"}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">L1 / L2 / L3 Cache</div>
          <div className="tabular-nums mt-0.5 text-[13px] font-semibold text-[var(--text-primary)]">
            {staticCpu
              ? `${(staticCpu.l1_cache_kb / 1024).toFixed(1)}M / ${(staticCpu.l2_cache_kb / 1024).toFixed(0)}M / ${(staticCpu.l3_cache_kb / 1024).toFixed(0)}M`
              : "—"}
          </div>
        </div>
      </LiquidSurface>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <LiquidSurface refract className="p-4">
          <LiveChart
            chartKey="cpu-util"
            title="Total CPU Utilization"
            unit="%"
            timestamps={series.timestamps}
            series={[{ label: "CPU", color: "#0A84FF", data: series.cpu, fillAlpha: 0.14 }]}
            height={190}
            minY={0}
            maxY={100}
          />
        </LiquidSurface>

        <LiquidSurface refract className="p-4">
          <LiveChart
            chartKey="cpu-freq"
            title="Average Clock Frequency"
            unit="MHz"
            timestamps={series.timestamps}
            series={[{ label: "Clock", color: "#64D2FF", data: series.cpuFreq }]}
            height={190}
          />
        </LiquidSurface>
      </div>

      {viewMode === "logical" && (
        <LiquidSurface className="p-4">
          <h2 className="mb-3 text-[13px] font-semibold text-[var(--text-primary)]">
            Logical Processor Utilization ({cpu?.per_core_utilization_pct.length ?? 0} Threads)
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
            {(cpu?.per_core_utilization_pct ?? []).map((usage, i) => {
              const topo = topology.find((t) => t.logical_id === i);
              const freq = cpu?.per_core_freq_mhz[i];
              const isPCore = topo?.core_type === "P-Core";
              return (
                <div
                  key={i}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-2"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-[var(--text-primary)]">
                      CPU {i}
                      {topo && topo.core_type !== "Core" ? ` · ${topo.core_type}` : ""}
                    </span>
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      {usage.toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full transition-[width] duration-150"
                      style={{
                        width: `${Math.min(100, usage)}%`,
                        backgroundColor: isPCore ? "#0A84FF" : "#64D2FF",
                      }}
                    />
                  </div>
                  <div className="tabular-nums mt-1 text-[10px] text-[var(--text-secondary)]">
                    {formatFreqMhz(freq)}
                  </div>
                </div>
              );
            })}
          </div>
        </LiquidSurface>
      )}

      {viewMode === "physical" && (
        <LiquidSurface className="p-4">
          <h2 className="mb-3 text-[13px] font-semibold text-[var(--text-primary)]">
            Hybrid Core Topology (P-Core vs E-Core)
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {Array.from(new Set(topology.map((t) => t.physical_core_id))).map((physId) => {
              const threads = topology.filter((t) => t.physical_core_id === physId);
              const avgUsage =
                threads.reduce((acc, t) => acc + (cpu?.per_core_utilization_pct[t.logical_id] ?? 0), 0) /
                Math.max(1, threads.length);
              const kind = threads[0]?.core_type ?? "Core";
              return (
                <div key={physId} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium">Core {physId}</span>
                    <span className={kind === "P-Core" ? "text-[#0A84FF]" : "text-[#64D2FF]"}>{kind}</span>
                  </div>
                  <div className="tabular-nums mt-1 text-[16px] font-semibold">{avgUsage.toFixed(1)}%</div>
                  <div className="text-[10px] text-[var(--text-secondary)]">
                    Threads: {threads.map((t) => t.logical_id).join(", ")}
                  </div>
                </div>
              );
            })}
          </div>
        </LiquidSurface>
      )}

      {viewMode === "heatmap" && (
        <LiquidSurface className="p-4">
          <h2 className="mb-3 text-[13px] font-semibold text-[var(--text-primary)]">
            Core Activity Heatmap
          </h2>
          <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
            {(cpu?.per_core_utilization_pct ?? []).map((u, idx) => (
              <div
                key={idx}
                className="flex flex-col items-center justify-center rounded-md border border-[var(--border-subtle)] py-3"
                style={{
                  backgroundColor: `rgba(10, 132, 255, ${(0.08 + (u / 100) * 0.72).toFixed(2)})`,
                }}
              >
                <span className="text-[10px] text-[var(--text-secondary)]">T{idx}</span>
                <span className="tabular-nums text-[12px] font-semibold text-[var(--text-primary)]">
                  {u.toFixed(0)}%
                </span>
              </div>
            ))}
          </div>
        </LiquidSurface>
      )}

      {staticCpu && (
        <LiquidSurface className="p-3.5 text-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[var(--text-secondary)]">Virtualization: </span>
              <span className="font-medium text-[var(--text-primary)]">
                {staticCpu.virtualization_enabled === null
                  ? "Unavailable"
                  : staticCpu.virtualization_enabled
                    ? "Enabled"
                    : "Disabled"}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {staticCpu.instruction_sets.map((isa) => (
                <span
                  key={isa}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                >
                  {isa}
                </span>
              ))}
            </div>
          </div>
        </LiquidSurface>
      )}
    </div>
  );
}
