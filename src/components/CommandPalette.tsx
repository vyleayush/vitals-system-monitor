import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Bell,
  Cpu,
  Gauge,
  HardDrive,
  History,
  Info,
  Layers,
  MemoryStick,
  Network,
  Play,
  Power,
  Search,
  Server,
  Settings,
  Square,
  Thermometer,
  Monitor,
} from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import { formatTemp } from "@/lib/format";
import type { NavRoute, ProcessRow } from "@/lib/types";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface } from "./LiquidGlass";

interface CommandItem {
  id: string;
  group: "Pages" | "Sensors" | "Storage" | "Processes" | "Commands";
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

export function CommandPalette() {
  const open = useMonitorStore((s) => s.commandPaletteOpen);
  const setOpen = useMonitorStore((s) => s.setCommandPaletteOpen);
  const setRoute = useMonitorStore((s) => s.setRoute);
  const latestTick = useMonitorStore((s) => s.latestTick);
  const inventory = useMonitorStore((s) => s.inventory);
  const tempUnit = useMonitorStore((s) => s.settings.temp_unit);
  const isRecording = useMonitorStore((s) => s.isRecording);
  const setRecordingState = useMonitorStore((s) => s.setRecordingState);

  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [processes, setProcesses] = useState<ProcessRow[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!useMonitorStore.getState().commandPaletteOpen);
      } else if (e.key === "Escape" && useMonitorStore.getState().commandPaletteOpen) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setOpen]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIdx(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
    if (isTauriRuntime()) {
      backend.getProcesses().then((rows) => setProcesses(rows.slice(0, 60))).catch(() => {});
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const go = (r: NavRoute) => () => {
      setRoute(r);
      setOpen(false);
    };

    const pages: CommandItem[] = [
      { id: "p-overview", group: "Pages", title: "Overview", subtitle: "Unified live telemetry workspace", icon: <Activity className="h-4 w-4" />, onSelect: go("overview") },
      { id: "p-cpu", group: "Pages", title: "CPU", subtitle: "Hybrid cores, frequencies, caches", icon: <Cpu className="h-4 w-4" />, onSelect: go("cpu") },
      { id: "p-gpu", group: "Pages", title: "GPU", subtitle: "NVML / DXGI engines, VRAM, clocks", icon: <Monitor className="h-4 w-4" />, onSelect: go("gpu") },
      { id: "p-mem", group: "Pages", title: "Memory", subtitle: "RAM, commit, pools, SMBIOS DIMMs", icon: <MemoryStick className="h-4 w-4" />, onSelect: go("memory") },
      { id: "p-stor", group: "Pages", title: "Storage & Analyser", subtitle: "Drives, SMART, treemap & duplicates", icon: <HardDrive className="h-4 w-4" />, onSelect: go("storage") },
      { id: "p-net", group: "Pages", title: "Network", subtitle: "Adapters, TCP/UDP, ping & traceroute", icon: <Network className="h-4 w-4" />, onSelect: go("network") },
      { id: "p-temp", group: "Pages", title: "Temperatures & Sensors", subtitle: "Thermal groups, min/max/avg, limits", icon: <Thermometer className="h-4 w-4" />, onSelect: go("temperatures") },
      { id: "p-proc", group: "Pages", title: "Processes", subtitle: "Process tree, inspector, priority & affinity", icon: <Layers className="h-4 w-4" />, onSelect: go("processes") },
      { id: "p-start", group: "Pages", title: "Startup Applications", subtitle: "Windows Run entries & StartupApproved", icon: <Power className="h-4 w-4" />, onSelect: go("startup") },
      { id: "p-svc", group: "Pages", title: "Services", subtitle: "Windows Service Control Manager", icon: <Server className="h-4 w-4" />, onSelect: go("services") },
      { id: "p-hw", group: "Pages", title: "Hardware Information", subtitle: "Full system inventory & redacted export", icon: <Info className="h-4 w-4" />, onSelect: go("hardware") },
      { id: "p-bench", group: "Pages", title: "Benchmarks", subtitle: "CPU, Memory & Disk Rust workloads", icon: <Gauge className="h-4 w-4" />, onSelect: go("benchmarks") },
      { id: "p-hist", group: "Pages", title: "Performance History", subtitle: "SQLite session recordings & CSV export", icon: <History className="h-4 w-4" />, onSelect: go("history") },
      { id: "p-alerts", group: "Pages", title: "Alerts", subtitle: "Hardware thresholds & notifications", icon: <Bell className="h-4 w-4" />, onSelect: go("alerts") },
      { id: "p-set", group: "Pages", title: "Settings", subtitle: "Theme, Liquid Glass, sampling & tray", icon: <Settings className="h-4 w-4" />, onSelect: go("settings") },
    ];

    const commands: CommandItem[] = [
      {
        id: "cmd-rec",
        group: "Commands",
        title: isRecording ? "Stop Performance Recording" : "Start Performance Recording",
        subtitle: "Record timestamped metrics to local SQLite",
        icon: isRecording ? <Square className="h-4 w-4 text-[#FF453A]" /> : <Play className="h-4 w-4 text-[#30D158]" />,
        onSelect: async () => {
          setOpen(false);
          if (!isTauriRuntime()) return;
          if (isRecording) {
            await backend.stopRecording();
            setRecordingState(false, null);
          } else {
            const s = await backend.startRecording("", ["cpu", "gpu", "ram", "disk", "net"]);
            setRecordingState(true, s.id);
          }
        },
      },
      {
        id: "cmd-mini",
        group: "Commands",
        title: "Toggle Compact Mini Monitor",
        subtitle: "Floating always-on-top telemetry window",
        icon: <Monitor className="h-4 w-4" />,
        onSelect: async () => {
          setOpen(false);
          await backend.toggleMiniMonitor();
        },
      },
    ];

    const sensors: CommandItem[] = (latestTick?.sensors ?? []).map((s) => ({
      id: `sen-${s.sensor_id}`,
      group: "Sensors",
      title: `${s.hardware_group} · ${s.label}`,
      subtitle:
        s.value !== null
          ? `${s.unit === "°C" ? formatTemp(s.value, tempUnit) : `${s.value.toFixed(1)} ${s.unit}`} (${s.source})`
          : `Unavailable (${s.source})`,
      icon: <Thermometer className="h-4 w-4" />,
      onSelect: go("temperatures"),
    }));

    const drives: CommandItem[] = (inventory?.storage ?? []).map((d) => ({
      id: `drv-${d.id}`,
      group: "Storage",
      title: d.model,
      subtitle: `${d.drive_type} · ${d.interface_type} · ${d.smart_health_status}`,
      icon: <HardDrive className="h-4 w-4" />,
      onSelect: go("storage"),
    }));

    const procItems: CommandItem[] = processes.map((p) => ({
      id: `proc-${p.pid}`,
      group: "Processes",
      title: p.name,
      subtitle: `PID ${p.pid} · ${p.cpu_pct.toFixed(1)}% CPU · ${(p.memory_bytes / (1024 * 1024)).toFixed(0)} MiB`,
      icon: <Layers className="h-4 w-4" />,
      onSelect: go("processes"),
    }));

    return [...commands, ...pages, ...drives, ...sensors, ...procItems];
  }, [latestTick, inventory, processes, tempUnit, isRecording, setOpen, setRoute, setRecordingState]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items
      .filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          it.subtitle.toLowerCase().includes(q) ||
          it.group.toLowerCase().includes(q),
      )
      .slice(0, 24);
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-20 backdrop-blur-[2px]"
      onClick={() => setOpen(false)}
    >
      <div className="w-full max-w-xl px-4" onClick={(e) => e.stopPropagation()}>
        <LiquidSurface refract elevated className="overflow-hidden rounded-2xl shadow-2xl">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
            <Search className="h-4 w-4 text-[var(--text-secondary)]" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSelectedIdx((i) => Math.max(0, i - 1));
                } else if (e.key === "Enter" && filtered[selectedIdx]) {
                  e.preventDefault();
                  filtered[selectedIdx]!.onSelect();
                }
              }}
              placeholder="Search pages, processes, hardware sensors, drives, commands..."
              className="w-full bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
            />
            <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
              ESC
            </kbd>
          </div>

          <div className="max-h-96 overflow-y-auto p-2">
            {filtered.length === 0 ? (
              <div className="py-8 text-center text-[12px] text-[var(--text-secondary)]">
                No matching pages, processes, or sensors.
              </div>
            ) : (
              filtered.map((item, idx) => {
                const active = idx === selectedIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={item.onSelect}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                      active ? "bg-[var(--accent)]/15 text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:bg-white/5"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={active ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"}>
                        {item.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {item.title}
                        </div>
                        <div className="truncate text-[11px] text-[var(--text-secondary)]">
                          {item.subtitle}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                      {item.group}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </LiquidSurface>
      </div>
    </div>
  );
}
