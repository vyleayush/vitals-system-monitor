import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { AlertTriangle, Gauge, Play, XCircle } from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import { formatTemp } from "@/lib/format";
import type { BenchmarkResult } from "@/lib/types";
import { useMonitorStore } from "@/store/useMonitorStore";
import { Button, LiquidSurface } from "@/components/LiquidGlass";

const SUITES = [
  {
    id: "cpu_single",
    title: "CPU Single-Thread",
    desc: "80,000-block 4 KB SHA-256 + 64-bit integer dependency chain on 1 thread.",
  },
  {
    id: "cpu_multi",
    title: "CPU Multi-Thread",
    desc: "Rayon parallel 4 KB SHA-256 saturation across all logical processors.",
  },
  {
    id: "memory_bandwidth",
    title: "Memory Bandwidth & Latency",
    desc: "128 MiB sequential read/write passes + 32 MiB strided pointer-chase latency.",
  },
  {
    id: "disk_sequential",
    title: "Disk Sequential & 4K Random",
    desc: "512 MiB sequential write (OS sync flush) + read + 4K random seeks with automatic temp cleanup.",
  },
];

export function BenchmarksView() {
  const settings = useMonitorStore((s) => s.settings);
  const upsertActivity = useMonitorStore((s) => s.upsertActivity);
  const removeActivity = useMonitorStore((s) => s.removeActivity);

  const [history, setHistory] = useState<BenchmarkResult[]>([]);
  const [runningSuite, setRunningSuite] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState("");
  const [tempLimit, setTempLimit] = useState(92);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = async () => {
    if (!isTauriRuntime()) return;
    backend.listBenchmarks().then(setHistory).catch(() => {});
  };

  useEffect(() => {
    loadHistory();
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    listen<{ suite: string; progress: number; status: string }>("benchmark-progress", (ev) => {
      setProgress(ev.payload.progress);
      setStatusText(ev.payload.status);
      upsertActivity({
        id: "bench-run",
        kind: "benchmark",
        title: `Benchmark: ${ev.payload.suite}`,
        detail: ev.payload.status,
        status: "processing",
        progress: ev.payload.progress,
        cancellable: true,
        onCancel: () => backend.cancelBenchmark(),
      });
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => unlisten?.();
  }, [upsertActivity]);

  const handleRun = async (suiteId: string) => {
    if (!isTauriRuntime()) return;
    setRunningSuite(suiteId);
    setProgress(5);
    setStatusText("Starting workload...");
    setError(null);
    try {
      const res = await backend.runBenchmark(suiteId, tempLimit);
      setHistory((prev) => [res, ...prev]);
      upsertActivity({
        id: "bench-run",
        kind: "benchmark",
        title: "Benchmark Complete",
        detail: `${res.score_value} ${res.score_unit}`,
        status: "success",
        progress: 100,
      });
      window.setTimeout(() => removeActivity("bench-run"), 2500);
    } catch (e) {
      setError(String(e));
      removeActivity("bench-run");
    } finally {
      setRunningSuite(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            System Benchmarks
          </h1>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Reproducible Rust workloads measuring actual throughput and latency (no fabricated scores)
          </p>
        </div>

        <div className="flex items-center gap-2 text-[12px]">
          <span className="text-[var(--text-secondary)]">Thermal Safety Abort (°C):</span>
          <input
            type="number"
            min={65}
            max={105}
            value={tempLimit}
            onChange={(e) => setTempLimit(Number(e.target.value))}
            className="h-7 w-16 rounded border border-[var(--border-subtle)] bg-[var(--surface)] px-2 text-right tabular-nums"
          />
        </div>
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-[#FF9F0A]/30 bg-[#FF9F0A]/10 px-3.5 py-2 text-[12px] text-[#FF9F0A]">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>
          Sustained high-load tests stress CPU cores, RAM, and SSD write endurance. Ensure adequate cooling before running multi-thread tests.
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/30 bg-[#FF453A]/10 px-3 py-2 text-[12px] text-[#FF453A]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {SUITES.map((s) => {
          const isRunning = runningSuite === s.id;
          return (
            <LiquidSurface key={s.id} className="flex flex-col justify-between p-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
                    <Gauge className="h-4 w-4 text-[var(--accent)]" />
                    {s.title}
                  </span>
                  {isRunning ? (
                    <Button
                      size="sm"
                      destructive
                      icon={<XCircle className="h-3.5 w-3.5" />}
                      onClick={() => backend.cancelBenchmark()}
                    >
                      Cancel
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="filled"
                      icon={<Play className="h-3.5 w-3.5" />}
                      disabled={runningSuite !== null || !isTauriRuntime()}
                      onClick={() => handleRun(s.id)}
                    >
                      Run
                    </Button>
                  )}
                </div>
                <p className="mt-1.5 text-[12px] text-[var(--text-secondary)]">{s.desc}</p>
              </div>

              {isRunning && (
                <div className="mt-3 space-y-1">
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>{statusText}</span>
                    <span className="tabular-nums">{Math.round(progress)}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-[var(--accent)] transition-[width] duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}
            </LiquidSurface>
          );
        })}
      </div>

      <LiquidSurface className="p-4">
        <h2 className="mb-2.5 text-[13px] font-semibold text-[var(--text-primary)]">
          Recorded Benchmark History ({history.length})
        </h2>
        {history.length === 0 ? (
          <p className="text-[12px] text-[var(--text-secondary)]">
            {isTauriRuntime()
              ? "Run a benchmark suite above to store reproducible results in SQLite."
              : "Native Rust benchmarks require the Windows desktop application."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                  <th className="py-1.5 font-normal">Suite</th>
                  <th className="py-1.5 text-right font-normal">Primary Result</th>
                  <th className="py-1.5 text-right font-normal">Secondary</th>
                  <th className="py-1.5 text-right font-normal">Duration</th>
                  <th className="py-1.5 text-right font-normal">Peak Temp</th>
                  <th className="py-1.5 pl-4 font-normal">Method</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                {history.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2 font-medium text-[var(--text-primary)]">
                      {b.suite} {b.cancelled ? "(Cancelled)" : ""} {b.aborted_for_thermal ? "(Thermal Abort)" : ""}
                    </td>
                    <td className="py-2 text-right font-semibold text-[var(--accent)]">
                      {b.score_value.toLocaleString()} {b.score_unit}
                    </td>
                    <td className="py-2 text-right text-[var(--text-secondary)]">
                      {b.secondary_value !== null ? `${b.secondary_value} ${b.secondary_unit}` : "—"}
                    </td>
                    <td className="py-2 text-right text-[var(--text-secondary)]">
                      {(b.duration_ms / 1000).toFixed(2)}s
                    </td>
                    <td className="py-2 text-right text-[var(--text-secondary)]">
                      {formatTemp(b.peak_temp_c, settings.temp_unit)}
                    </td>
                    <td className="py-2 pl-4 text-[11px] text-[var(--text-secondary)]">
                      {b.method_description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LiquidSurface>
    </div>
  );
}
