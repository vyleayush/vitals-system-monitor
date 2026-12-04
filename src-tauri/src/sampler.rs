use crate::database::Database;
use crate::models::{
    AlertEvent, AlertRule, AppSettings, CpuLiveMetrics, CpuStaticInfo, DiskLiveIo, GamingMetrics,
    HardwareInventory, HistoricalSample, MemoryLiveMetrics, NetLiveIo, ProviderHealth,
    SensorAvailability, SensorReading, SelfMonitorStats, TelemetryTick,
};
use crate::providers::gpu::GpuProvider;
use crate::providers::storage::{attach_volumes_and_temps, query_drive_temperature_ioctl};
use crate::providers::wmi_hw::{build_os_info, collect_wmi_static, read_acpi_thermal_zones, WmiStaticSnapshot};
use crate::win_api::{
    get_battery_status, get_cpu_topology_and_caches, get_displays, get_instruction_sets,
    get_memory_details, get_self_process_win_stats, PdhSampler,
};
use parking_lot::RwLock;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Instant;
use sysinfo::{CpuRefreshKind, Disks, MemoryRefreshKind, Networks, Pid, ProcessRefreshKind, RefreshKind, System};
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;

#[derive(Default)]
struct SensorStatsAcc {
    min: f64,
    max: f64,
    sum: f64,
    count: u64,
}

pub struct AppState {
    pub db: Arc<Database>,
    pub settings: Arc<RwLock<AppSettings>>,
    pub sys: Arc<RwLock<System>>,
    pub latest_tick: Arc<RwLock<Option<TelemetryTick>>>,
    pub ring_history: Arc<RwLock<VecDeque<TelemetryTick>>>,
    pub inventory_cache: Arc<RwLock<Option<HardwareInventory>>>,
    pub active_recording_id: Arc<RwLock<Option<String>>>,
    pub scan_cancel: Arc<RwLock<Option<Arc<AtomicBool>>>>,
    pub bench_cancel: Arc<RwLock<Option<Arc<AtomicBool>>>>,
    pub is_minimized: Arc<AtomicBool>,
    pub sampling_interval_ms: Arc<AtomicU64>,
    sensor_acc: Arc<RwLock<HashMap<String, SensorStatsAcc>>>,
    alert_breach_since: Arc<RwLock<HashMap<String, i64>>>,
    alert_last_fired: Arc<RwLock<HashMap<String, i64>>>,
}

impl AppState {
    pub fn new(db: Arc<Database>, settings: AppSettings) -> Self {
        let interval = settings.sampling_interval_ms.clamp(250, 5000);
        let sys = System::new_with_specifics(
            RefreshKind::nothing()
                .with_cpu(CpuRefreshKind::everything())
                .with_memory(MemoryRefreshKind::everything())
                .with_processes(ProcessRefreshKind::everything()),
        )
        .unwrap_or_else(|_| System::new().expect("sysinfo System::new"));
        Self {
            db,
            settings: Arc::new(RwLock::new(settings)),
            sys: Arc::new(RwLock::new(sys)),
            latest_tick: Arc::new(RwLock::new(None)),
            ring_history: Arc::new(RwLock::new(VecDeque::with_capacity(900))),
            inventory_cache: Arc::new(RwLock::new(None)),
            active_recording_id: Arc::new(RwLock::new(None)),
            scan_cancel: Arc::new(RwLock::new(None)),
            bench_cancel: Arc::new(RwLock::new(None)),
            is_minimized: Arc::new(AtomicBool::new(false)),
            sampling_interval_ms: Arc::new(AtomicU64::new(interval)),
            sensor_acc: Arc::new(RwLock::new(HashMap::new())),
            alert_breach_since: Arc::new(RwLock::new(HashMap::new())),
            alert_last_fired: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub fn reset_sensor_minmax(&self) {
        self.sensor_acc.write().clear();
    }
}

pub fn build_hardware_inventory_blocking(sys: &System) -> HardwareInventory {
    let wmi: WmiStaticSnapshot = collect_wmi_static();
    let (topology, p_cores, e_cores, l1_kb, l2_kb, l3_kb) = get_cpu_topology_and_caches();
    let cpus = sys.cpus();
    let cpu_brand = cpus
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Processor".into());
    let cpu_vendor = cpus
        .first()
        .map(|c| c.vendor_id().trim().to_string())
        .unwrap_or_else(|| "Unknown".into());
    let base_freq = cpus.first().map(|c| c.frequency()).unwrap_or(0);
    let phys_count = System::physical_core_count().unwrap_or_else(|_| p_cores + e_cores);

    let cpu = CpuStaticInfo {
        name: cpu_brand,
        vendor: cpu_vendor,
        architecture: std::env::consts::ARCH.to_string(),
        socket: wmi.socket.clone(),
        physical_cores: phys_count,
        logical_processors: cpus.len(),
        p_core_count: p_cores,
        e_core_count: e_cores,
        base_clock_mhz: base_freq,
        max_clock_mhz: wmi.max_clock_mhz,
        l1_cache_kb: l1_kb,
        l2_cache_kb: l2_kb,
        l3_cache_kb: l3_kb,
        virtualization_enabled: wmi.virtualization_enabled,
        instruction_sets: get_instruction_sets(),
        topology,
    };

    let gpu_provider = GpuProvider::new();
    let pdh_empty = Default::default();
    let gpus = gpu_provider.sample(&pdh_empty);
    let storage = attach_volumes_and_temps(wmi.storage_drives.clone());
    let displays = get_displays();
    let os = build_os_info(&wmi, System::uptime().unwrap_or(0));

    HardwareInventory {
        cpu,
        motherboard: wmi.motherboard,
        memory_modules: wmi.memory_modules,
        memory_total_slots: wmi.memory_slots,
        gpus,
        storage,
        displays,
        os,
    }
}

pub fn spawn_telemetry_loop(app: AppHandle, state: Arc<AppState>) {
    tauri::async_runtime::spawn(async move {
        // Warm up hardware inventory on blocking pool
        {
            let sys_clone = state.sys.clone();
            let inv_cache = state.inventory_cache.clone();
            if let Ok(inv) = tokio::task::spawn_blocking(move || {
                let mut s = sys_clone.write();
                s.refresh_cpu_all();
                s.refresh_memory();
                build_hardware_inventory_blocking(&s)
            })
            .await
            {
                *inv_cache.write() = Some(inv);
            }
        }

        let mut pdh = PdhSampler::new();
        let mut gpu_provider = GpuProvider::new();
        let mut networks = Networks::new_with_refreshed_list().ok();
        let mut disks = Disks::new_with_refreshed_list().ok();
        let mut prev_net_totals: HashMap<String, (u64, u64)> = HashMap::new();
        let mut last_tick_instant = Instant::now();
        let mut tick_count: u64 = 0;
        let mut cached_acpi_temps: Vec<(String, f64)> = Vec::new();
        let mut cached_drive_temps: HashMap<u32, Option<f64>> = HashMap::new();
        let mut batch_samples: Vec<(String, HistoricalSample)> = Vec::new();
        let mut alert_rules: Vec<AlertRule> = state.db.list_alert_rules().await.unwrap_or_default();

        // Prune expired retention data on launch
        let retention_days = state.settings.read().retention_days;
        let _ = state.db.prune_retention(retention_days).await;

        loop {
            let base_interval = state.sampling_interval_ms.load(Ordering::Relaxed).clamp(250, 5000);
            let effective_interval = if state.is_minimized.load(Ordering::Relaxed) {
                base_interval.max(2000)
            } else {
                base_interval
            };

            tokio::time::sleep(std::time::Duration::from_millis(effective_interval)).await;
            tick_count += 1;
            let sample_start = Instant::now();
            let dt_secs = last_tick_instant.elapsed().as_secs_f64().max(0.1);
            last_tick_instant = Instant::now();

            // Periodic slow-interface refresh (ACPI thermal zones & drive IOCTL temps every ~5s, alert rules every ~10s)
            if tick_count % 5 == 1 {
                if let Ok(zones) = tokio::task::spawn_blocking(read_acpi_thermal_zones).await {
                    cached_acpi_temps = zones;
                }
                let drive_indices: Vec<u32> = state
                    .inventory_cache
                    .read()
                    .as_ref()
                    .map(|inv| inv.storage.iter().map(|d| d.device_index).collect())
                    .unwrap_or_else(|| vec![0]);
                if let Ok(dtemps) = tokio::task::spawn_blocking(move || {
                    drive_indices
                        .into_iter()
                        .map(|i| (i, query_drive_temperature_ioctl(i)))
                        .collect::<HashMap<u32, Option<f64>>>()
                })
                .await
                {
                    cached_drive_temps = dtemps;
                }
            }
            if tick_count % 10 == 0 {
                if let Ok(rules) = state.db.list_alert_rules().await {
                    alert_rules = rules;
                }
            }

            // Refresh sysinfo & PDH
            let pdh_snap = pdh.as_mut().map(|p| p.collect()).unwrap_or_default();
            if let Some(ref mut n) = networks {
                n.refresh(true);
            }
            if tick_count % 4 == 0 {
                if let Some(ref mut d) = disks {
                    d.refresh(true);
                }
            }

            let now_ms = chrono::Utc::now().timestamp_millis();
            let my_pid = std::process::id();

            let (cpu_live, mem_live, process_count, thread_count, self_cpu_pct, self_rss_bytes) = {
                let mut sys = state.sys.write();
                sys.refresh_cpu_all();
                sys.refresh_memory();
                // Refresh processes every tick if interval >= 1s, or every 2nd tick at 250ms/500ms to keep CPU overhead tiny
                if effective_interval >= 1000 || tick_count % 2 == 0 {
                    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
                }

                let cpus = sys.cpus();
                let total_cpu = sys.global_cpu_usage() as f64;
                let per_core_usage: Vec<f64> = cpus.iter().map(|c| c.usage() as f64).collect();
                let per_core_freq: Vec<Option<u64>> = cpus
                    .iter()
                    .enumerate()
                    .map(|(i, c)| {
                        let pdh_freq = pdh_snap
                            .core_freqs_mhz
                            .iter()
                            .find(|(k, _)| k.ends_with(&format!(",{i}")))
                            .map(|(_, &v)| v.round() as u64);
                        pdh_freq.or_else(|| {
                            let f = c.frequency();
                            if f > 0 { Some(f) } else { None }
                        })
                    })
                    .collect();
                let freq_vals: Vec<u64> = per_core_freq.iter().flatten().copied().collect();
                let avg_freq = if !freq_vals.is_empty() {
                    Some(freq_vals.iter().sum::<u64>() / (freq_vals.len() as u64))
                } else {
                    None
                };

                let acpi_cpu = cached_acpi_temps.first().map(|(_, t)| *t);

                let cpu_live = CpuLiveMetrics {
                    total_utilization_pct: total_cpu,
                    per_core_utilization_pct: per_core_usage,
                    per_core_freq_mhz: per_core_freq,
                    avg_freq_mhz: avg_freq,
                    package_temp_c: acpi_cpu,
                    package_temp_source: if acpi_cpu.is_some() {
                        "ACPI Thermal Zone (WMI)".into()
                    } else {
                        "Unavailable (Requires vendor/kernel MSR driver)".into()
                    },
                    package_power_w: None,
                    context_switches_per_sec: pdh_snap.context_switches_per_sec,
                    interrupts_per_sec: pdh_snap.interrupts_per_sec,
                };

                let win_mem = get_memory_details();
                let total_mem = win_mem
                    .as_ref()
                    .map(|m| m.total_visible_bytes)
                    .unwrap_or_else(|| sys.total_memory());
                let avail_mem = win_mem
                    .as_ref()
                    .map(|m| m.available_bytes)
                    .unwrap_or_else(|| sys.available_memory());
                let used_mem = total_mem.saturating_sub(avail_mem);
                let util_pct = if total_mem > 0 {
                    (used_mem as f64 / total_mem as f64) * 100.0
                } else {
                    0.0
                };

                let mem_live = MemoryLiveMetrics {
                    total_bytes: total_mem,
                    used_bytes: used_mem,
                    available_bytes: avail_mem,
                    cached_bytes: win_mem.as_ref().map(|m| m.system_cache_bytes),
                    committed_bytes: win_mem.as_ref().map(|m| m.commit_total_bytes),
                    commit_limit_bytes: win_mem.as_ref().map(|m| m.commit_limit_bytes),
                    paged_pool_bytes: win_mem.as_ref().map(|m| m.paged_pool_bytes),
                    non_paged_pool_bytes: win_mem.as_ref().map(|m| m.non_paged_pool_bytes),
                    compressed_bytes: None,
                    swap_total_bytes: sys.total_swap(),
                    swap_used_bytes: sys.used_swap(),
                    hardware_reserved_bytes: win_mem.and_then(|m| m.hardware_reserved_bytes),
                    utilization_pct: util_pct,
                };

                let proc_count = sys.processes().len();
                let thread_count: usize = sys
                    .processes()
                    .values()
                    .map(|p| p.tasks().map(|t| t.len()).unwrap_or(1))
                    .sum();
                let self_proc = sys.process(Pid::from_u32(my_pid));
                let self_cpu = self_proc
                    .map(|p| p.cpu_usage() / (cpus.len().max(1) as f32))
                    .unwrap_or(0.0);
                let self_rss = self_proc.map(|p| p.memory()).unwrap_or(0);

                (cpu_live, mem_live, proc_count, thread_count, self_cpu, self_rss)
            };

            let gpus = gpu_provider.sample(&pdh_snap);

            // Aggregate PDH PhysicalDisk IO
            let mut disks_io = Vec::new();
            for (inst, &read_bps) in &pdh_snap.disk_read_bps {
                if inst == "_Total" {
                    continue;
                }
                let write_bps = pdh_snap.disk_write_bps.get(inst).copied().unwrap_or(0.0);
                let active_pct = pdh_snap.disk_active_pct.get(inst).copied().map(|v| v.clamp(0.0, 100.0));
                let resp_ms = pdh_snap.disk_avg_transfer_sec.get(inst).map(|s| s * 1000.0);
                let r_iops = pdh_snap.disk_reads_sec.get(inst).copied();
                let w_iops = pdh_snap.disk_writes_sec.get(inst).copied();
                let phys_idx = inst
                    .split_whitespace()
                    .next()
                    .and_then(|s| s.parse::<u32>().ok());
                let temp_c = phys_idx.and_then(|idx| cached_drive_temps.get(&idx).copied().flatten());
                disks_io.push(DiskLiveIo {
                    id: format!("disk-{inst}"),
                    physical_index: phys_idx,
                    name: format!("PhysicalDrive {inst}"),
                    mount_points: Vec::new(),
                    read_bps,
                    write_bps,
                    active_pct,
                    response_ms: resp_ms,
                    read_iops: r_iops,
                    write_iops: w_iops,
                    temp_c,
                });
            }
            disks_io.sort_by(|a, b| a.id.cmp(&b.id));

            // Network IO
            let mut nets_io = Vec::new();
            if let Some(ref n_list) = networks {
                for (raw_name, data) in n_list {
                    let name = raw_name.to_string_lossy().to_string();
                    let lower = name.to_lowercase();
                    if lower.contains("loopback") {
                        continue;
                    }
                    let rx_tot = data.total_received();
                    let tx_tot = data.total_transmitted();
                    let (prev_rx, prev_tx) = prev_net_totals.get(&name).copied().unwrap_or((rx_tot, tx_tot));
                    let rx_bps = (rx_tot.saturating_sub(prev_rx) as f64) / dt_secs;
                    let tx_bps = (tx_tot.saturating_sub(prev_tx) as f64) / dt_secs;
                    prev_net_totals.insert(name.clone(), (rx_tot, tx_tot));
                    nets_io.push(NetLiveIo {
                        name,
                        rx_bps,
                        tx_bps,
                        rx_total_bytes: rx_tot,
                        tx_total_bytes: tx_tot,
                        link_speed_mbps: None,
                        status: "Active".into(),
                        adapter_type: if lower.contains("wi-fi") || lower.contains("wlan") {
                            "Wi-Fi".into()
                        } else if lower.contains("ethernet") {
                            "Ethernet".into()
                        } else {
                            "Adapter".into()
                        },
                        signal_pct: None,
                    });
                }
            }
            nets_io.sort_by(|a, b| (b.rx_bps + b.tx_bps).partial_cmp(&(a.rx_bps + a.tx_bps)).unwrap_or(std::cmp::Ordering::Equal));

            // Build sensor table with backend min/max/avg
            let mut sensors = Vec::new();
            {
                let mut acc_map = state.sensor_acc.write();
                let mut push_sensor = |id: &str, group: &str, label: &str, cat: &str, unit: &str, val: Option<f64>, src: &str, thresh: Option<f64>| {
                    let (min_v, max_v, avg_v, avail) = if let Some(v) = val {
                        let e = acc_map.entry(id.to_string()).or_insert_with(|| SensorStatsAcc {
                            min: v,
                            max: v,
                            sum: 0.0,
                            count: 0,
                        });
                        e.min = e.min.min(v);
                        e.max = e.max.max(v);
                        e.sum += v;
                        e.count += 1;
                        (Some(e.min), Some(e.max), Some(e.sum / e.count as f64), SensorAvailability::Available)
                    } else {
                        (None, None, None, SensorAvailability::Unavailable)
                    };
                    sensors.push(SensorReading {
                        timestamp_ms: now_ms,
                        hardware_id: group.to_lowercase().replace(' ', "_"),
                        hardware_group: group.to_string(),
                        sensor_id: id.to_string(),
                        label: label.to_string(),
                        category: cat.to_string(),
                        unit: unit.to_string(),
                        value: val,
                        min_value: min_v,
                        max_value: max_v,
                        avg_value: avg_v,
                        source: src.to_string(),
                        availability: avail,
                        error: if val.is_none() {
                            Some("Not exposed by unprivileged Windows/driver interface".into())
                        } else {
                            None
                        },
                        warning_threshold: thresh,
                    });
                };

                push_sensor("cpu.util", "CPU", "Total Utilization", "Utilization", "%", Some(cpu_live.total_utilization_pct), "Windows Sysinfo", Some(92.0));
                push_sensor("cpu.freq", "CPU", "Average Core Clock", "Clock", "MHz", cpu_live.avg_freq_mhz.map(|v| v as f64), "Windows PDH", None);
                push_sensor("cpu.temp", "CPU", "Package / ACPI Thermal Zone", "Temperature", "°C", cpu_live.package_temp_c, &cpu_live.package_temp_source, Some(90.0));
                push_sensor("cpu.power", "CPU", "Package Power", "Power", "W", cpu_live.package_power_w, "Requires Kernel MSR Driver (Disabled)", None);

                for g in &gpus {
                    let grp = format!("GPU: {}", g.name);
                    push_sensor(&format!("{}.temp", g.id), &grp, "GPU Core Temperature", "Temperature", "°C", g.temp_c, &g.source, Some(83.0));
                    push_sensor(&format!("{}.hotspot", g.id), &grp, "GPU Hotspot Temperature", "Temperature", "°C", g.hotspot_temp_c, &g.source, Some(95.0));
                    push_sensor(&format!("{}.mem_temp", g.id), &grp, "GPU Memory Temperature", "Temperature", "°C", g.memory_temp_c, &g.source, Some(95.0));
                    push_sensor(&format!("{}.power", g.id), &grp, "Board Power Draw", "Power", "W", g.power_w, &g.source, None);
                    push_sensor(&format!("{}.fan", g.id), &grp, "Cooling Fan Speed", "Fan", "%", g.fan_pct.map(|v| v as f64), &g.source, None);
                    push_sensor(&format!("{}.clk", g.id), &grp, "Graphics Core Clock", "Clock", "MHz", g.core_clock_mhz.map(|v| v as f64), &g.source, None);
                    push_sensor(&format!("{}.mclk", g.id), &grp, "VRAM Clock", "Clock", "MHz", g.mem_clock_mhz.map(|v| v as f64), &g.source, None);
                }

                for d in &disks_io {
                    push_sensor(&format!("{}.temp", d.id), "Storage", &format!("{} Temperature", d.name), "Temperature", "°C", d.temp_c, "Windows Storage IOCTL", Some(70.0));
                }
                for (idx, (zname, ztemp)) in cached_acpi_temps.iter().enumerate() {
                    push_sensor(&format!("acpi.zone.{idx}"), "Motherboard & ACPI", zname, "Temperature", "°C", Some(*ztemp), "WMI MSAcpi_ThermalZoneTemperature", Some(85.0));
                }
            }

            // Self monitoring
            let (self_priv, self_handles) = get_self_process_win_stats();
            let (gpu_status, gpu_detail) = gpu_provider.health_status();
            let sample_dur = sample_start.elapsed().as_secs_f64() * 1000.0;
            let self_stats = SelfMonitorStats {
                pid: my_pid,
                cpu_pct: self_cpu_pct,
                memory_bytes: self_rss_bytes,
                private_bytes: self_priv,
                thread_count: 8,
                handle_count: self_handles,
                sample_duration_ms: (sample_dur * 100.0).round() / 100.0,
                sample_interval_ms: effective_interval,
                active_providers: vec![
                    ProviderHealth { name: "Sysinfo OS".into(), status: "ok".into(), detail: "Active".into() },
                    ProviderHealth {
                        name: "Windows PDH".into(),
                        status: if pdh.is_some() { "ok" } else { "unavailable" }.into(),
                        detail: if pdh.is_some() { "Performance counters active".into() } else { "PDH init failed".into() },
                    },
                    ProviderHealth { name: "GPU (NVML/DXGI)".into(), status: gpu_status, detail: gpu_detail },
                    ProviderHealth { name: "SQLite Storage".into(), status: "ok".into(), detail: "WAL persistence ready".into() },
                ],
            };

            // Evaluate alerts cleanly (never fire on None/unavailable readings)
            let total_disk_r: f64 = disks_io.iter().map(|d| d.read_bps).sum();
            let total_disk_w: f64 = disks_io.iter().map(|d| d.write_bps).sum();
            let total_net_rx: f64 = nets_io.iter().map(|n| n.rx_bps).sum();
            let total_net_tx: f64 = nets_io.iter().map(|n| n.tx_bps).sum();
            let primary_gpu_temp = gpus.iter().filter_map(|g| g.temp_c).next();
            let primary_gpu_util = gpus.iter().filter_map(|g| g.utilization_pct).next();
            let sys_free_pct = disks
                .as_ref()
                .and_then(|d_list| {
                    d_list
                        .into_iter()
                        .find(|d| d.mount_point().to_string_lossy().starts_with("C:"))
                        .map(|d| {
                            if d.total_space() > 0 {
                                (d.available_space() as f64 / d.total_space() as f64) * 100.0
                            } else {
                                100.0
                            }
                        })
                });

            let mut fired_alerts = Vec::new();
            for rule in &alert_rules {
                if !rule.enabled {
                    continue;
                }
                let (val_opt, breached) = match rule.metric.as_str() {
                    "cpu_pct" => (Some(cpu_live.total_utilization_pct), cpu_live.total_utilization_pct >= rule.threshold),
                    "ram_pct" => (Some(mem_live.utilization_pct), mem_live.utilization_pct >= rule.threshold),
                    "cpu_temp_c" => (cpu_live.package_temp_c, cpu_live.package_temp_c.is_some_and(|t| t >= rule.threshold)),
                    "gpu_temp_c" => (primary_gpu_temp, primary_gpu_temp.is_some_and(|t| t >= rule.threshold)),
                    "disk_free_pct" => (sys_free_pct, sys_free_pct.is_some_and(|p| p <= rule.threshold)),
                    _ => (None, false),
                };

                let Some(val) = val_opt else { continue };
                if breached {
                    let first_seen = *state
                        .alert_breach_since
                        .write()
                        .entry(rule.id.clone())
                        .or_insert(now_ms);
                    let elapsed_s = (now_ms - first_seen) / 1000;
                    if elapsed_s >= rule.min_duration_secs as i64 {
                        let last_fired = state.alert_last_fired.read().get(&rule.id).copied().unwrap_or(0);
                        if (now_ms - last_fired) / 1000 >= rule.cooldown_secs as i64 {
                            state.alert_last_fired.write().insert(rule.id.clone(), now_ms);
                            let ev = AlertEvent {
                                id: format!("alert-{now_ms}-{}", rule.id),
                                rule_id: rule.id.clone(),
                                metric: rule.metric.clone(),
                                message: format!("{} reached {:.1}{} (threshold {:.1}{})", rule.label, val, rule.unit, rule.threshold, rule.unit),
                                value: val,
                                threshold: rule.threshold,
                                severity: rule.severity.clone(),
                                timestamp_ms: now_ms,
                            };
                            fired_alerts.push(ev.clone());
                            let _ = state.db.insert_alert_event(&ev).await;
                            if rule.desktop_notify && state.settings.read().desktop_notifications {
                                let _ = app.notification().builder().title("Vitals Hardware Alert").body(&ev.message).show();
                            }
                        }
                    }
                } else {
                    state.alert_breach_since.write().remove(&rule.id);
                }
            }

            // Active recording batching
            let rec_id_opt = { state.active_recording_id.read().clone() };
            if let Some(rec_id) = rec_id_opt {
                batch_samples.push((
                    rec_id,
                    HistoricalSample {
                        timestamp_ms: now_ms,
                        cpu_pct: cpu_live.total_utilization_pct,
                        gpu_pct: primary_gpu_util,
                        ram_pct: mem_live.utilization_pct,
                        disk_read_bps: total_disk_r,
                        disk_write_bps: total_disk_w,
                        net_rx_bps: total_net_rx,
                        net_tx_bps: total_net_tx,
                        cpu_temp_c: cpu_live.package_temp_c,
                        gpu_temp_c: primary_gpu_temp,
                    },
                ));
                if batch_samples.len() >= 10 {
                    let to_write = std::mem::take(&mut batch_samples);
                    let _ = state.db.insert_samples_batch(&to_write).await;
                }
            } else if !batch_samples.is_empty() {
                let to_write = std::mem::take(&mut batch_samples);
                let _ = state.db.insert_samples_batch(&to_write).await;
            }

            let gaming = GamingMetrics {
                available: false,
                source: "Windows ETW / PresentMon".into(),
                reason: "Frame-time ETW capture requires elevated ETW trace session (Logman / PresentMon service). GPU/CPU/VRAM/Network metrics remain live without DLL injection.".into(),
                fps: None,
                frame_time_ms: None,
                avg_fps: None,
                low_1_pct_fps: None,
                foreground_process: None,
            };

            let tick = TelemetryTick {
                timestamp_ms: now_ms,
                uptime_secs: System::uptime().unwrap_or(0),
                process_count,
                thread_count,
                cpu: cpu_live,
                gpus,
                memory: mem_live,
                disks_io,
                networks_io: nets_io,
                battery: get_battery_status(),
                sensors,
                self_stats,
                gaming,
                recent_alerts: fired_alerts,
            };

            {
                let mut hist = state.ring_history.write();
                if hist.len() >= 900 {
                    hist.pop_front();
                }
                hist.push_back(tick.clone());
            }
            *state.latest_tick.write() = Some(tick.clone());

            let _ = app.emit("telemetry-tick", &tick);
            let _ = &mut gpu_provider;
        }
    });
}
