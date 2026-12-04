import { useEffect, useState } from "react";
import { Download, Play, Square, Trash2 } from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import type { HistoricalSample, RecordingSession } from "@/lib/types";
import { useMonitorStore } from "@/store/useMonitorStore";
import { Button, LiquidSurface } from "@/components/LiquidGlass";
import { LiveChart } from "@/components/LiveChart";

export function HistoryView() {
  const isRecording = useMonitorStore((s) => s.isRecording);
  const setRecordingState = useMonitorStore((s) => s.setRecordingState);

  const [sessions, setSessions] = useState<RecordingSession[]>([]);
  const [selected, setSelected] = useState<RecordingSession | null>(null);
  const [samples, setSamples] = useState<HistoricalSample[]>([]);
  const [sessionName, setSessionName] = useState("");

  const load = async () => {
    if (!isTauriRuntime()) return;
    backend.listRecordings().then(setSessions).catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const handleToggle = async () => {
    if (!isTauriRuntime()) return;
    if (isRecording) {
      await backend.stopRecording();
      setRecordingState(false, null);
      load();
    } else {
      const s = await backend.startRecording(sessionName, ["cpu", "gpu", "ram", "disk", "net"]);
      setRecordingState(true, s.id);
      setSessionName("");
      load();
    }
  };

  const inspectSession = async (s: RecordingSession) => {
    setSelected(s);
    const data = await backend.getRecordingSamples(s.id);
    setSamples(data);
  };

  const handleExportCsv = async (id: string) => {
    const csv = await backend.exportRecordingCsv(id);
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const summary = samples.length
    ? {
        cpuAvg: samples.reduce((a, b) => a + b.cpu_pct, 0) / samples.length,
        cpuMax: Math.max(...samples.map((s) => s.cpu_pct)),
        ramAvg: samples.reduce((a, b) => a + b.ram_pct, 0) / samples.length,
      }
    : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            Performance History & Recording
          </h1>
          <p className="text-[12px] text-[var(--text-secondary)]">
            SQLite WAL-persisted telemetry sessions with bounded retention and CSV/JSON export
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            value={sessionName}
            onChange={(e) => setSessionName(e.target.value)}
            placeholder="Session name (optional)"
            className="h-8 w-48 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 text-[12px]"
          />
          <Button
            size="sm"
            variant={isRecording ? "glass" : "filled"}
            destructive={isRecording}
            disabled={!isTauriRuntime()}
            icon={isRecording ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            onClick={handleToggle}
          >
            {isRecording ? "Stop Recording" : "Start Recording"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[320px_1fr]">
        <LiquidSurface className="p-3">
          <h2 className="mb-2 text-[12px] font-semibold text-[var(--text-secondary)]">
            Recorded Sessions ({sessions.length})
          </h2>
          {sessions.length === 0 ? (
            <p className="p-2 text-[12px] text-[var(--text-secondary)]">
              {isTauriRuntime() ? "No recorded sessions yet." : "SQLite history requires the native desktop app."}
            </p>
          ) : (
            <div className="space-y-1.5">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => inspectSession(s)}
                  className={`cursor-pointer rounded-lg border p-2.5 text-[12px] transition-colors ${
                    selected?.id === s.id
                      ? "border-[var(--accent)]/50 bg-[var(--accent)]/10"
                      : "border-[var(--border-subtle)] bg-[var(--surface)] hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[var(--text-primary)]">{s.name}</span>
                    <button
                      type="button"
                      aria-label="Delete session"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await backend.deleteRecording(s.id);
                        if (selected?.id === s.id) {
                          setSelected(null);
                          setSamples([]);
                        }
                        load();
                      }}
                      className="text-[var(--text-secondary)] hover:text-[#FF453A]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="tabular-nums mt-1 text-[11px] text-[var(--text-secondary)]">
                    {new Date(s.started_at_ms).toLocaleString()} · {s.sample_count} samples
                  </div>
                </div>
              ))}
            </div>
          )}
        </LiquidSurface>

        <LiquidSurface className="p-4">
          {selected ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[14px] font-semibold">{selected.name}</h2>
                  {summary && (
                    <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                      CPU Avg {summary.cpuAvg.toFixed(1)}% · CPU Peak {summary.cpuMax.toFixed(1)}% · RAM Avg{" "}
                      {summary.ramAvg.toFixed(1)}%
                    </div>
                  )}
                </div>
                <Button
                  size="sm"
                  icon={<Download className="h-3.5 w-3.5" />}
                  onClick={() => handleExportCsv(selected.id)}
                >
                  Export CSV
                </Button>
              </div>

              <LiveChart
                chartKey={`hist-${selected.id}`}
                title="Recorded Session Timeline"
                unit="%"
                timestamps={samples.map((s) => s.timestamp_ms / 1000)}
                series={[
                  { label: "CPU", color: "#0A84FF", data: samples.map((s) => s.cpu_pct) },
                  { label: "GPU", color: "#30D158", data: samples.map((s) => s.gpu_pct) },
                  { label: "RAM", color: "#AF52DE", data: samples.map((s) => s.ram_pct) },
                ]}
                height={240}
                timeframeSecs={86400}
                minY={0}
                maxY={100}
              />
            </div>
          ) : (
            <div className="py-12 text-center text-[12px] text-[var(--text-secondary)]">
              Select a recorded session on the left to inspect its timeline and export metrics.
            </div>
          )}
        </LiquidSurface>
      </div>
    </div>
  );
}
