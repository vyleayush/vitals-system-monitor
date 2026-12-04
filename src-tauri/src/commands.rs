use crate::models::{
    AlertEvent, AlertRule, AppSettings, BenchmarkResult, HardwareInventory, HistoricalSample,
    NetAdapterDetail, PingDiagnosticResult, ProcessDetail, ProcessRow, RecordingSession,
    ServiceEntry, StartupEntry, StorageScanResult, TcpConnectionRow, TelemetryTick, TracerouteHop,
    UdpEndpointRow,
};
use crate::providers::benchmarks::run_benchmark_suite;
use crate::providers::network::{run_ping_diagnostic, run_traceroute_diagnostic};
use crate::providers::processes::{
    inspect_process_detail, list_processes, set_process_affinity, set_process_priority,
    terminate_process_by_pid,
};
use crate::providers::startup_services::{
    control_windows_service, list_startup_entries, list_windows_services, set_service_startup_type,
    set_startup_enabled,
};
use crate::providers::storage::scan_directory;
use crate::sampler::{build_hardware_inventory_blocking, AppState};
use crate::win_api::{
    get_adapters_extended, get_tcp_udp_connections, move_path_to_recycle_bin, open_path_in_explorer,
};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;

#[tauri::command]
pub async fn get_hardware_inventory(state: State<'_, Arc<AppState>>) -> Result<HardwareInventory, String> {
    if let Some(cached) = state.inventory_cache.read().clone() {
        return Ok(cached);
    }
    let sys_clone = state.sys.clone();
    let inv = tokio::task::spawn_blocking(move || {
        let s = sys_clone.read();
        build_hardware_inventory_blocking(&s)
    })
    .await
    .map_err(|e| format!("Inventory task failed: {e}"))?;
    *state.inventory_cache.write() = Some(inv.clone());
    Ok(inv)
}

#[tauri::command]
pub async fn get_telemetry_history(state: State<'_, Arc<AppState>>) -> Result<Vec<TelemetryTick>, String> {
    Ok(state.ring_history.read().iter().cloned().collect())
}

#[tauri::command]
pub async fn reset_sensor_minmax(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    state.reset_sensor_minmax();
    Ok(())
}

#[tauri::command]
pub async fn get_processes(state: State<'_, Arc<AppState>>) -> Result<Vec<ProcessRow>, String> {
    let sys_clone = state.sys.clone();
    tokio::task::spawn_blocking(move || {
        let s = sys_clone.read();
        list_processes(&s)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn inspect_process(
    state: State<'_, Arc<AppState>>,
    pid: u32,
    compute_hash: bool,
) -> Result<ProcessDetail, String> {
    if pid == 0 {
        return Err("System Idle Process (PID 0) cannot be inspected as a user module".into());
    }
    let sys_clone = state.sys.clone();
    tokio::task::spawn_blocking(move || {
        let s = sys_clone.read();
        inspect_process_detail(&s, pid, compute_hash)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn terminate_process(
    state: State<'_, Arc<AppState>>,
    pid: u32,
    include_tree: bool,
) -> Result<u32, String> {
    let sys_clone = state.sys.clone();
    tokio::task::spawn_blocking(move || {
        let s = sys_clone.read();
        terminate_process_by_pid(&s, pid, include_tree)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_process_priority_cmd(
    state: State<'_, Arc<AppState>>,
    pid: u32,
    priority: String,
) -> Result<(), String> {
    let sys_clone = state.sys.clone();
    tokio::task::spawn_blocking(move || {
        let s = sys_clone.read();
        set_process_priority(&s, pid, &priority)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_process_affinity_cmd(
    state: State<'_, Arc<AppState>>,
    pid: u32,
    mask: usize,
) -> Result<(), String> {
    let sys_clone = state.sys.clone();
    tokio::task::spawn_blocking(move || {
        let s = sys_clone.read();
        set_process_affinity(&s, pid, mask)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_in_explorer(path: String) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("Empty path".into());
    }
    open_path_in_explorer(&path)
}

#[tauri::command]
pub async fn list_startup_apps() -> Result<Vec<StartupEntry>, String> {
    tokio::task::spawn_blocking(list_startup_entries)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn toggle_startup_app(
    hive: String,
    key: String,
    value_name: String,
    enabled: bool,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || set_startup_enabled(&hive, &key, &value_name, enabled))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_services() -> Result<Vec<ServiceEntry>, String> {
    tokio::task::spawn_blocking(list_windows_services)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn control_service(name: String, action: String) -> Result<String, String> {
    if name.trim().is_empty() {
        return Err("Invalid service name".into());
    }
    tokio::task::spawn_blocking(move || control_windows_service(&name, &action))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_service_startup(name: String, startup_type: String) -> Result<(), String> {
    if name.trim().is_empty() {
        return Err("Invalid service name".into());
    }
    tokio::task::spawn_blocking(move || set_service_startup_type(&name, &startup_type))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn scan_storage_path(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    root_path: String,
    include_duplicates: bool,
) -> Result<StorageScanResult, String> {
    if let Some(prev) = state.scan_cancel.write().take() {
        prev.store(true, Ordering::Relaxed);
    }
    let cancel = Arc::new(AtomicBool::new(false));
    *state.scan_cancel.write() = Some(cancel.clone());

    let app_clone = app.clone();
    let res = tokio::task::spawn_blocking(move || {
        scan_directory(&root_path, cancel, include_duplicates, move |prog| {
            let _ = app_clone.emit("storage-scan-progress", &prog);
        })
    })
    .await
    .map_err(|e| format!("Scan task failed: {e}"))?;

    *state.scan_cancel.write() = None;
    res
}

#[tauri::command]
pub async fn cancel_storage_scan(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    if let Some(c) = state.scan_cancel.read().as_ref() {
        c.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
pub async fn move_to_recycle_bin(path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || move_path_to_recycle_bin(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_network_adapters() -> Result<Vec<NetAdapterDetail>, String> {
    tokio::task::spawn_blocking(get_adapters_extended)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_network_connections(
    state: State<'_, Arc<AppState>>,
) -> Result<(Vec<TcpConnectionRow>, Vec<UdpEndpointRow>), String> {
    let sys_clone = state.sys.clone();
    tokio::task::spawn_blocking(move || {
        let pid_names: HashMap<u32, String> = {
            let s = sys_clone.read();
            s.processes()
                .iter()
                .map(|(pid, p)| (pid.as_u32(), p.name().to_string_lossy().to_string()))
                .collect()
        };
        get_tcp_udp_connections(&pid_names)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn run_ping(target: String, count: u32) -> Result<PingDiagnosticResult, String> {
    tokio::task::spawn_blocking(move || run_ping_diagnostic(&target, count))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn run_traceroute(target: String, max_hops: u8) -> Result<Vec<TracerouteHop>, String> {
    tokio::task::spawn_blocking(move || run_traceroute_diagnostic(&target, max_hops))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn run_benchmark(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    suite: String,
    temp_limit_c: f64,
) -> Result<BenchmarkResult, String> {
    if let Some(prev) = state.bench_cancel.write().take() {
        prev.store(true, Ordering::Relaxed);
    }
    let cancel = Arc::new(AtomicBool::new(false));
    *state.bench_cancel.write() = Some(cancel.clone());

    let latest_tick = state.latest_tick.clone();
    let app_clone = app.clone();
    let suite_clone = suite.clone();
    let res = tokio::task::spawn_blocking(move || {
        let suite_emit = suite_clone.clone();
        run_benchmark_suite(
            &suite_clone,
            cancel,
            temp_limit_c.clamp(65.0, 105.0),
            move || latest_tick.read().as_ref().and_then(|t| t.cpu.package_temp_c),
            move |pct, msg| {
                let _ = app_clone.emit(
                    "benchmark-progress",
                    serde_json::json!({ "suite": suite_emit, "progress": pct, "status": msg }),
                );
            },
        )
    })
    .await
    .map_err(|e| format!("Benchmark task failed: {e}"))?;

    *state.bench_cancel.write() = None;
    if let Ok(ref b) = res {
        let _ = state.db.save_benchmark(b).await;
    }
    res
}

#[tauri::command]
pub async fn cancel_benchmark(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    if let Some(c) = state.bench_cancel.read().as_ref() {
        c.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
pub async fn list_benchmarks(state: State<'_, Arc<AppState>>) -> Result<Vec<BenchmarkResult>, String> {
    state.db.list_benchmarks().await
}

#[tauri::command]
pub async fn start_recording(
    state: State<'_, Arc<AppState>>,
    name: String,
    resources: Vec<String>,
) -> Result<RecordingSession, String> {
    let now_ms = chrono::Utc::now().timestamp_millis();
    let session = RecordingSession {
        id: format!("rec-{now_ms}"),
        name: if name.trim().is_empty() {
            format!("Session {}", chrono::Local::now().format("%Y-%m-%d %H:%M"))
        } else {
            name.trim().to_string()
        },
        started_at_ms: now_ms,
        ended_at_ms: None,
        interval_ms: state.sampling_interval_ms.load(Ordering::Relaxed),
        sample_count: 0,
        resources,
    };
    state.db.create_session(&session).await?;
    *state.active_recording_id.write() = Some(session.id.clone());
    Ok(session)
}

#[tauri::command]
pub async fn stop_recording(state: State<'_, Arc<AppState>>) -> Result<Option<String>, String> {
    let prev = state.active_recording_id.write().take();
    if let Some(ref id) = prev {
        state
            .db
            .finish_session(id, chrono::Utc::now().timestamp_millis())
            .await?;
    }
    Ok(prev)
}

#[tauri::command]
pub async fn list_recordings(state: State<'_, Arc<AppState>>) -> Result<Vec<RecordingSession>, String> {
    state.db.list_sessions().await
}

#[tauri::command]
pub async fn get_recording_samples(
    state: State<'_, Arc<AppState>>,
    session_id: String,
) -> Result<Vec<HistoricalSample>, String> {
    state.db.get_session_samples(&session_id).await
}

#[tauri::command]
pub async fn delete_recording(
    state: State<'_, Arc<AppState>>,
    session_id: String,
) -> Result<(), String> {
    state.db.delete_session(&session_id).await
}

#[tauri::command]
pub async fn export_recording_csv(
    state: State<'_, Arc<AppState>>,
    session_id: String,
) -> Result<String, String> {
    let samples = state.db.get_session_samples(&session_id).await?;
    let mut wtr = csv::Writer::from_writer(vec![]);
    wtr.write_record([
        "timestamp_ms",
        "cpu_pct",
        "gpu_pct",
        "ram_pct",
        "disk_read_bps",
        "disk_write_bps",
        "net_rx_bps",
        "net_tx_bps",
        "cpu_temp_c",
        "gpu_temp_c",
    ])
    .map_err(|e| e.to_string())?;
    for s in samples {
        wtr.write_record([
            s.timestamp_ms.to_string(),
            format!("{:.2}", s.cpu_pct),
            s.gpu_pct.map(|v| format!("{v:.2}")).unwrap_or_default(),
            format!("{:.2}", s.ram_pct),
            format!("{:.0}", s.disk_read_bps),
            format!("{:.0}", s.disk_write_bps),
            format!("{:.0}", s.net_rx_bps),
            format!("{:.0}", s.net_tx_bps),
            s.cpu_temp_c.map(|v| format!("{v:.1}")).unwrap_or_default(),
            s.gpu_temp_c.map(|v| format!("{v:.1}")).unwrap_or_default(),
        ])
        .map_err(|e| e.to_string())?;
    }
    let data = wtr.into_inner().map_err(|e| e.to_string())?;
    String::from_utf8(data).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_alert_rules(state: State<'_, Arc<AppState>>) -> Result<Vec<AlertRule>, String> {
    state.db.list_alert_rules().await
}

#[tauri::command]
pub async fn update_alert_rule(
    state: State<'_, Arc<AppState>>,
    rule: AlertRule,
) -> Result<(), String> {
    state.db.upsert_alert_rule(&rule).await
}

#[tauri::command]
pub async fn list_alert_events(state: State<'_, Arc<AppState>>) -> Result<Vec<AlertEvent>, String> {
    state.db.list_alert_events().await
}

#[tauri::command]
pub async fn get_settings(state: State<'_, Arc<AppState>>) -> Result<AppSettings, String> {
    Ok(state.settings.read().clone())
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let mut clean = settings;
    clean.sampling_interval_ms = clean.sampling_interval_ms.clamp(250, 5000);
    clean.glass_intensity = clean.glass_intensity.clamp(0.0, 1.0);
    clean.mini_opacity = clean.mini_opacity.clamp(0.35, 1.0);
    state
        .sampling_interval_ms
        .store(clean.sampling_interval_ms, Ordering::Relaxed);
    *state.settings.write() = clean.clone();
    state.db.save_settings(&clean).await?;

    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.set_always_on_top(clean.always_on_top);
    }
    if let Some(mini_win) = app.get_webview_window("mini") {
        let _ = mini_win.set_ignore_cursor_events(clean.mini_click_through);
    }

    // Apply autostart preference cleanly
    let autostart = app.autolaunch();
    if clean.launch_at_startup {
        let _ = autostart.enable();
    } else {
        let _ = autostart.disable();
    }

    let _ = app.emit("settings-updated", &clean);
    Ok(clean)
}

#[tauri::command]
pub async fn export_hardware_report(
    state: State<'_, Arc<AppState>>,
    redact_identifiers: bool,
) -> Result<String, String> {
    let mut inv = get_hardware_inventory(state).await?;
    if redact_identifiers {
        inv.os.hostname = "REDACTED-HOST".into();
        for s in &mut inv.storage {
            s.serial_redacted = "REDACTED".into();
        }
    }
    serde_json::to_string_pretty(&inv).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn toggle_mini_monitor(app: AppHandle, show: Option<bool>) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("mini") {
        let visible = win.is_visible().unwrap_or(false);
        let next = show.unwrap_or(!visible);
        if next {
            win.show().map_err(|e| e.to_string())?;
            let _ = win.set_focus();
        } else {
            win.hide().map_err(|e| e.to_string())?;
        }
        return Ok(next);
    }

    let mini = tauri::WebviewWindowBuilder::new(
        &app,
        "mini",
        tauri::WebviewUrl::App("index.html?mode=mini".into()),
    )
    .title("Vitals Mini Monitor")
    .inner_size(340.0, 128.0)
    .min_inner_size(240.0, 96.0)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(true)
    .build()
    .map_err(|e| format!("Failed to create mini monitor window: {e}"))?;
    let _ = mini.show();
    Ok(true)
}

#[tauri::command]
pub async fn set_mini_click_through(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    enabled: bool,
) -> Result<(), String> {
    {
        let mut s = state.settings.write();
        s.mini_click_through = enabled;
    }
    let clean = state.settings.read().clone();
    let _ = state.db.save_settings(&clean).await;
    if let Some(win) = app.get_webview_window("mini") {
        win.set_ignore_cursor_events(enabled)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn save_text_file(path: String, content: String) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("Empty output path".into());
    }
    std::fs::write(&path, content).map_err(|e| format!("Failed to write file: {e}"))
}
