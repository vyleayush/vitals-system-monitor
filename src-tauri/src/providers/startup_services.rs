//! Startup applications (Registry Run + StartupApproved + Startup folder) and Windows Service Control Manager (SCM).

use crate::models::{ServiceEntry, StartupEntry};
use crate::win_api::{from_wide_slice, to_wide_null, verify_file_signature};
use std::collections::HashMap;
use std::path::PathBuf;
use windows::core::PCWSTR;
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY,
    HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WRITE, REG_BINARY, REG_SZ, REG_VALUE_TYPE,
};
use windows::Win32::System::Services::{
    ChangeServiceConfigW, CloseServiceHandle, ControlService, EnumServicesStatusExW,
    OpenSCManagerW, OpenServiceW, QueryServiceConfig2W, QueryServiceConfigW, StartServiceW,
    ENUM_SERVICE_STATUS_PROCESSW, QUERY_SERVICE_CONFIGW, SC_ENUM_PROCESS_INFO,
    SC_MANAGER_ENUMERATE_SERVICE, SERVICE_AUTO_START, SERVICE_CHANGE_CONFIG,
    SERVICE_CONFIG_DESCRIPTION, SERVICE_CONTROL_STOP, SERVICE_DEMAND_START, SERVICE_DESCRIPTIONW,
    SERVICE_DISABLED, SERVICE_NO_CHANGE, SERVICE_QUERY_CONFIG, SERVICE_START, SERVICE_STATE_ALL,
    SERVICE_STATUS, SERVICE_STOP, SERVICE_WIN32,
};

const CRITICAL_STARTUP_NAMES: &[&str] = &[
    "securityhealth",
    "windowsdefender",
    "ctfmon",
    "rtkauduservice",
];

const PROTECTED_SERVICES: &[&str] = &[
    "rpcss",
    "dcomlaunch",
    "lsm",
    "samss",
    "plugplay",
    "power",
    "eventlog",
    "windefend",
    "mpssvc",
    "bfe",
    "wininit",
    "trustedinstaller",
    "wuauserv",
    "cryptsvc",
    "dhcp",
    "dnscache",
    "nsi",
    "vgk",
    "vgc",
];

pub fn list_startup_entries() -> Vec<StartupEntry> {
    let mut entries = Vec::new();
    let approved_hkcu = read_startup_approved(
        HKEY_CURRENT_USER,
        "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run",
    );
    let approved_hklm = read_startup_approved(
        HKEY_LOCAL_MACHINE,
        "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run",
    );
    let approved_hklm32 = read_startup_approved(
        HKEY_LOCAL_MACHINE,
        "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32",
    );

    collect_run_key(
        HKEY_CURRENT_USER,
        "HKCU",
        "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run",
        "HKCU\\...\\Run",
        &approved_hkcu,
        &mut entries,
    );
    collect_run_key(
        HKEY_LOCAL_MACHINE,
        "HKLM",
        "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run",
        "HKLM\\...\\Run",
        &approved_hklm,
        &mut entries,
    );
    collect_run_key(
        HKEY_LOCAL_MACHINE,
        "HKLM",
        "SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run",
        "HKLM\\WOW6432Node\\...\\Run",
        &approved_hklm32,
        &mut entries,
    );

    // User Startup folder
    if let Some(appdata) = dirs::data_dir() {
        let startup_dir = appdata.join("Microsoft\\Windows\\Start Menu\\Programs\\Startup");
        if let Ok(rd) = std::fs::read_dir(&startup_dir) {
            for ent in rd.flatten() {
                let p = ent.path();
                if p.is_file() {
                    let fname = ent.file_name().to_string_lossy().to_string();
                    if fname.eq_ignore_ascii_case("desktop.ini") {
                        continue;
                    }
                    let path_str = p.to_string_lossy().to_string();
                    entries.push(StartupEntry {
                        id: format!("folder:{fname}"),
                        name: fname.trim_end_matches(".lnk").to_string(),
                        publisher: None,
                        location: "Startup Folder".into(),
                        registry_hive: None,
                        registry_key: None,
                        value_name: None,
                        command: path_str.clone(),
                        exe_path: path_str,
                        enabled: true,
                        signature_status: "Shortcut".into(),
                        is_critical_os: false,
                    });
                }
            }
        }
    }

    entries.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    entries
}

fn read_startup_approved(root: HKEY, subkey: &str) -> HashMap<String, bool> {
    let mut map = HashMap::new();
    let wide = to_wide_null(subkey);
    let mut hkey = HKEY::default();
    if unsafe { RegOpenKeyExW(root, PCWSTR(wide.as_ptr()), Some(0), KEY_READ, &mut hkey) }.is_err() {
        return map;
    }

    let mut idx = 0u32;
    loop {
        let mut name_buf = [0u16; 256];
        let mut name_len = name_buf.len() as u32;
        let mut val_type = 0u32;
        let mut data_buf = [0u8; 32];
        let mut data_len = data_buf.len() as u32;
        let rc = unsafe {
            RegEnumValueW(
                hkey,
                idx,
                Some(windows::core::PWSTR(name_buf.as_mut_ptr())),
                &mut name_len,
                None,
                Some(&mut val_type),
                Some(data_buf.as_mut_ptr()),
                Some(&mut data_len),
            )
        };
        if rc.is_err() {
            break;
        }
        let name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
        if data_len >= 1 {
            // Even first byte (0x02, 0x06) means enabled; 0x03 or odd means disabled
            let enabled = (data_buf[0] % 2) == 0;
            map.insert(name, enabled);
        }
        idx += 1;
    }
    unsafe {
        let _ = RegCloseKey(hkey);
    }
    map
}

fn collect_run_key(
    root: HKEY,
    hive_name: &str,
    subkey: &str,
    location_label: &str,
    approved: &HashMap<String, bool>,
    out: &mut Vec<StartupEntry>,
) {
    let wide = to_wide_null(subkey);
    let mut hkey = HKEY::default();
    if unsafe { RegOpenKeyExW(root, PCWSTR(wide.as_ptr()), Some(0), KEY_READ, &mut hkey) }.is_err() {
        return;
    }

    let mut idx = 0u32;
    loop {
        let mut name_buf = [0u16; 256];
        let mut name_len = name_buf.len() as u32;
        let mut val_type = 0u32;
        let mut data_buf = [0u8; 2048];
        let mut data_len = data_buf.len() as u32;

        let rc = unsafe {
            RegEnumValueW(
                hkey,
                idx,
                Some(windows::core::PWSTR(name_buf.as_mut_ptr())),
                &mut name_len,
                None,
                Some(&mut val_type),
                Some(data_buf.as_mut_ptr()),
                Some(&mut data_len),
            )
        };
        if rc.is_err() {
            break;
        }

        let name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
        if val_type == REG_SZ.0 || val_type == 2 {
            let u16_slice = unsafe {
                std::slice::from_raw_parts(data_buf.as_ptr() as *const u16, (data_len as usize) / 2)
            };
            let cmd = from_wide_slice(u16_slice);
            let exe = extract_exe_from_command(&cmd);
            let enabled = approved.get(&name).copied().unwrap_or(true);
            let is_crit = CRITICAL_STARTUP_NAMES
                .iter()
                .any(|c| name.to_lowercase().contains(c));
            let sig = if PathBuf::from(&exe).exists() {
                verify_file_signature(&exe)
            } else {
                "Unavailable".into()
            };

            out.push(StartupEntry {
                id: format!("{hive_name}:{subkey}:{name}"),
                name: name.clone(),
                publisher: None,
                location: location_label.to_string(),
                registry_hive: Some(hive_name.to_string()),
                registry_key: Some(subkey.to_string()),
                value_name: Some(name),
                command: cmd,
                exe_path: exe,
                enabled,
                signature_status: sig,
                is_critical_os: is_crit,
            });
        }
        idx += 1;
    }
    unsafe {
        let _ = RegCloseKey(hkey);
    }
}

fn extract_exe_from_command(cmd: &str) -> String {
    let trimmed = cmd.trim();
    if let Some(rest) = trimmed.strip_prefix('"') {
        if let Some(end) = rest.find('"') {
            return expand_env_vars(&rest[..end]);
        }
    }
    let first = trimmed.split_whitespace().next().unwrap_or(trimmed);
    expand_env_vars(first)
}

fn expand_env_vars(s: &str) -> String {
    let mut out = s.to_string();
    for (k, v) in std::env::vars() {
        let pat = format!("%{k}%");
        if out.to_lowercase().contains(&pat.to_lowercase()) {
            // Case-insensitive replace
            let lower = out.to_lowercase();
            if let Some(pos) = lower.find(&pat.to_lowercase()) {
                out.replace_range(pos..pos + pat.len(), &v);
            }
        }
    }
    out
}

pub fn set_startup_enabled(
    hive: &str,
    key: &str,
    value_name: &str,
    enabled: bool,
) -> Result<(), String> {
    if CRITICAL_STARTUP_NAMES
        .iter()
        .any(|c| value_name.to_lowercase().contains(c))
        && !enabled
    {
        return Err("Critical Windows startup entry cannot be disabled".into());
    }

    let root = match hive {
        "HKCU" => HKEY_CURRENT_USER,
        "HKLM" => HKEY_LOCAL_MACHINE,
        _ => return Err("Unsupported registry hive".into()),
    };

    let approved_path = if key.contains("WOW6432Node") {
        "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32"
    } else {
        "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run"
    };

    let wide_key = to_wide_null(approved_path);
    let mut hkey = HKEY::default();
    let open_rc = unsafe {
        RegOpenKeyExW(root, PCWSTR(wide_key.as_ptr()), Some(0), KEY_READ | KEY_WRITE, &mut hkey)
    };
    if open_rc.is_err() {
        return Err(format!(
            "Permission denied opening StartupApproved ({hive}): {}",
            open_rc.0
        ));
    }

    let wide_val = to_wide_null(value_name);
    let mut existing = [0u8; 12];
    let mut existing_len = 12u32;
    let mut ty = REG_VALUE_TYPE::default();
    let _ = unsafe {
        RegQueryValueExW(
            hkey,
            PCWSTR(wide_val.as_ptr()),
            None,
            Some(&mut ty),
            Some(existing.as_mut_ptr()),
            Some(&mut existing_len),
        )
    };

    let mut payload = [0u8; 12];
    if enabled {
        payload[0] = 0x02;
    } else {
        payload[0] = 0x03;
    }
    let res = unsafe { RegSetValueExW(hkey, PCWSTR(wide_val.as_ptr()), Some(0), REG_BINARY, Some(&payload)) };
    unsafe {
        let _ = RegCloseKey(hkey);
    }
    if res.is_ok() {
        Ok(())
    } else {
        Err(format!(
            "Failed to update startup state (may require elevation for HKLM): {}",
            res.0
        ))
    }
}

pub fn list_windows_services() -> Result<Vec<ServiceEntry>, String> {
    // SAFETY: Read-only enumeration of SCM services.
    let scm = unsafe { OpenSCManagerW(PCWSTR::null(), PCWSTR::null(), SC_MANAGER_ENUMERATE_SERVICE) }
        .map_err(|e| format!("OpenSCManagerW failed: {e}"))?;

    let mut bytes_needed = 0u32;
    let mut count = 0u32;
    let mut resume = 0u32;
    let _ = unsafe {
        EnumServicesStatusExW(
            scm,
            SC_ENUM_PROCESS_INFO,
            SERVICE_WIN32,
            SERVICE_STATE_ALL,
            None,
            &mut bytes_needed,
            &mut count,
            Some(&mut resume),
            PCWSTR::null(),
        )
    };

    let mut buf = vec![0u8; bytes_needed.max(4096) as usize];
    resume = 0;
    let ok = unsafe {
        EnumServicesStatusExW(
            scm,
            SC_ENUM_PROCESS_INFO,
            SERVICE_WIN32,
            SERVICE_STATE_ALL,
            Some(&mut buf),
            &mut bytes_needed,
            &mut count,
            Some(&mut resume),
            PCWSTR::null(),
        )
    };
    if ok.is_err() {
        unsafe {
            let _ = CloseServiceHandle(scm);
        }
        return Err("Failed to enumerate Windows services".into());
    }

    let items = unsafe {
        std::slice::from_raw_parts(
            buf.as_ptr() as *const ENUM_SERVICE_STATUS_PROCESSW,
            count as usize,
        )
    };

    let mut out = Vec::with_capacity(items.len());
    for item in items {
        let name = unsafe { item.lpServiceName.to_string().unwrap_or_default() };
        let display_name = unsafe { item.lpDisplayName.to_string().unwrap_or_default() };
        let status = match item.ServiceStatusProcess.dwCurrentState.0 {
            1 => "Stopped",
            2 => "Starting",
            3 => "Stopping",
            4 => "Running",
            5 => "Continuing",
            6 => "Pausing",
            7 => "Paused",
            _ => "Unknown",
        }
        .to_string();
        let pid = if item.ServiceStatusProcess.dwProcessId > 0 {
            Some(item.ServiceStatusProcess.dwProcessId)
        } else {
            None
        };

        let (startup_type, service_account, dependencies, description) =
            query_service_metadata(scm, &name);
        let is_protected = PROTECTED_SERVICES
            .iter()
            .any(|&p| name.eq_ignore_ascii_case(p));

        out.push(ServiceEntry {
            name,
            display_name,
            description,
            status,
            startup_type,
            pid,
            dependencies,
            service_account,
            is_protected,
        });
    }

    unsafe {
        let _ = CloseServiceHandle(scm);
    }
    out.sort_by(|a, b| a.display_name.to_lowercase().cmp(&b.display_name.to_lowercase()));
    Ok(out)
}

fn query_service_metadata(
    scm: windows::Win32::System::Services::SC_HANDLE,
    name: &str,
) -> (String, Option<String>, Vec<String>, String) {
    let wide = to_wide_null(name);
    let Ok(svc) = (unsafe { OpenServiceW(scm, PCWSTR(wide.as_ptr()), SERVICE_QUERY_CONFIG) }) else {
        return ("Unknown".into(), None, Vec::new(), String::new());
    };

    let mut startup = "Manual".to_string();
    let mut account = None;
    let mut deps = Vec::new();
    let mut desc = String::new();

    let mut needed = 0u32;
    let _ = unsafe { QueryServiceConfigW(svc, None, 0, &mut needed) };
    if needed > 0 && needed < 65536 {
        let mut cbuf = vec![0u8; needed as usize];
        if unsafe {
            QueryServiceConfigW(
                svc,
                Some(cbuf.as_mut_ptr() as *mut QUERY_SERVICE_CONFIGW),
                needed,
                &mut needed,
            )
        }
        .is_ok()
        {
            let cfg = unsafe { &*(cbuf.as_ptr() as *const QUERY_SERVICE_CONFIGW) };
            startup = match cfg.dwStartType.0 {
                2 => "Automatic",
                3 => "Manual",
                4 => "Disabled",
                0 | 1 => "Boot / System",
                _ => "Other",
            }
            .to_string();
            if !cfg.lpServiceStartName.is_null() {
                account = unsafe { cfg.lpServiceStartName.to_string().ok() };
            }
            if !cfg.lpDependencies.is_null() {
                // Double-null-terminated multi-sz
                let mut ptr = cfg.lpDependencies.0;
                loop {
                    let mut len = 0usize;
                    while unsafe { *ptr.add(len) } != 0 {
                        len += 1;
                    }
                    if len == 0 {
                        break;
                    }
                    let slice = unsafe { std::slice::from_raw_parts(ptr, len) };
                    deps.push(String::from_utf16_lossy(slice));
                    ptr = unsafe { ptr.add(len + 1) };
                }
            }
        }
    }

    let mut dneeded = 0u32;
    let _ = unsafe { QueryServiceConfig2W(svc, SERVICE_CONFIG_DESCRIPTION, None, &mut dneeded) };
    if dneeded > 0 && dneeded < 65536 {
        let mut dbuf = vec![0u8; dneeded as usize];
        if unsafe {
            QueryServiceConfig2W(svc, SERVICE_CONFIG_DESCRIPTION, Some(&mut dbuf), &mut dneeded)
        }
        .is_ok()
        {
            let d = unsafe { &*(dbuf.as_ptr() as *const SERVICE_DESCRIPTIONW) };
            if !d.lpDescription.is_null() {
                desc = unsafe { d.lpDescription.to_string().unwrap_or_default() };
            }
        }
    }

    unsafe {
        let _ = CloseServiceHandle(svc);
    }
    (startup, account, deps, desc)
}

pub fn control_windows_service(name: &str, action: &str) -> Result<String, String> {
    if PROTECTED_SERVICES
        .iter()
        .any(|&p| name.eq_ignore_ascii_case(p))
        && (action == "stop" || action == "restart")
    {
        return Err(format!(
            "Refused to stop protected core Windows service '{name}'"
        ));
    }

    let scm = unsafe { OpenSCManagerW(PCWSTR::null(), PCWSTR::null(), SC_MANAGER_ENUMERATE_SERVICE) }
        .map_err(|e| format!("OpenSCManagerW failed: {e}"))?;
    let wide = to_wide_null(name);
    let access = match action {
        "start" => SERVICE_START,
        "stop" => SERVICE_STOP,
        "restart" => SERVICE_START | SERVICE_STOP,
        _ => {
            unsafe { let _ = CloseServiceHandle(scm); }
            return Err(format!("Unsupported service action: {action}"));
        }
    };

    let svc = unsafe { OpenServiceW(scm, PCWSTR(wide.as_ptr()), access) }.map_err(|e| {
        unsafe { let _ = CloseServiceHandle(scm); }
        format!("Permission denied opening service '{name}' (may require Administrator privileges): {e}")
    })?;

    let result = match action {
        "start" => unsafe { StartServiceW(svc, None) }
            .map(|_| format!("Started service {name}"))
            .map_err(|e| format!("StartServiceW failed: {e}")),
        "stop" => {
            let mut status = SERVICE_STATUS::default();
            unsafe { ControlService(svc, SERVICE_CONTROL_STOP, &mut status) }
                .map(|_| format!("Stopped service {name}"))
                .map_err(|e| format!("ControlService(STOP) failed: {e}"))
        }
        "restart" => {
            let mut status = SERVICE_STATUS::default();
            let _ = unsafe { ControlService(svc, SERVICE_CONTROL_STOP, &mut status) };
            std::thread::sleep(std::time::Duration::from_millis(600));
            unsafe { StartServiceW(svc, None) }
                .map(|_| format!("Restarted service {name}"))
                .map_err(|e| format!("Restart failed: {e}"))
        }
        _ => Err("Invalid action".into()),
    };

    unsafe {
        let _ = CloseServiceHandle(svc);
        let _ = CloseServiceHandle(scm);
    }
    result
}

pub fn set_service_startup_type(name: &str, startup_type: &str) -> Result<(), String> {
    if PROTECTED_SERVICES
        .iter()
        .any(|&p| name.eq_ignore_ascii_case(p))
        && startup_type == "Disabled"
    {
        return Err(format!("Protected Windows service '{name}' cannot be disabled"));
    }
    let st = match startup_type {
        "Automatic" => SERVICE_AUTO_START,
        "Manual" => SERVICE_DEMAND_START,
        "Disabled" => SERVICE_DISABLED,
        _ => return Err(format!("Unsupported startup type: {startup_type}")),
    };
    let scm = unsafe { OpenSCManagerW(PCWSTR::null(), PCWSTR::null(), SC_MANAGER_ENUMERATE_SERVICE) }
        .map_err(|e| format!("OpenSCManagerW failed: {e}"))?;
    let wide = to_wide_null(name);
    let svc = unsafe { OpenServiceW(scm, PCWSTR(wide.as_ptr()), SERVICE_CHANGE_CONFIG) }.map_err(|e| {
        unsafe { let _ = CloseServiceHandle(scm); }
        format!("Permission denied changing config for '{name}': {e}")
    })?;

    let res = unsafe {
        ChangeServiceConfigW(
            svc,
            windows::Win32::System::Services::ENUM_SERVICE_TYPE(SERVICE_NO_CHANGE),
            st,
            windows::Win32::System::Services::SERVICE_ERROR(SERVICE_NO_CHANGE),
            PCWSTR::null(),
            PCWSTR::null(),
            None,
            PCWSTR::null(),
            PCWSTR::null(),
            PCWSTR::null(),
            PCWSTR::null(),
        )
    };
    unsafe {
        let _ = CloseServiceHandle(svc);
        let _ = CloseServiceHandle(scm);
    }
    res.map_err(|e| format!("ChangeServiceConfigW failed: {e}"))
}
