import { useState } from "react";
import { motion } from "motion/react";
import { ArrowUpRight, BatteryCharging, Cpu, HardDrive, MemoryStick, Monitor, Network, SlidersHorizontal } from "lucide-react";
import { formatBytes, formatFreqMhz, formatNetRate, formatPct, formatRate, formatTemp, formatUptime } from "@/lib/format";
import { SPRING_PANEL } from "@/lib/motion";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface } from "@/components/LiquidGlass";
import { LiveChart } from "@/components/LiveChart";

export function OverviewView() {
  const tick = useMonitorStore((s) => s.latestTick);
  const inv = useMonitorStore((s) => s.inventory);
  const series = useMonitorStore((s) => s.series);
  const settings = useMonitorStore((s) => s.settings);
  const setRoute = useMonitorStore((s) => s.setRoute);

  const [overlays, setOverlays] = useState<{ cpu: boolean; gpu: boolean; ram: boolean }>({
    cpu: true,
    gpu: true,
    ram: true,
  });
  const [compactPanels, setCompactPanels] = useState(false);

  const gpu = tick?.gpus[0];
  const diskRead = tick?.disks_io.reduce((a, d) => a + d.read_bps, 0) ?? 0;
  const diskWrite = tick?.disks_io.reduce((a, d) => a + d.write_bps, 0) ?? 0;
  const netRx = tick?.networks_io.reduce((a, n) => a + n.rx_bps, 0) ?? 0;
  const netTx = tick?.networks_io.reduce((a, n) => a + n.tx_bps, 0) ?? 0;

  const chartSeries = [
    overlays.cpu && { label: "CPU", color: "#0A84FF", data: series.cpu, fillAlpha: 0.12 },
    overlays.gpu && { label: "GPU", color: "#30D158", data: series.gpu, fillAlpha: 0.08 },
    overlays.ram && { label: "Memory", color: "#AF52DE", data: series.ram, fillAlpha: 0.06 },
  ].filter(Boolean) as { label: string; color: string; data: number[]; fillAlpha?: number }[];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            System Overview
          </h1>
          <p className="text-[12px] text-[var(--text-secondary)]">
            {inv ? `${inv.cpu.name} · ${inv.os.hostname}` : "Initializing hardware telemetry..."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCompactPanels((v) => !v)}
            className="vitals-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {compactPanels ? "Standard Grid" : "Dense Grid"}
          </button>
        </div>
      </div>

      {/* Unified divided telemetry strip (no generic oversized cards) */}
      <LiquidSurface className="grid grid-cols-2 divide-y divide-[var(--border-subtle)] sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">CPU Load</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[#0A84FF]">
            {formatPct(tick?.cpu.total_utilization_pct)}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            {formatFreqMhz(tick?.cpu.avg_freq_mhz)} · {formatTemp(tick?.cpu.package_temp_c, settings.temp_unit)}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">GPU Load</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[#30D158]">
            {gpu?.utilization_pct !== null && gpu?.utilization_pct !== undefined ? formatPct(gpu.utilization_pct) : "—"}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            {gpu?.temp_c !== null && gpu?.temp_c !== undefined ? formatTemp(gpu.temp_c, settings.temp_unit) : "No temp"} ·{" "}
            {gpu?.power_w !== null && gpu?.power_w !== undefined ? `${gpu.power_w.toFixed(0)} W` : "—"}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Memory</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[#AF52DE]">
            {formatPct(tick?.memory.utilization_pct)}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            {formatBytes(tick?.memory.used_bytes, settings.storage_unit)} / {formatBytes(tick?.memory.total_bytes, settings.storage_unit)}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">VRAM</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[var(--text-primary)]">
            {gpu?.vram_used_bytes && gpu?.vram_total_bytes
              ? formatPct((gpu.vram_used_bytes / gpu.vram_total_bytes) * 100)
              : "—"}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            {formatBytes(gpu?.vram_used_bytes, settings.storage_unit)} / {formatBytes(gpu?.vram_total_bytes, settings.storage_unit)}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Storage I/O</div>
          <div className="tabular-nums mt-0.5 text-[14px] font-semibold text-[#FF9F0A]">
            R {formatRate(diskRead, settings.storage_unit)}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            W {formatRate(diskWrite, settings.storage_unit)}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Network & System</div>
          <div className="tabular-nums mt-0.5 text-[14px] font-semibold text-[#64D2FF]">
            ↓ {formatNetRate(netRx)}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            ↑ {formatNetRate(netTx)} · {tick ? formatUptime(tick.uptime_secs) : "—"}
          </div>
        </div>
      </LiquidSurface>

      {/* Dominant Live Telemetry Graph */}
      <LiquidSurface refract className="p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {(["cpu", "gpu", "ram"] as const).map((k) => {
              const active = overlays[k];
              const color = k === "cpu" ? "#0A84FF" : k === "gpu" ? "#30D158" : "#AF52DE";
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setOverlays((prev) => ({ ...prev, [k]: !prev[k] }))}
                  className={`vitals-press inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    active
                      ? "border-[var(--border-strong)] bg-[var(--elevated)] text-[var(--text-primary)]"
                      : "border-transparent text-[var(--text-secondary)] opacity-60 hover:opacity-100"
                  }`}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                  {k.toUpperCase()}
                </button>
              );
            })}
          </div>

          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            {tick ? `${tick.process_count} processes · ${tick.thread_count} threads` : ""}
          </div>
        </div>

        <LiveChart
          chartKey="overview-main"
          title="Aggregate Utilization"
          unit="%"
          timestamps={series.timestamps}
          series={chartSeries.length > 0 ? chartSeries : [{ label: "CPU", color: "#0A84FF", data: series.cpu }]}
          height={compactPanels ? 190 : 240}
          minY={0}
          maxY={100}
        />
      </LiquidSurface>

      {/* Shared-element drilldown hardware panels */}
      <div className={`grid gap-3 ${compactPanels ? "grid-cols-1 md:grid-cols-3 xl:grid-cols-5" : "grid-cols-1 md:grid-cols-2 xl:grid-cols-3"}`}>
        <motion.button
          type="button"
          layoutId="panel-cpu"
          transition={SPRING_PANEL}
          onClick={() => setRoute("cpu")}
          className="vitals-press text-left"
        >
          <LiquidSurface tint="cpu" interactive className="h-full p-3.5 hover:border-[#0A84FF]/40">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <Cpu className="h-4 w-4 text-[#0A84FF]" /> Processor
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            </div>
            <div className="mt-2 truncate text-[13px] font-semibold text-[var(--text-primary)]">
              {inv?.cpu.name ?? "Detecting CPU..."}
            </div>
            <div className="tabular-nums mt-1 text-[12px] text-[var(--text-secondary)]">
              {inv ? `${inv.cpu.physical_cores}C / ${inv.cpu.logical_processors}T` : "—"}
              {inv && inv.cpu.e_core_count > 0 ? ` (${inv.cpu.p_core_count}P + ${inv.cpu.e_core_count}E)` : ""}
            </div>
          </LiquidSurface>
        </motion.button>

        <motion.button
          type="button"
          layoutId="panel-gpu"
          transition={SPRING_PANEL}
          onClick={() => setRoute("gpu")}
          className="vitals-press text-left"
        >
          <LiquidSurface tint="gpu" interactive className="h-full p-3.5 hover:border-[#30D158]/40">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <Monitor className="h-4 w-4 text-[#30D158]" /> Graphics
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            </div>
            <div className="mt-2 truncate text-[13px] font-semibold text-[var(--text-primary)]">
              {gpu?.name ?? "No GPU Detected"}
            </div>
            <div className="tabular-nums mt-1 text-[12px] text-[var(--text-secondary)]">
              {gpu ? `${gpu.source} · ${gpu.core_clock_mhz ? `${gpu.core_clock_mhz} MHz` : "Clock N/A"}` : "—"}
            </div>
          </LiquidSurface>
        </motion.button>

        <motion.button
          type="button"
          layoutId="panel-memory"
          transition={SPRING_PANEL}
          onClick={() => setRoute("memory")}
          className="vitals-press text-left"
        >
          <LiquidSurface tint="memory" interactive className="h-full p-3.5 hover:border-[#AF52DE]/40">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <MemoryStick className="h-4 w-4 text-[#AF52DE]" /> Memory
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            </div>
            <div className="tabular-nums mt-2 text-[13px] font-semibold text-[var(--text-primary)]">
              {formatBytes(tick?.memory.total_bytes, settings.storage_unit)} Installed
            </div>
            <div className="tabular-nums mt-1 text-[12px] text-[var(--text-secondary)]">
              Committed: {formatBytes(tick?.memory.committed_bytes, settings.storage_unit)} /{" "}
              {formatBytes(tick?.memory.commit_limit_bytes, settings.storage_unit)}
            </div>
          </LiquidSurface>
        </motion.button>

        <motion.button
          type="button"
          layoutId="panel-storage"
          transition={SPRING_PANEL}
          onClick={() => setRoute("storage")}
          className="vitals-press text-left"
        >
          <LiquidSurface tint="storage" interactive className="h-full p-3.5 hover:border-[#FF9F0A]/40">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <HardDrive className="h-4 w-4 text-[#FF9F0A]" /> Storage
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            </div>
            <div className="mt-2 truncate text-[13px] font-semibold text-[var(--text-primary)]">
              {inv?.storage[0]?.model ?? `${tick?.disks_io.length ?? 0} Active Drives`}
            </div>
            <div className="tabular-nums mt-1 text-[12px] text-[var(--text-secondary)]">
              {inv?.storage.length ?? 0} physical · SMART {inv?.storage[0]?.smart_health_status ?? "—"}
            </div>
          </LiquidSurface>
        </motion.button>

        <motion.button
          type="button"
          layoutId="panel-network"
          transition={SPRING_PANEL}
          onClick={() => setRoute("network")}
          className="vitals-press text-left"
        >
          <LiquidSurface tint="network" interactive className="h-full p-3.5 hover:border-[#64D2FF]/40">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <Network className="h-4 w-4 text-[#64D2FF]" /> Network
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            </div>
            <div className="mt-2 truncate text-[13px] font-semibold text-[var(--text-primary)]">
              {tick?.networks_io[0]?.name ?? "Network Interfaces"}
            </div>
            <div className="tabular-nums mt-1 text-[12px] text-[var(--text-secondary)]">
              ↓ {formatNetRate(netRx)} · ↑ {formatNetRate(netTx)}
            </div>
          </LiquidSurface>
        </motion.button>
      </div>

      {/* Power/Battery + Gaming Frame Monitor + Self-Monitoring Strip */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <LiquidSurface className="p-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
              Vitals Self-Monitoring & Providers
            </h2>
            <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
              PID {tick?.self_stats.pid ?? "—"} · {tick?.self_stats.sample_duration_ms ?? 0} ms/tick
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2 border-y border-[var(--border-subtle)] py-2 text-[12px]">
            <div>
              <div className="text-[11px] text-[var(--text-secondary)]">App CPU</div>
              <div className="tabular-nums font-medium">{formatPct(tick?.self_stats.cpu_pct, 2)}</div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-secondary)]">Private RAM</div>
              <div className="tabular-nums font-medium">{formatBytes(tick?.self_stats.private_bytes, settings.storage_unit)}</div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-secondary)]">OS Handles</div>
              <div className="tabular-nums font-medium">{tick?.self_stats.handle_count ?? "—"}</div>
            </div>
          </div>
          <div className="mt-2 space-y-1">
            {(tick?.self_stats.active_providers ?? []).map((p) => (
              <div key={p.name} className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--text-primary)]">{p.name}</span>
                <span className={p.status === "ok" ? "text-[#30D158]" : "text-[#FF9F0A]"}>{p.detail}</span>
              </div>
            ))}
          </div>
        </LiquidSurface>

        <LiquidSurface className="p-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
              Power, Battery & Gaming Telemetry
            </h2>
            {tick?.battery && <BatteryCharging className="h-4 w-4 text-[#30D158]" />}
          </div>
          <div className="mt-2 space-y-2 text-[12px]">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
              <span className="text-[var(--text-secondary)]">Power Source</span>
              <span className="tabular-nums font-medium text-[var(--text-primary)]">
                {tick?.battery
                  ? `${tick.battery.status} (${tick.battery.charge_pct ?? "—"}%)`
                  : "AC Desktop Supply (No System Battery)"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Gaming Frame Timing (ETW / PresentMon)</span>
              <span className="text-[11px] font-medium text-[#FF9F0A]">
                {tick?.gaming.available ? `${tick.gaming.fps?.toFixed(0)} FPS` : "Unavailable (Non-Elevated)"}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {tick?.gaming.reason ?? "No DLL injection or game hooking is used."}
            </p>
          </div>
        </LiquidSurface>
      </div>
    </div>
  );
}
