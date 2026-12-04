mod commands;
mod database;
mod models;
mod providers;
mod sampler;
mod win_api;

use database::Database;
use sampler::{spawn_telemetry_loop, AppState};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt::init();

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let db = tauri::async_runtime::block_on(Database::init())
                .map_err(|e| std::io::Error::other(e))?;
            let db = Arc::new(db);
            let settings = tauri::async_runtime::block_on(db.load_settings());
            let geom = tauri::async_runtime::block_on(db.load_window_geometry());
            let state = Arc::new(AppState::new(db.clone(), settings.clone()));
            app.manage(state.clone());

            // Restore remembered main window position & dimensions
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.set_always_on_top(settings.always_on_top);
                if let Some((x, y, w, h, maximized)) = geom {
                    if w >= 960 && h >= 640 && x > -4000 && y > -4000 {
                        let _ = main_win.set_size(PhysicalSize::new(w, h));
                        let _ = main_win.set_position(PhysicalPosition::new(x, y));
                        if maximized {
                            let _ = main_win.maximize();
                        }
                    }
                }
            }

            // Build native System Tray menu
            let open_item = MenuItem::with_id(app, "tray_open", "Open Vitals", true, None::<&str>)?;
            let mini_item = MenuItem::with_id(
                app,
                "tray_mini",
                "Toggle Mini Monitor",
                true,
                None::<&str>,
            )?;
            let restore_click_item = MenuItem::with_id(
                app,
                "tray_restore_click",
                "Restore Mini Monitor Interaction",
                true,
                None::<&str>,
            )?;
            let rec_item = MenuItem::with_id(
                app,
                "tray_record",
                "Start / Stop Recording",
                true,
                None::<&str>,
            )?;
            let settings_item =
                MenuItem::with_id(app, "tray_settings", "Settings", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "tray_quit", "Exit Vitals", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[
                    &open_item,
                    &mini_item,
                    &restore_click_item,
                    &rec_item,
                    &settings_item,
                    &quit_item,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::with_id("vitals-tray")
                .menu(&menu)
                .tooltip("Vitals — Native System Monitor")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "tray_open" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                    "tray_mini" => {
                        let handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = commands::toggle_mini_monitor(handle, None).await;
                        });
                    }
                    "tray_restore_click" => {
                        if let Some(w) = app.get_webview_window("mini") {
                            let _ = w.set_ignore_cursor_events(false);
                            let _ = w.show();
                        }
                        let st = app.state::<Arc<AppState>>();
                        st.settings.write().mini_click_through = false;
                        let _ = app.emit("mini-clickthrough-restored", ());
                    }
                    "tray_record" => {
                        let _ = app.emit("tray-toggle-recording", ());
                    }
                    "tray_settings" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                        let _ = app.emit("navigate-route", "settings");
                    }
                    "tray_quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            spawn_telemetry_loop(app.handle().clone(), state);
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            let state = window.state::<Arc<AppState>>();
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    let minimize_to_tray = state.settings.read().minimize_to_tray;
                    if minimize_to_tray {
                        api.prevent_close();
                        let _ = window.hide();
                        state.is_minimized.store(true, Ordering::Relaxed);
                    }
                }
                WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
                    let minimized = window.is_minimized().unwrap_or(false);
                    state.is_minimized.store(minimized, Ordering::Relaxed);
                    if !minimized {
                        if let (Ok(pos), Ok(size)) = (window.outer_position(), window.outer_size()) {
                            let max = window.is_maximized().unwrap_or(false);
                            let db = state.db.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = db
                                    .save_window_geometry(pos.x, pos.y, size.width, size.height, max)
                                    .await;
                            });
                        }
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_hardware_inventory,
            commands::get_telemetry_history,
            commands::reset_sensor_minmax,
            commands::get_processes,
            commands::inspect_process,
            commands::terminate_process,
            commands::set_process_priority_cmd,
            commands::set_process_affinity_cmd,
            commands::open_in_explorer,
            commands::list_startup_apps,
            commands::toggle_startup_app,
            commands::list_services,
            commands::control_service,
            commands::set_service_startup,
            commands::scan_storage_path,
            commands::cancel_storage_scan,
            commands::move_to_recycle_bin,
            commands::list_network_adapters,
            commands::list_network_connections,
            commands::run_ping,
            commands::run_traceroute,
            commands::run_benchmark,
            commands::cancel_benchmark,
            commands::list_benchmarks,
            commands::start_recording,
            commands::stop_recording,
            commands::list_recordings,
            commands::get_recording_samples,
            commands::delete_recording,
            commands::export_recording_csv,
            commands::list_alert_rules,
            commands::update_alert_rule,
            commands::list_alert_events,
            commands::get_settings,
            commands::update_settings,
            commands::export_hardware_report,
            commands::toggle_mini_monitor,
            commands::set_mini_click_through,
            commands::save_text_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Vitals application");
}
