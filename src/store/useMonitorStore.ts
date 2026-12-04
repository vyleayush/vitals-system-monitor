import { create } from "zustand";
import { backend, buildBrowserCapabilityTick, isTauriRuntime } from "@/lib/backend";
import type {
  ActivityTask,
  AlertEvent,
  AppSettings,
  HardwareInventory,
  NavRoute,
  TelemetryTick,
} from "@/lib/types";

const MAX_HISTORY_SAMPLES = 360;

export interface TimeSeriesBuffer {
  timestamps: number[];
  cpu: number[];
  gpu: number[];
  ram: number[];
  diskRead: number[];
  diskWrite: number[];
  netRx: number[];
  netTx: number[];
  cpuTemp: (number | null)[];
  gpuTemp: (number | null)[];
  gpuClock: (number | null)[];
  gpuPower: (number | null)[];
  cpuFreq: (number | null)[];
}

interface MonitorStore {
  route: NavRoute;
  prevRoute: NavRoute;
  sidebarCollapsed: boolean;
  commandPaletteOpen: boolean;
  fullscreenChartKey: string | null;
  selectedGpuIndex: number;
  isRecording: boolean;
  recordingSessionId: string | null;

  inventory: HardwareInventory | null;
  latestTick: TelemetryTick | null;
  series: TimeSeriesBuffer;
  settings: AppSettings;
  activities: ActivityTask[];
  toastAlerts: AlertEvent[];

  setRoute: (r: NavRoute) => void;
  setSidebarCollapsed: (c: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setFullscreenChartKey: (key: string | null) => void;
  setSelectedGpuIndex: (idx: number) => void;
  pushTick: (tick: TelemetryTick) => void;
  setInventory: (inv: HardwareInventory) => void;
  updateSettings: (next: AppSettings) => Promise<void>;
  setRecordingState: (active: boolean, sessionId: string | null) => void;
  upsertActivity: (task: ActivityTask) => void;
  removeActivity: (id: string) => void;
  dismissToastAlert: (id: string) => void;
  initialize: () => Promise<() => void>;
}

const emptySeries: TimeSeriesBuffer = {
  timestamps: [],
  cpu: [],
  gpu: [],
  ram: [],
  diskRead: [],
  diskWrite: [],
  netRx: [],
  netTx: [],
  cpuTemp: [],
  gpuTemp: [],
  gpuClock: [],
  gpuPower: [],
  cpuFreq: [],
};

function appendBounded<T>(arr: T[], val: T, max = MAX_HISTORY_SAMPLES): T[] {
  const next = arr.length >= max ? arr.slice(arr.length - max + 1) : arr.slice();
  next.push(val);
  return next;
}

function applySettingsToDom(s: AppSettings) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  let effectiveTheme = s.theme;
  if (s.theme === "system") {
    effectiveTheme = window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  root.setAttribute("data-theme", effectiveTheme);
  root.classList.toggle("dark", effectiveTheme === "dark");
  root.setAttribute("data-reduced-transparency", String(s.reduced_transparency));
  root.setAttribute("data-low-perf", String(s.low_performance_mode));
  root.style.setProperty("--glass-blur", `${Math.round(8 + s.glass_intensity * 20)}px`);
}

export const useMonitorStore = create<MonitorStore>((set, get) => ({
  route: "overview",
  prevRoute: "overview",
  sidebarCollapsed: false,
  commandPaletteOpen: false,
  fullscreenChartKey: null,
  selectedGpuIndex: 0,
  isRecording: false,
  recordingSessionId: null,

  inventory: null,
  latestTick: null,
  series: emptySeries,
  settings: {
    theme: "dark",
    glass_intensity: 0.85,
    reduced_transparency: false,
    low_performance_mode: false,
    reduced_motion: false,
    animation_intensity: 1,
    sampling_interval_ms: 1000,
    history_duration_secs: 120,
    temp_unit: "C",
    storage_unit: "IEC",
    minimize_to_tray: true,
    always_on_top: false,
    launch_at_startup: false,
    retention_days: 14,
    desktop_notifications: true,
    mini_metrics: ["cpu", "gpu", "ram", "net"],
    mini_layout: "horizontal",
    mini_opacity: 0.9,
    mini_click_through: false,
  },
  activities: [],
  toastAlerts: [],

  setRoute: (r) =>
    set((s) => (s.route === r ? s : { prevRoute: s.route, route: r })),
  setSidebarCollapsed: (c) => set({ sidebarCollapsed: c }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setFullscreenChartKey: (key) => set({ fullscreenChartKey: key }),
  setSelectedGpuIndex: (idx) => set({ selectedGpuIndex: idx }),
  setRecordingState: (active, sessionId) =>
    set({ isRecording: active, recordingSessionId: sessionId }),

  upsertActivity: (task) =>
    set((s) => {
      const idx = s.activities.findIndex((a) => a.id === task.id);
      if (idx === -1) return { activities: [...s.activities, task] };
      const copy = s.activities.slice();
      copy[idx] = task;
      return { activities: copy };
    }),

  removeActivity: (id) =>
    set((s) => ({ activities: s.activities.filter((a) => a.id !== id) })),

  dismissToastAlert: (id) =>
    set((s) => ({ toastAlerts: s.toastAlerts.filter((a) => a.id !== id) })),

  setInventory: (inv) => set({ inventory: inv }),

  updateSettings: async (next) => {
    applySettingsToDom(next);
    set({ settings: next });
    const saved = await backend.updateSettings(next);
    applySettingsToDom(saved);
    set({ settings: saved });
  },

  pushTick: (tick) =>
    set((s) => {
      const gpu = tick.gpus[s.selectedGpuIndex] ?? tick.gpus[0];
      const diskRead = tick.disks_io.reduce((acc, d) => acc + d.read_bps, 0);
      const diskWrite = tick.disks_io.reduce((acc, d) => acc + d.write_bps, 0);
      const netRx = tick.networks_io.reduce((acc, n) => acc + n.rx_bps, 0);
      const netTx = tick.networks_io.reduce((acc, n) => acc + n.tx_bps, 0);

      const nextSeries: TimeSeriesBuffer = {
        timestamps: appendBounded(s.series.timestamps, tick.timestamp_ms / 1000),
        cpu: appendBounded(s.series.cpu, tick.cpu.total_utilization_pct),
        gpu: appendBounded(s.series.gpu, gpu?.utilization_pct ?? 0),
        ram: appendBounded(s.series.ram, tick.memory.utilization_pct),
        diskRead: appendBounded(s.series.diskRead, diskRead / (1024 * 1024)),
        diskWrite: appendBounded(s.series.diskWrite, diskWrite / (1024 * 1024)),
        netRx: appendBounded(s.series.netRx, (netRx * 8) / 1_000_000),
        netTx: appendBounded(s.series.netTx, (netTx * 8) / 1_000_000),
        cpuTemp: appendBounded(s.series.cpuTemp, tick.cpu.package_temp_c),
        gpuTemp: appendBounded(s.series.gpuTemp, gpu?.temp_c ?? null),
        gpuClock: appendBounded(s.series.gpuClock, gpu?.core_clock_mhz ?? null),
        gpuPower: appendBounded(s.series.gpuPower, gpu?.power_w ?? null),
        cpuFreq: appendBounded(s.series.cpuFreq, tick.cpu.avg_freq_mhz ?? null),
      };

      const nextAlerts =
        tick.recent_alerts.length > 0
          ? [...tick.recent_alerts, ...s.toastAlerts].slice(0, 6)
          : s.toastAlerts;

      return {
        latestTick: tick,
        series: nextSeries,
        toastAlerts: nextAlerts,
      };
    }),

  initialize: async () => {
    const settings = await backend.getSettings();
    applySettingsToDom(settings);
    set({ settings });

    if (isTauriRuntime()) {
      get().upsertActivity({
        id: "hw-detect",
        kind: "hardware",
        title: "Detecting Hardware",
        detail: "Querying SMBIOS, DXGI, NVML, and Windows sensors",
        status: "processing",
        progress: null,
      });
    }

    const [inv, history] = await Promise.all([
      backend.getHardwareInventory().catch(() => null),
      backend.getTelemetryHistory().catch(() => []),
    ]);

    if (inv) set({ inventory: inv });
    if (history.length > 0) {
      for (const h of history) {
        get().pushTick(h);
      }
    } else if (!isTauriRuntime()) {
      get().pushTick(buildBrowserCapabilityTick());
    }

    if (isTauriRuntime()) {
      get().upsertActivity({
        id: "hw-detect",
        kind: "hardware",
        title: "Hardware Ready",
        detail: inv ? `${inv.cpu.name} · ${inv.gpus[0]?.name ?? "Display"}` : "Sensors active",
        status: "success",
        progress: 100,
      });
      window.setTimeout(() => get().removeActivity("hw-detect"), 2200);
    }

    const unlisten = await backend.subscribeTelemetry((tick) => {
      get().pushTick(tick);
    });
    return unlisten;
  },
}));
