export type NavRoute =
  | "overview"
  | "cpu"
  | "gpu"
  | "memory"
  | "storage"
  | "network"
  | "temperatures"
  | "processes"
  | "startup"
  | "services"
  | "hardware"
  | "benchmarks"
  | "history"
  | "alerts"
  | "settings";

export type SensorAvailability = "available" | "unavailable" | "restricted" | "error";

export interface SensorReading {
  timestamp_ms: number;
  hardware_id: string;
  hardware_group: string;
  sensor_id: string;
  label: string;
  category: string;
  unit: string;
  value: number | null;
  min_value: number | null;
  max_value: number | null;
  avg_value: number | null;
  source: string;
  availability: SensorAvailability;
  error: string | null;
  warning_threshold: number | null;
}

export interface CoreTopology {
  logical_id: number;
  physical_core_id: number;
  core_type: string;
  efficiency_class: number;
  numa_node: number;
}

export interface CpuStaticInfo {
  name: string;
  vendor: string;
  architecture: string;
  socket: string;
  physical_cores: number;
  logical_processors: number;
  p_core_count: number;
  e_core_count: number;
  base_clock_mhz: number;
  max_clock_mhz: number | null;
  l1_cache_kb: number;
  l2_cache_kb: number;
  l3_cache_kb: number;
  virtualization_enabled: boolean | null;
  instruction_sets: string[];
  topology: CoreTopology[];
}

export interface CpuLiveMetrics {
  total_utilization_pct: number;
  per_core_utilization_pct: number[];
  per_core_freq_mhz: (number | null)[];
  avg_freq_mhz: number | null;
  package_temp_c: number | null;
  package_temp_source: string;
  package_power_w: number | null;
  context_switches_per_sec: number | null;
  interrupts_per_sec: number | null;
}

export interface GpuLiveMetrics {
  id: string;
  index: number;
  name: string;
  vendor: string;
  is_integrated: boolean;
  driver_version: string;
  source: string;
  utilization_pct: number | null;
  graphics_pct: number | null;
  compute_pct: number | null;
  encoder_pct: number | null;
  decoder_pct: number | null;
  vram_used_bytes: number | null;
  vram_total_bytes: number | null;
  shared_used_bytes: number | null;
  temp_c: number | null;
  hotspot_temp_c: number | null;
  memory_temp_c: number | null;
  core_clock_mhz: number | null;
  mem_clock_mhz: number | null;
  power_w: number | null;
  power_limit_w: number | null;
  fan_pct: number | null;
  pcie_gen: number | null;
  pcie_width: number | null;
  pstate: string | null;
  throttle_reasons: string[];
  supported_apis: string[];
}

export interface MemoryLiveMetrics {
  total_bytes: number;
  used_bytes: number;
  available_bytes: number;
  cached_bytes: number | null;
  committed_bytes: number | null;
  commit_limit_bytes: number | null;
  paged_pool_bytes: number | null;
  non_paged_pool_bytes: number | null;
  compressed_bytes: number | null;
  swap_total_bytes: number;
  swap_used_bytes: number;
  hardware_reserved_bytes: number | null;
  utilization_pct: number;
}

export interface MemoryModuleInfo {
  slot: string;
  manufacturer: string;
  part_number: string;
  capacity_bytes: number;
  speed_mhz: number | null;
  memory_type: string;
  form_factor: string;
}

export interface DiskLiveIo {
  id: string;
  physical_index: number | null;
  name: string;
  mount_points: string[];
  read_bps: number;
  write_bps: number;
  active_pct: number | null;
  response_ms: number | null;
  read_iops: number | null;
  write_iops: number | null;
  temp_c: number | null;
}

export interface LogicalVolumeInfo {
  mount_point: string;
  label: string;
  file_system: string;
  total_bytes: number;
  available_bytes: number;
  used_bytes: number;
}

export interface StorageDeviceInfo {
  id: string;
  device_index: number;
  model: string;
  manufacturer: string;
  drive_type: string;
  interface_type: string;
  firmware: string;
  serial_redacted: string;
  total_bytes: number;
  smart_health_status: string;
  wear_pct_used: number | null;
  temp_c: number | null;
  power_on_hours: number | null;
  total_host_reads_gb: number | null;
  total_host_writes_gb: number | null;
  is_removable: boolean;
  volumes: LogicalVolumeInfo[];
}

export interface NetLiveIo {
  name: string;
  rx_bps: number;
  tx_bps: number;
  rx_total_bytes: number;
  tx_total_bytes: number;
  link_speed_mbps: number | null;
  status: string;
  adapter_type: string;
  signal_pct: number | null;
}

export interface NetAdapterDetail {
  name: string;
  description: string;
  adapter_type: string;
  status: string;
  link_speed_mbps: number | null;
  mac_address: string;
  ipv4_addresses: string[];
  ipv6_addresses: string[];
  gateways: string[];
  dns_servers: string[];
  wifi_ssid: string | null;
  wifi_signal_pct: number | null;
}

export interface TcpConnectionRow {
  local_addr: string;
  local_port: number;
  remote_addr: string;
  remote_port: number;
  state: string;
  pid: number;
  process_name: string;
}

export interface UdpEndpointRow {
  local_addr: string;
  local_port: number;
  pid: number;
  process_name: string;
}

export interface BatteryInfo {
  ac_online: boolean;
  charge_pct: number | null;
  status: string;
  remaining_secs: number | null;
  power_scheme: string | null;
}

export interface ProviderHealth {
  name: string;
  status: string;
  detail: string;
}

export interface SelfMonitorStats {
  pid: number;
  cpu_pct: number;
  memory_bytes: number;
  private_bytes: number;
  thread_count: number;
  handle_count: number;
  sample_duration_ms: number;
  sample_interval_ms: number;
  active_providers: ProviderHealth[];
}

export interface GamingMetrics {
  available: boolean;
  source: string;
  reason: string;
  fps: number | null;
  frame_time_ms: number | null;
  avg_fps: number | null;
  low_1_pct_fps: number | null;
  foreground_process: string | null;
}

export interface AlertEvent {
  id: string;
  rule_id: string;
  metric: string;
  message: string;
  value: number;
  threshold: number;
  severity: string;
  timestamp_ms: number;
}

export interface TelemetryTick {
  timestamp_ms: number;
  uptime_secs: number;
  process_count: number;
  thread_count: number;
  cpu: CpuLiveMetrics;
  gpus: GpuLiveMetrics[];
  memory: MemoryLiveMetrics;
  disks_io: DiskLiveIo[];
  networks_io: NetLiveIo[];
  battery: BatteryInfo | null;
  sensors: SensorReading[];
  self_stats: SelfMonitorStats;
  gaming: GamingMetrics;
  recent_alerts: AlertEvent[];
}

export interface MotherboardInfo {
  manufacturer: string;
  model: string;
  bios_vendor: string;
  bios_version: string;
  bios_release_date: string;
  chipset: string | null;
}

export interface DisplayInfo {
  id: string;
  name: string;
  adapter_name: string;
  width: number;
  height: number;
  refresh_hz: number;
  hdr_supported: boolean | null;
  bits_per_color: number | null;
  is_primary: boolean;
}

export interface OsInfo {
  name: string;
  edition: string;
  version: string;
  build_number: string;
  architecture: string;
  hostname: string;
  install_date: string | null;
  uptime_secs: number;
  secure_boot: boolean | null;
  tpm_present: boolean | null;
  tpm_version: string | null;
  virtualization_status: string | null;
}

export interface HardwareInventory {
  cpu: CpuStaticInfo;
  motherboard: MotherboardInfo;
  memory_modules: MemoryModuleInfo[];
  memory_total_slots: number | null;
  gpus: GpuLiveMetrics[];
  storage: StorageDeviceInfo[];
  displays: DisplayInfo[];
  os: OsInfo;
}

export interface ProcessRow {
  pid: number;
  ppid: number;
  name: string;
  cpu_pct: number;
  memory_bytes: number;
  gpu_pct: number | null;
  gpu_memory_bytes: number | null;
  disk_read_bps: number;
  disk_write_bps: number;
  net_bps: number | null;
  threads: number;
  handles: number | null;
  arch: string;
  exe_path: string;
  publisher: string | null;
  start_time_unix: number;
  running_secs: number;
  priority: string;
  status: string;
  is_protected: boolean;
}

export interface ProcessThreadInfo {
  tid: number;
  base_priority: number;
}

export interface ProcessModuleInfo {
  name: string;
  path: string;
  size_bytes: number;
}

export interface ProcessDetail {
  row: ProcessRow;
  command_line: string | null;
  signature_status: string;
  signature_subject: string | null;
  sha256: string | null;
  children: number[];
  modules: ProcessModuleInfo[];
  threads: ProcessThreadInfo[];
  connections: TcpConnectionRow[];
  handles_accessible: boolean;
  restriction_note: string | null;
}

export interface StartupEntry {
  id: string;
  name: string;
  publisher: string | null;
  location: string;
  registry_hive: string | null;
  registry_key: string | null;
  value_name: string | null;
  command: string;
  exe_path: string;
  enabled: boolean;
  signature_status: string;
  is_critical_os: boolean;
}

export interface ServiceEntry {
  name: string;
  display_name: string;
  description: string;
  status: string;
  startup_type: string;
  pid: number | null;
  dependencies: string[];
  service_account: string | null;
  is_protected: boolean;
}

export interface StorageNode {
  name: string;
  path: string;
  size_bytes: number;
  file_count: number;
  folder_count: number;
  is_dir: boolean;
  modified_unix: number;
  extension: string;
  is_hidden: boolean;
  children: StorageNode[];
}

export interface FileTypeStat {
  extension: string;
  total_bytes: number;
  file_count: number;
}

export interface FileEntryInfo {
  name: string;
  path: string;
  size_bytes: number;
  modified_unix: number;
  is_hidden: boolean;
  is_temp: boolean;
  extension: string;
}

export interface DuplicateGroup {
  sha256: string;
  size_bytes: number;
  wasted_bytes: number;
  paths: string[];
}

export interface StorageScanResult {
  root_path: string;
  total_bytes: number;
  total_files: number;
  total_folders: number;
  duration_ms: number;
  cancelled: boolean;
  skipped_symlinks: number;
  access_denied_count: number;
  tree: StorageNode;
  largest_files: FileEntryInfo[];
  largest_folders: FileEntryInfo[];
  temp_files: FileEntryInfo[];
  hidden_files: FileEntryInfo[];
  file_types: FileTypeStat[];
  duplicates: DuplicateGroup[];
}

export interface PingDiagnosticResult {
  target: string;
  resolved_ip: string | null;
  sent: number;
  received: number;
  packet_loss_pct: number;
  min_ms: number | null;
  avg_ms: number | null;
  max_ms: number | null;
  jitter_ms: number | null;
  samples_ms: (number | null)[];
  dns_lookup_ms: number | null;
  error: string | null;
}

export interface TracerouteHop {
  hop: number;
  ip: string | null;
  rtt_ms: number | null;
  status: string;
}

export interface BenchmarkResult {
  id: string;
  suite: string;
  created_at_ms: number;
  duration_ms: number;
  score_value: number;
  score_unit: string;
  secondary_value: number | null;
  secondary_unit: string | null;
  peak_temp_c: number | null;
  avg_cpu_pct: number;
  method_description: string;
  cancelled: boolean;
  aborted_for_thermal: boolean;
}

export interface RecordingSession {
  id: string;
  name: string;
  started_at_ms: number;
  ended_at_ms: number | null;
  interval_ms: number;
  sample_count: number;
  resources: string[];
}

export interface HistoricalSample {
  timestamp_ms: number;
  cpu_pct: number;
  gpu_pct: number | null;
  ram_pct: number;
  disk_read_bps: number;
  disk_write_bps: number;
  net_rx_bps: number;
  net_tx_bps: number;
  cpu_temp_c: number | null;
  gpu_temp_c: number | null;
}

export interface AlertRule {
  id: string;
  metric: string;
  label: string;
  threshold: number;
  unit: string;
  min_duration_secs: number;
  cooldown_secs: number;
  severity: string;
  enabled: boolean;
  desktop_notify: boolean;
}

export interface AppSettings {
  theme: "dark" | "light" | "system";
  glass_intensity: number;
  reduced_transparency: boolean;
  low_performance_mode: boolean;
  reduced_motion: boolean;
  animation_intensity: number;
  sampling_interval_ms: number;
  history_duration_secs: number;
  temp_unit: "C" | "F";
  storage_unit: "IEC" | "SI";
  minimize_to_tray: boolean;
  always_on_top: boolean;
  launch_at_startup: boolean;
  retention_days: number;
  desktop_notifications: boolean;
  mini_metrics: string[];
  mini_layout: "horizontal" | "vertical";
  mini_opacity: number;
  mini_click_through: boolean;
}

export interface ActivityTask {
  id: string;
  kind: "hardware" | "scan" | "benchmark" | "recording" | "network" | "export";
  title: string;
  detail: string;
  status: "processing" | "success" | "error";
  progress: number | null;
  cancellable?: boolean;
  onCancel?: () => void;
}
