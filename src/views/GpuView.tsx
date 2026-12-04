import { motion } from "motion/react";
import { ArrowLeft } from "lucide-react";
import { formatBytes, formatPct, formatTemp } from "@/lib/format";
import { SPRING_PANEL } from "@/lib/motion";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface, Select } from "@/components/LiquidGlass";
import { LiveChart } from "@/components/LiveChart";

export function GpuView() {
  const tick = useMonitorStore((s) => s.latestTick);
  const series = useMonitorStore((s) => s.series);
  const settings = useMonitorStore((s) => s.settings);
  const selectedIdx = useMonitorStore((s) => s.selectedGpuIndex);
  const setSelectedIdx = useMonitorStore((s) => s.setSelectedGpuIndex);
  const setRoute = useMonitorStore((s) => s.setRoute);

  const gpus = tick?.gpus ?? [];
  const gpu = gpus[selectedIdx] ?? gpus[0];

  return (
    <div className="space-y-4">
      <motion.div layoutId="panel-gpu" transition={SPRING_PANEL}>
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
                {gpu?.name ?? "Graphics Processor"}
              </h1>
              <p className="text-[12px] text-[var(--text-secondary)]">
                {gpu
                  ? `${gpu.vendor} · ${gpu.is_integrated ? "Integrated" : "Dedicated"} · Driver ${gpu.driver_version} · Source: ${gpu.source}`
                  : "No GPU sensor provider available"}
              </p>
            </div>
          </div>

          {gpus.length > 1 && (
            <Select
              size="sm"
              value={String(selectedIdx)}
              onValueChange={(v) => setSelectedIdx(Number(v))}
              items={gpus.map((g, idx) => ({ value: String(idx), label: `${g.name} (${g.source})` }))}
            />
          )}
        </div>
      </motion.div>

      <LiquidSurface tint="gpu" className="grid grid-cols-2 divide-y divide-[var(--border-subtle)] sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">GPU Core</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[#30D158]">
            {gpu?.utilization_pct !== null && gpu?.utilization_pct !== undefined ? formatPct(gpu.utilization_pct) : "Unavailable"}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            {gpu?.core_clock_mhz ? `${gpu.core_clock_mhz} MHz` : "Clock Unavailable"}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Dedicated VRAM</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[var(--text-primary)]">
            {formatBytes(gpu?.vram_used_bytes, settings.storage_unit)}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            of {formatBytes(gpu?.vram_total_bytes, settings.storage_unit)}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">GPU Temperature</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[var(--text-primary)]">
            {formatTemp(gpu?.temp_c, settings.temp_unit)}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            Hotspot: {formatTemp(gpu?.hotspot_temp_c, settings.temp_unit)}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Board Power</div>
          <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[var(--text-primary)]">
            {gpu?.power_w !== null && gpu?.power_w !== undefined ? `${gpu.power_w.toFixed(1)} W` : "Unavailable"}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            Limit: {gpu?.power_limit_w ? `${gpu.power_limit_w.toFixed(0)} W` : "—"}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Fan & Memory Clock</div>
          <div className="tabular-nums mt-0.5 text-[16px] font-semibold text-[var(--text-primary)]">
            {gpu?.fan_pct !== null && gpu?.fan_pct !== undefined ? `${gpu.fan_pct}%` : "Unavailable"}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            VRAM: {gpu?.mem_clock_mhz ? `${gpu.mem_clock_mhz} MHz` : "—"}
          </div>
        </div>

        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[var(--text-secondary)]">PCIe & P-State</div>
          <div className="tabular-nums mt-0.5 text-[16px] font-semibold text-[var(--text-primary)]">
            {gpu?.pcie_gen && gpu?.pcie_width ? `Gen${gpu.pcie_gen} ×${gpu.pcie_width}` : "Unavailable"}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">
            {gpu?.pstate ?? "State N/A"}
          </div>
        </div>
      </LiquidSurface>

      {/* Engine breakdown */}
      <LiquidSurface className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-5">
        {[
          { label: "3D Graphics", val: gpu?.graphics_pct },
          { label: "Compute / CUDA", val: gpu?.compute_pct },
          { label: "Video Encode", val: gpu?.encoder_pct },
          { label: "Video Decode", val: gpu?.decoder_pct },
          { label: "Shared Memory", val: null, text: formatBytes(gpu?.shared_used_bytes, settings.storage_unit) },
        ].map((eng) => (
          <div key={eng.label} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-2">
            <div className="text-[11px] text-[var(--text-secondary)]">{eng.label}</div>
            <div className="tabular-nums mt-1 text-[16px] font-semibold text-[var(--text-primary)]">
              {eng.text ?? (eng.val !== null && eng.val !== undefined ? formatPct(eng.val) : "Unavailable")}
            </div>
          </div>
        ))}
      </LiquidSurface>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <LiquidSurface refract className="p-4">
          <LiveChart
            chartKey="gpu-util-temp"
            title="GPU Utilization & Core Temp"
            unit=""
            timestamps={series.timestamps}
            series={[
              { label: "Utilization %", color: "#30D158", data: series.gpu, fillAlpha: 0.14 },
              { label: "Temp °C", color: "#FF453A", data: series.gpuTemp },
            ]}
            height={190}
            minY={0}
            maxY={100}
          />
        </LiquidSurface>

        <LiquidSurface refract className="p-4">
          <LiveChart
            chartKey="gpu-clk-pwr"
            title="Core Clock (MHz) & Power (W)"
            unit=""
            timestamps={series.timestamps}
            series={[
              { label: "Clock MHz", color: "#0A84FF", data: series.gpuClock },
              { label: "Power W", color: "#FF9F0A", data: series.gpuPower },
            ]}
            height={190}
          />
        </LiquidSurface>
      </div>

      {gpu && (
        <LiquidSurface className="flex flex-wrap items-center justify-between gap-2 p-3.5 text-[12px]">
          <div>
            <span className="text-[var(--text-secondary)]">Thermal / Power Throttle Status: </span>
            <span className="font-medium text-[var(--text-primary)]">
              {gpu.throttle_reasons.length > 0 ? gpu.throttle_reasons.join(", ") : "None / Normal"}
            </span>
          </div>
          <div className="flex gap-1.5">
            {gpu.supported_apis.map((api) => (
              <span key={api} className="rounded border border-[var(--border-subtle)] bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                {api}
              </span>
            ))}
          </div>
        </LiquidSurface>
      )}
    </div>
  );
}
