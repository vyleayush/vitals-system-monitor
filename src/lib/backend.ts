import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AlertEvent,
  AlertRule,
  AppSettings,
  BenchmarkResult,
  HardwareInventory,
  HistoricalSample,
  NetAdapterDetail,
  PingDiagnosticResult,
  ProcessDetail,
  ProcessRow,
  RecordingSession,
  ServiceEntry,
  StartupEntry,
  StorageScanResult,
  TcpConnectionRow,
  TelemetryTick,
  TracerouteHop,
  UdpEndpointRow,
} from "./types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function detectWebGlRenderer(): { name: string; vendor: string } | null {
  if (typeof document === "undefined") return null;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) return null;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (!ext) return { name: String(gl.getParameter(gl.RENDERER)), vendor: String(gl.getParameter(gl.VENDOR)) };
    return {
      name: String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)),
      vendor: String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)),
    };
  } catch {
    return null;
  }
}

/** Collects ONLY authentic browser-exposed telemetry when deployed as a web showcase on Vercel. Never fabricates hardware readings. */
export function buildBrowserCapabilityTick(): TelemetryTick {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const logical = nav?.hardwareConcurrency ?? 1;
  const devMemGb = (nav as unknown as { deviceMemory?: number } | null)?.deviceMemory ?? null;
  const perfMem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } })?.memory;
  const conn = (nav as unknown as { connection?: { downlink?: number; rtt?: number; effectiveType?: string } } | null)?.connection;
  const gl = detectWebGlRenderer();

  const totalBytes = devMemGb ? devMemGb * 1024 * 1024 * 1024 : 0;
  const usedBytes = perfMem?.usedJSHeapSize ?? 0;

  return {
    timestamp_ms: Date.now(),
    uptime_secs: Math.floor(performance.now() / 1000),
    process_count: 1,
    thread_count: logical,
    cpu: {
      total_utilization_pct: 0,
      per_core_utilization_pct: Array.from({ length: logical }, () => 0),
      per_core_freq_mhz: Array.from({ length: logical }, () => null),
      avg_freq_mhz: null,
      package_temp_c: null,
      package_temp_source: "Unavailable in Web Browser (Requires Native Windows Tauri App)",
      package_power_w: null,
      context_switches_per_sec: null,
      interrupts_per_sec: null,
    },
    gpus: gl
      ? [
          {
            id: "webgl-0",
            index: 0,
            name: gl.name,
            vendor: gl.vendor,
            is_integrated: false,
            driver_version: "WebGL2 Renderer String",
            source: "Browser WebGL2",
            utilization_pct: null,
            graphics_pct: null,
            compute_pct: null,
            encoder_pct: null,
            decoder_pct: null,
            vram_used_bytes: null,
            vram_total_bytes: null,
            shared_used_bytes: null,
            temp_c: null,
            hotspot_temp_c: null,
            memory_temp_c: null,
            core_clock_mhz: null,
            mem_clock_mhz: null,
            power_w: null,
            power_limit_w: null,
            fan_pct: null,
            pcie_gen: null,
            pcie_width: null,
            pstate: null,
            throttle_reasons: [],
            supported_apis: ["WebGL2"],
          },
        ]
      : [],
    memory: {
      total_bytes: totalBytes,
      used_bytes: usedBytes,
      available_bytes: Math.max(0, totalBytes - usedBytes),
      cached_bytes: null,
      committed_bytes: perfMem?.usedJSHeapSize ?? null,
      commit_limit_bytes: perfMem?.jsHeapSizeLimit ?? null,
      paged_pool_bytes: null,
      non_paged_pool_bytes: null,
      compressed_bytes: null,
      swap_total_bytes: 0,
      swap_used_bytes: 0,
      hardware_reserved_bytes: null,
      utilization_pct: totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0,
    },
    disks_io: [],
    networks_io: conn
      ? [
          {
            name: `Browser Connection (${conn.effectiveType ?? "unknown"})`,
            rx_bps: 0,
            tx_bps: 0,
            rx_total_bytes: 0,
            tx_total_bytes: 0,
            link_speed_mbps: conn.downlink ?? null,
            status: nav?.onLine ? "Online" : "Offline",
            adapter_type: "Browser NetworkInformation API",
            signal_pct: null,
          },
        ]
      : [],
    battery: null,
    sensors: [],
    self_stats: {
      pid: 0,
      cpu_pct: 0,
      memory_bytes: perfMem?.usedJSHeapSize ?? 0,
      private_bytes: perfMem?.usedJSHeapSize ?? 0,
      thread_count: 1,
      handle_count: 0,
      sample_duration_ms: 0.4,
      sample_interval_ms: 1000,
      active_providers: [
        {
          name: "Browser Sandbox Mode",
          status: "degraded",
          detail: "Native Rust/Win32/NVML sensors require the Windows desktop installer.",
        },
      ],
    },
    gaming: {
      available: false,
      source: "Windows ETW / PresentMon",
      reason: "Browser sandbox does not expose OS frame timing.",
      fps: null,
      frame_time_ms: null,
      avg_fps: null,
      low_1_pct_fps: null,
      foreground_process: null,
    },
    recent_alerts: [],
  };
}

export function buildBrowserInventory(): HardwareInventory {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const logical = nav?.hardwareConcurrency ?? 1;
  const gl = detectWebGlRenderer();
  const hdr =
    typeof window !== "undefined" &&
    window.matchMedia?.("(dynamic-range: high)").matches;

  return {
    cpu: {
      name: "Exposed only in Native Windows Build",
      vendor: "Browser Sandbox",
      architecture: nav?.platform ?? "Web",
      socket: "Requires Windows Desktop App",
      physical_cores: logical,
      logical_processors: logical,
      p_core_count: 0,
      e_core_count: 0,
      base_clock_mhz: 0,
      max_clock_mhz: null,
      l1_cache_kb: 0,
      l2_cache_kb: 0,
      l3_cache_kb: 0,
      virtualization_enabled: null,
      instruction_sets: [],
      topology: Array.from({ length: logical }, (_, i) => ({
        logical_id: i,
        physical_core_id: i,
        core_type: "Logical Thread (Web API)",
        efficiency_class: 0,
        numa_node: 0,
      })),
    },
    motherboard: {
      manufacturer: "Requires Windows Desktop App",
      model: "WMI Win32_BaseBoard unavailable in browser",
      bios_vendor: "Unavailable",
      bios_version: "Unavailable",
      bios_release_date: "Unavailable",
      chipset: null,
    },
    memory_modules: [],
    memory_total_slots: null,
    gpus: gl
      ? [
          {
            id: "webgl-0",
            index: 0,
            name: gl.name,
            vendor: gl.vendor,
            is_integrated: false,
            driver_version: "WebGL2",
            source: "Browser WebGL2",
            utilization_pct: null,
            graphics_pct: null,
            compute_pct: null,
            encoder_pct: null,
            decoder_pct: null,
            vram_used_bytes: null,
            vram_total_bytes: null,
            shared_used_bytes: null,
            temp_c: null,
            hotspot_temp_c: null,
            memory_temp_c: null,
            core_clock_mhz: null,
            mem_clock_mhz: null,
            power_w: null,
            power_limit_w: null,
            fan_pct: null,
            pcie_gen: null,
            pcie_width: null,
            pstate: null,
            throttle_reasons: [],
            supported_apis: ["WebGL2"],
          },
        ]
      : [],
    storage: [],
    displays:
      typeof screen !== "undefined"
        ? [
            {
              id: "web-screen-0",
              name: "Browser Viewport Display",
              adapter_name: gl?.name ?? "Browser Display",
              width: Math.round(screen.width * (window.devicePixelRatio || 1)),
              height: Math.round(screen.height * (window.devicePixelRatio || 1)),
              refresh_hz: 60,
              hdr_supported: hdr ?? null,
              bits_per_color: screen.colorDepth ?? null,
              is_primary: true,
            },
          ]
        : [],
    os: {
      name: "Web Browser Environment",
      edition: nav?.userAgent ?? "Browser",
      version: "Web Preview",
      build_number: "—",
      architecture: nav?.platform ?? "Web",
      hostname: typeof location !== "undefined" ? location.hostname : "localhost",
      install_date: null,
      uptime_secs: Math.floor(performance.now() / 1000),
      secure_boot: null,
      tpm_present: null,
      tpm_version: null,
      virtualization_status: null,
    },
  };
}

export const backend = {
  isNative: isTauriRuntime,

  async getHardwareInventory(): Promise<HardwareInventory> {
    if (!isTauriRuntime()) return buildBrowserInventory();
    return invoke<HardwareInventory>("get_hardware_inventory");
  },

  async getTelemetryHistory(): Promise<TelemetryTick[]> {
    if (!isTauriRuntime()) return [buildBrowserCapabilityTick()];
    return invoke<TelemetryTick[]>("get_telemetry_history");
  },

  async subscribeTelemetry(cb: (tick: TelemetryTick) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      const id = window.setInterval(() => cb(buildBrowserCapabilityTick()), 1000);
      return () => window.clearInterval(id);
    }
    return listen<TelemetryTick>("telemetry-tick", (e) => cb(e.payload));
  },

  async resetSensorMinMax(): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("reset_sensor_minmax");
  },

  async getProcesses(): Promise<ProcessRow[]> {
    if (!isTauriRuntime()) return [];
    return invoke<ProcessRow[]>("get_processes");
  },

  async inspectProcess(pid: number, computeHash: boolean): Promise<ProcessDetail> {
    return invoke<ProcessDetail>("inspect_process", { pid, computeHash });
  },

  async terminateProcess(pid: number, includeTree: boolean): Promise<number> {
    return invoke<number>("terminate_process", { pid, includeTree });
  },

  async setProcessPriority(pid: number, priority: string): Promise<void> {
    return invoke("set_process_priority_cmd", { pid, priority });
  },

  async setProcessAffinity(pid: number, mask: number): Promise<void> {
    return invoke("set_process_affinity_cmd", { pid, mask });
  },

  async openInExplorer(path: string): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("open_in_explorer", { path });
  },

  async listStartupApps(): Promise<StartupEntry[]> {
    if (!isTauriRuntime()) return [];
    return invoke<StartupEntry[]>("list_startup_apps");
  },

  async toggleStartupApp(hive: string, key: string, valueName: string, enabled: boolean): Promise<void> {
    return invoke("toggle_startup_app", { hive, key, valueName, enabled });
  },

  async listServices(): Promise<ServiceEntry[]> {
    if (!isTauriRuntime()) return [];
    return invoke<ServiceEntry[]>("list_services");
  },

  async controlService(name: string, action: "start" | "stop" | "restart"): Promise<string> {
    return invoke<string>("control_service", { name, action });
  },

  async setServiceStartup(name: string, startupType: string): Promise<void> {
    return invoke("set_service_startup", { name, startupType });
  },

  async scanStoragePath(rootPath: string, includeDuplicates: boolean): Promise<StorageScanResult> {
    return invoke<StorageScanResult>("scan_storage_path", { rootPath, includeDuplicates });
  },

  async cancelStorageScan(): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("cancel_storage_scan");
  },

  async moveToRecycleBin(path: string): Promise<void> {
    return invoke("move_to_recycle_bin", { path });
  },

  async listNetworkAdapters(): Promise<NetAdapterDetail[]> {
    if (!isTauriRuntime()) return [];
    return invoke<NetAdapterDetail[]>("list_network_adapters");
  },

  async listNetworkConnections(): Promise<[TcpConnectionRow[], UdpEndpointRow[]]> {
    if (!isTauriRuntime()) return [[], []];
    return invoke<[TcpConnectionRow[], UdpEndpointRow[]]>("list_network_connections");
  },

  async runPing(target: string, count: number): Promise<PingDiagnosticResult> {
    return invoke<PingDiagnosticResult>("run_ping", { target, count });
  },

  async runTraceroute(target: string, maxHops: number): Promise<TracerouteHop[]> {
    return invoke<TracerouteHop[]>("run_traceroute", { target, maxHops });
  },

  async runBenchmark(suite: string, tempLimitC: number): Promise<BenchmarkResult> {
    return invoke<BenchmarkResult>("run_benchmark", { suite, tempLimitC });
  },

  async cancelBenchmark(): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("cancel_benchmark");
  },

  async listBenchmarks(): Promise<BenchmarkResult[]> {
    if (!isTauriRuntime()) return [];
    return invoke<BenchmarkResult[]>("list_benchmarks");
  },

  async startRecording(name: string, resources: string[]): Promise<RecordingSession> {
    return invoke<RecordingSession>("start_recording", { name, resources });
  },

  async stopRecording(): Promise<string | null> {
    return invoke<string | null>("stop_recording");
  },

  async listRecordings(): Promise<RecordingSession[]> {
    if (!isTauriRuntime()) return [];
    return invoke<RecordingSession[]>("list_recordings");
  },

  async getRecordingSamples(sessionId: string): Promise<HistoricalSample[]> {
    if (!isTauriRuntime()) return [];
    return invoke<HistoricalSample[]>("get_recording_samples", { sessionId });
  },

  async deleteRecording(sessionId: string): Promise<void> {
    return invoke("delete_recording", { sessionId });
  },

  async exportRecordingCsv(sessionId: string): Promise<string> {
    return invoke<string>("export_recording_csv", { sessionId });
  },

  async listAlertRules(): Promise<AlertRule[]> {
    if (!isTauriRuntime()) return [];
    return invoke<AlertRule[]>("list_alert_rules");
  },

  async updateAlertRule(rule: AlertRule): Promise<void> {
    return invoke("update_alert_rule", { rule });
  },

  async listAlertEvents(): Promise<AlertEvent[]> {
    if (!isTauriRuntime()) return [];
    return invoke<AlertEvent[]>("list_alert_events");
  },

  async getSettings(): Promise<AppSettings> {
    if (!isTauriRuntime()) {
      const saved = localStorage.getItem("vitals_web_settings");
      if (saved) {
        try {
          return JSON.parse(saved) as AppSettings;
        } catch {
          // ignore
        }
      }
      return {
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
      };
    }
    return invoke<AppSettings>("get_settings");
  },

  async updateSettings(settings: AppSettings): Promise<AppSettings> {
    if (!isTauriRuntime()) {
      localStorage.setItem("vitals_web_settings", JSON.stringify(settings));
      return settings;
    }
    return invoke<AppSettings>("update_settings", { settings });
  },

  async exportHardwareReport(redactIdentifiers: boolean): Promise<string> {
    if (!isTauriRuntime()) {
      return JSON.stringify(buildBrowserInventory(), null, 2);
    }
    return invoke<string>("export_hardware_report", { redactIdentifiers });
  },

  async toggleMiniMonitor(show?: boolean): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    return invoke<boolean>("toggle_mini_monitor", { show: show ?? null });
  },

  async setMiniClickThrough(enabled: boolean): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke("set_mini_click_through", { enabled });
  },

  async saveTextFile(path: string, content: string): Promise<void> {
    return invoke("save_text_file", { path, content });
  },
};
