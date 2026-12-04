use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SensorAvailability {
    Available,
    Unavailable,
    Restricted,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SensorReading {
    pub timestamp_ms: i64,
    pub hardware_id: String,
    pub hardware_group: String,
    pub sensor_id: String,
    pub label: String,
    pub category: String,
    pub unit: String,
    pub value: Option<f64>,
    pub min_value: Option<f64>,
    pub max_value: Option<f64>,
    pub avg_value: Option<f64>,
    pub source: String,
    pub availability: SensorAvailability,
    pub error: Option<String>,
    pub warning_threshold: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoreTopology {
    pub logical_id: usize,
    pub physical_core_id: usize,
    pub core_type: String, // "P-Core" | "E-Core" | "Core"
    pub efficiency_class: u8,
    pub numa_node: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CpuStaticInfo {
    pub name: String,
    pub vendor: String,
    pub architecture: String,
    pub socket: String,
    pub physical_cores: usize,
    pub logical_processors: usize,
    pub p_core_count: usize,
    pub e_core_count: usize,
    pub base_clock_mhz: u64,
    pub max_clock_mhz: Option<u64>,
    pub l1_cache_kb: u64,
    pub l2_cache_kb: u64,
    pub l3_cache_kb: u64,
    pub virtualization_enabled: Option<bool>,
    pub instruction_sets: Vec<String>,
    pub topology: Vec<CoreTopology>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CpuLiveMetrics {
    pub total_utilization_pct: f64,
    pub per_core_utilization_pct: Vec<f64>,
    pub per_core_freq_mhz: Vec<Option<u64>>,
    pub avg_freq_mhz: Option<u64>,
    pub package_temp_c: Option<f64>,
    pub package_temp_source: String,
    pub package_power_w: Option<f64>,
    pub context_switches_per_sec: Option<f64>,
    pub interrupts_per_sec: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpuLiveMetrics {
    pub id: String,
    pub index: u32,
    pub name: String,
    pub vendor: String,
    pub is_integrated: bool,
    pub driver_version: String,
    pub source: String,
    pub utilization_pct: Option<f64>,
    pub graphics_pct: Option<f64>,
    pub compute_pct: Option<f64>,
    pub encoder_pct: Option<f64>,
    pub decoder_pct: Option<f64>,
    pub vram_used_bytes: Option<u64>,
    pub vram_total_bytes: Option<u64>,
    pub shared_used_bytes: Option<u64>,
    pub temp_c: Option<f64>,
    pub hotspot_temp_c: Option<f64>,
    pub memory_temp_c: Option<f64>,
    pub core_clock_mhz: Option<u32>,
    pub mem_clock_mhz: Option<u32>,
    pub power_w: Option<f64>,
    pub power_limit_w: Option<f64>,
    pub fan_pct: Option<u32>,
    pub pcie_gen: Option<u32>,
    pub pcie_width: Option<u32>,
    pub pstate: Option<String>,
    pub throttle_reasons: Vec<String>,
    pub supported_apis: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryLiveMetrics {
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub available_bytes: u64,
    pub cached_bytes: Option<u64>,
    pub committed_bytes: Option<u64>,
    pub commit_limit_bytes: Option<u64>,
    pub paged_pool_bytes: Option<u64>,
    pub non_paged_pool_bytes: Option<u64>,
    pub compressed_bytes: Option<u64>,
    pub swap_total_bytes: u64,
    pub swap_used_bytes: u64,
    pub hardware_reserved_bytes: Option<u64>,
    pub utilization_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryModuleInfo {
    pub slot: String,
    pub manufacturer: String,
    pub part_number: String,
    pub capacity_bytes: u64,
    pub speed_mhz: Option<u32>,
    pub memory_type: String,
    pub form_factor: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiskLiveIo {
    pub id: String,
    pub physical_index: Option<u32>,
    pub name: String,
    pub mount_points: Vec<String>,
    pub read_bps: f64,
    pub write_bps: f64,
    pub active_pct: Option<f64>,
    pub response_ms: Option<f64>,
    pub read_iops: Option<f64>,
    pub write_iops: Option<f64>,
    pub temp_c: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageDeviceInfo {
    pub id: String,
    pub device_index: u32,
    pub model: String,
    pub manufacturer: String,
    pub drive_type: String,
    pub interface_type: String,
    pub firmware: String,
    pub serial_redacted: String,
    pub total_bytes: u64,
    pub smart_health_status: String,
    pub wear_pct_used: Option<u32>,
    pub temp_c: Option<f64>,
    pub power_on_hours: Option<u64>,
    pub total_host_reads_gb: Option<f64>,
    pub total_host_writes_gb: Option<f64>,
    pub is_removable: bool,
    pub volumes: Vec<LogicalVolumeInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LogicalVolumeInfo {
    pub mount_point: String,
    pub label: String,
    pub file_system: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub used_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetLiveIo {
    pub name: String,
    pub rx_bps: f64,
    pub tx_bps: f64,
    pub rx_total_bytes: u64,
    pub tx_total_bytes: u64,
    pub link_speed_mbps: Option<u64>,
    pub status: String,
    pub adapter_type: String,
    pub signal_pct: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetAdapterDetail {
    pub name: String,
    pub description: String,
    pub adapter_type: String,
    pub status: String,
    pub link_speed_mbps: Option<u64>,
    pub mac_address: String,
    pub ipv4_addresses: Vec<String>,
    pub ipv6_addresses: Vec<String>,
    pub gateways: Vec<String>,
    pub dns_servers: Vec<String>,
    pub wifi_ssid: Option<String>,
    pub wifi_signal_pct: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TcpConnectionRow {
    pub local_addr: String,
    pub local_port: u16,
    pub remote_addr: String,
    pub remote_port: u16,
    pub state: String,
    pub pid: u32,
    pub process_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UdpEndpointRow {
    pub local_addr: String,
    pub local_port: u16,
    pub pid: u32,
    pub process_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatteryInfo {
    pub ac_online: bool,
    pub charge_pct: Option<u8>,
    pub status: String,
    pub remaining_secs: Option<u32>,
    pub power_scheme: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SelfMonitorStats {
    pub pid: u32,
    pub cpu_pct: f32,
    pub memory_bytes: u64,
    pub private_bytes: u64,
    pub thread_count: u32,
    pub handle_count: u32,
    pub sample_duration_ms: f64,
    pub sample_interval_ms: u64,
    pub active_providers: Vec<ProviderHealth>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderHealth {
    pub name: String,
    pub status: String, // "ok" | "degraded" | "unavailable"
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GamingMetrics {
    pub available: bool,
    pub source: String,
    pub reason: String,
    pub fps: Option<f64>,
    pub frame_time_ms: Option<f64>,
    pub avg_fps: Option<f64>,
    pub low_1_pct_fps: Option<f64>,
    pub foreground_process: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetryTick {
    pub timestamp_ms: i64,
    pub uptime_secs: u64,
    pub process_count: usize,
    pub thread_count: usize,
    pub cpu: CpuLiveMetrics,
    pub gpus: Vec<GpuLiveMetrics>,
    pub memory: MemoryLiveMetrics,
    pub disks_io: Vec<DiskLiveIo>,
    pub networks_io: Vec<NetLiveIo>,
    pub battery: Option<BatteryInfo>,
    pub sensors: Vec<SensorReading>,
    pub self_stats: SelfMonitorStats,
    pub gaming: GamingMetrics,
    pub recent_alerts: Vec<AlertEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MotherboardInfo {
    pub manufacturer: String,
    pub model: String,
    pub bios_vendor: String,
    pub bios_version: String,
    pub bios_release_date: String,
    pub chipset: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DisplayInfo {
    pub id: String,
    pub name: String,
    pub adapter_name: String,
    pub width: u32,
    pub height: u32,
    pub refresh_hz: u32,
    pub hdr_supported: Option<bool>,
    pub bits_per_color: Option<u32>,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OsInfo {
    pub name: String,
    pub edition: String,
    pub version: String,
    pub build_number: String,
    pub architecture: String,
    pub hostname: String,
    pub install_date: Option<String>,
    pub uptime_secs: u64,
    pub secure_boot: Option<bool>,
    pub tpm_present: Option<bool>,
    pub tpm_version: Option<String>,
    pub virtualization_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareInventory {
    pub cpu: CpuStaticInfo,
    pub motherboard: MotherboardInfo,
    pub memory_modules: Vec<MemoryModuleInfo>,
    pub memory_total_slots: Option<u32>,
    pub gpus: Vec<GpuLiveMetrics>,
    pub storage: Vec<StorageDeviceInfo>,
    pub displays: Vec<DisplayInfo>,
    pub os: OsInfo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessRow {
    pub pid: u32,
    pub ppid: u32,
    pub name: String,
    pub cpu_pct: f32,
    pub memory_bytes: u64,
    pub gpu_pct: Option<f64>,
    pub gpu_memory_bytes: Option<u64>,
    pub disk_read_bps: u64,
    pub disk_write_bps: u64,
    pub net_bps: Option<u64>,
    pub threads: u32,
    pub handles: Option<u32>,
    pub arch: String,
    pub exe_path: String,
    pub publisher: Option<String>,
    pub start_time_unix: u64,
    pub running_secs: u64,
    pub priority: String,
    pub status: String,
    pub is_protected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessThreadInfo {
    pub tid: u32,
    pub base_priority: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessModuleInfo {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessDetail {
    pub row: ProcessRow,
    pub command_line: Option<String>,
    pub signature_status: String,
    pub signature_subject: Option<String>,
    pub sha256: Option<String>,
    pub children: Vec<u32>,
    pub modules: Vec<ProcessModuleInfo>,
    pub threads: Vec<ProcessThreadInfo>,
    pub connections: Vec<TcpConnectionRow>,
    pub handles_accessible: bool,
    pub restriction_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartupEntry {
    pub id: String,
    pub name: String,
    pub publisher: Option<String>,
    pub location: String,
    pub registry_hive: Option<String>,
    pub registry_key: Option<String>,
    pub value_name: Option<String>,
    pub command: String,
    pub exe_path: String,
    pub enabled: bool,
    pub signature_status: String,
    pub is_critical_os: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServiceEntry {
    pub name: String,
    pub display_name: String,
    pub description: String,
    pub status: String,
    pub startup_type: String,
    pub pid: Option<u32>,
    pub dependencies: Vec<String>,
    pub service_account: Option<String>,
    pub is_protected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageNode {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub file_count: u64,
    pub folder_count: u64,
    pub is_dir: bool,
    pub modified_unix: u64,
    pub extension: String,
    pub is_hidden: bool,
    pub children: Vec<StorageNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileTypeStat {
    pub extension: String,
    pub total_bytes: u64,
    pub file_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileEntryInfo {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_unix: u64,
    pub is_hidden: bool,
    pub is_temp: bool,
    pub extension: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DuplicateGroup {
    pub sha256: String,
    pub size_bytes: u64,
    pub wasted_bytes: u64,
    pub paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageScanResult {
    pub root_path: String,
    pub total_bytes: u64,
    pub total_files: u64,
    pub total_folders: u64,
    pub duration_ms: u64,
    pub cancelled: bool,
    pub skipped_symlinks: u64,
    pub access_denied_count: u64,
    pub tree: StorageNode,
    pub largest_files: Vec<FileEntryInfo>,
    pub largest_folders: Vec<FileEntryInfo>,
    pub temp_files: Vec<FileEntryInfo>,
    pub hidden_files: Vec<FileEntryInfo>,
    pub file_types: Vec<FileTypeStat>,
    pub duplicates: Vec<DuplicateGroup>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PingDiagnosticResult {
    pub target: String,
    pub resolved_ip: Option<String>,
    pub sent: u32,
    pub received: u32,
    pub packet_loss_pct: f64,
    pub min_ms: Option<f64>,
    pub avg_ms: Option<f64>,
    pub max_ms: Option<f64>,
    pub jitter_ms: Option<f64>,
    pub samples_ms: Vec<Option<f64>>,
    pub dns_lookup_ms: Option<f64>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TracerouteHop {
    pub hop: u8,
    pub ip: Option<String>,
    pub rtt_ms: Option<f64>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BenchmarkResult {
    pub id: String,
    pub suite: String,
    pub created_at_ms: i64,
    pub duration_ms: u64,
    pub score_value: f64,
    pub score_unit: String,
    pub secondary_value: Option<f64>,
    pub secondary_unit: Option<String>,
    pub peak_temp_c: Option<f64>,
    pub avg_cpu_pct: f64,
    pub method_description: String,
    pub cancelled: bool,
    pub aborted_for_thermal: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingSession {
    pub id: String,
    pub name: String,
    pub started_at_ms: i64,
    pub ended_at_ms: Option<i64>,
    pub interval_ms: u64,
    pub sample_count: i64,
    pub resources: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoricalSample {
    pub timestamp_ms: i64,
    pub cpu_pct: f64,
    pub gpu_pct: Option<f64>,
    pub ram_pct: f64,
    pub disk_read_bps: f64,
    pub disk_write_bps: f64,
    pub net_rx_bps: f64,
    pub net_tx_bps: f64,
    pub cpu_temp_c: Option<f64>,
    pub gpu_temp_c: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlertRule {
    pub id: String,
    pub metric: String,
    pub label: String,
    pub threshold: f64,
    pub unit: String,
    pub min_duration_secs: u64,
    pub cooldown_secs: u64,
    pub severity: String, // "info" | "warning" | "critical"
    pub enabled: bool,
    pub desktop_notify: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlertEvent {
    pub id: String,
    pub rule_id: String,
    pub metric: String,
    pub message: String,
    pub value: f64,
    pub threshold: f64,
    pub severity: String,
    pub timestamp_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub theme: String, // "dark" | "light" | "system"
    pub glass_intensity: f64,
    pub reduced_transparency: bool,
    pub low_performance_mode: bool,
    pub reduced_motion: bool,
    pub animation_intensity: f64,
    pub sampling_interval_ms: u64,
    pub history_duration_secs: u64,
    pub temp_unit: String, // "C" | "F"
    pub storage_unit: String, // "IEC" | "SI"
    pub minimize_to_tray: bool,
    pub always_on_top: bool,
    pub launch_at_startup: bool,
    pub retention_days: u32,
    pub desktop_notifications: bool,
    pub mini_metrics: Vec<String>,
    pub mini_layout: String, // "horizontal" | "vertical"
    pub mini_opacity: f64,
    pub mini_click_through: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            glass_intensity: 0.85,
            reduced_transparency: false,
            low_performance_mode: false,
            reduced_motion: false,
            animation_intensity: 1.0,
            sampling_interval_ms: 1000,
            history_duration_secs: 120,
            temp_unit: "C".to_string(),
            storage_unit: "IEC".to_string(),
            minimize_to_tray: true,
            always_on_top: false,
            launch_at_startup: false,
            retention_days: 14,
            desktop_notifications: true,
            mini_metrics: vec![
                "cpu".to_string(),
                "gpu".to_string(),
                "ram".to_string(),
                "net".to_string(),
            ],
            mini_layout: "horizontal".to_string(),
            mini_opacity: 0.9,
            mini_click_through: false,
        }
    }
}
