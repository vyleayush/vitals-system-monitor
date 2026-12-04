import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Lock, MousePointer, Unlock, X } from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import { formatNetRate, formatPct, formatTemp } from "@/lib/format";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface } from "./LiquidGlass";

export function MiniMonitor() {
  const tick = useMonitorStore((s) => s.latestTick);
  const series = useMonitorStore((s) => s.series);
  const settings = useMonitorStore((s) => s.settings);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    document.body.classList.add("mini-window");
    return () => document.body.classList.remove("mini-window");
  }, []);

  const gpu = tick?.gpus[0];
  const netRx = tick?.networks_io.reduce((a, b) => a + b.rx_bps, 0) ?? 0;
  const netTx = tick?.networks_io.reduce((a, b) => a + b.tx_bps, 0) ?? 0;

  const metricDefs: Record<string, { label: string; value: string; sub: string; color: string; data: number[] }> = {
    cpu: {
      label: "CPU",
      value: formatPct(tick?.cpu.total_utilization_pct),
      sub: tick?.cpu.package_temp_c ? formatTemp(tick.cpu.package_temp_c, settings.temp_unit) : "Load",
      color: "#0A84FF",
      data: series.cpu.slice(-30),
    },
    gpu: {
      label: "GPU",
      value: gpu?.utilization_pct !== null && gpu?.utilization_pct !== undefined ? formatPct(gpu.utilization_pct) : "—",
      sub: gpu?.temp_c !== null && gpu?.temp_c !== undefined ? formatTemp(gpu.temp_c, settings.temp_unit) : "Core",
      color: "#30D158",
      data: series.gpu.slice(-30),
    },
    ram: {
      label: "RAM",
      value: formatPct(tick?.memory.utilization_pct),
      sub: tick ? `${(tick.memory.used_bytes / 1024 ** 3).toFixed(1)} GiB` : "—",
      color: "#AF52DE",
      data: series.ram.slice(-30),
    },
    net: {
      label: "NET",
      value: formatNetRate(netRx),
      sub: `↑ ${formatNetRate(netTx)}`,
      color: "#64D2FF",
      data: series.netRx.slice(-30),
    },
  };

  const visible = settings.mini_metrics.filter((k) => k in metricDefs);

  return (
    <div className="h-screen w-screen p-1.5" style={{ opacity: settings.mini_opacity }}>
      <LiquidSurface refract elevated className="flex h-full w-full flex-col justify-between rounded-2xl p-2.5">
        <div
          data-tauri-drag-region={isTauriRuntime() && !locked ? true : undefined}
          className="flex items-center justify-between gap-2 pb-1"
        >
          <span className="text-[11px] font-semibold tracking-tight text-[var(--text-primary)]">
            Vitals Mini
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              title={locked ? "Unlock position" : "Lock position"}
              onClick={() => setLocked((v) => !v)}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-white/10 hover:text-[var(--text-primary)]"
            >
              {locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
            </button>
            <button
              type="button"
              title="Enable click-through (restore via System Tray)"
              onClick={() => backend.setMiniClickThrough(true)}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-white/10 hover:text-[var(--text-primary)]"
            >
              <MousePointer className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Close mini monitor"
              onClick={() => {
                if (isTauriRuntime()) getCurrentWindow().hide();
              }}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[#FF453A]/20 hover:text-[#FF453A]"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div
          className={`grid gap-2 ${
            settings.mini_layout === "vertical"
              ? "grid-cols-1"
              : visible.length <= 2
                ? "grid-cols-2"
                : "grid-cols-4"
          }`}
        >
          {visible.map((k) => {
            const m = metricDefs[k]!;
            return (
              <div key={k} className="rounded-lg border border-[var(--border-subtle)] bg-black/20 px-2 py-1.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span style={{ color: m.color }} className="font-semibold">
                    {m.label}
                  </span>
                  <span className="tabular-nums text-[var(--text-secondary)]">{m.sub}</span>
                </div>
                <div className="tabular-nums mt-0.5 text-[14px] font-semibold text-[var(--text-primary)]">
                  {m.value}
                </div>
              </div>
            );
          })}
        </div>
      </LiquidSurface>
    </div>
  );
}
