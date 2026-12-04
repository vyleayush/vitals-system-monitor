//! Process management and Process Explorer-grade inspection using `sysinfo` and permission-aware Win32 APIs.

use crate::models::{
    ProcessDetail, ProcessModuleInfo, ProcessRow, ProcessThreadInfo, TcpConnectionRow,
};
use crate::win_api::{get_tcp_udp_connections, verify_file_signature};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use sysinfo::{Pid, ProcessStatus, System};
use windows::Win32::Foundation::{CloseHandle, MAX_PATH};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD, THREADENTRY32,
};
use windows::Win32::System::ProcessStatus::{EnumProcessModulesEx, GetModuleBaseNameW, GetModuleFileNameExW, GetModuleInformation, LIST_MODULES_ALL, MODULEINFO};
use windows::Win32::System::Threading::{
    GetPriorityClass, GetProcessHandleCount, IsWow64Process2, OpenProcess, SetPriorityClass,
    SetProcessAffinityMask, TerminateProcess, ABOVE_NORMAL_PRIORITY_CLASS,
    BELOW_NORMAL_PRIORITY_CLASS, HIGH_PRIORITY_CLASS, IDLE_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION, PROCESS_TERMINATE,
    PROCESS_VM_READ, REALTIME_PRIORITY_CLASS,
};
use windows::Win32::System::SystemInformation::{IMAGE_FILE_MACHINE, IMAGE_FILE_MACHINE_UNKNOWN};

const CRITICAL_OS_NAMES: &[&str] = &[
    "system",
    "system idle process",
    "registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "services.exe",
    "lsass.exe",
    "lsaiso.exe",
    "svchost.exe",
    "winlogon.exe",
    "dwm.exe",
    "fontdrvhost.exe",
    "memory compression",
];

pub fn is_protected_process(pid: u32, name: &str) -> bool {
    if pid <= 4 || pid == std::process::id() {
        return true;
    }
    let lower = name.to_lowercase();
    CRITICAL_OS_NAMES.iter().any(|&p| lower == p)
}

pub fn list_processes(sys: &System) -> Vec<ProcessRow> {
    let now_unix = chrono::Utc::now().timestamp().max(0) as u64;
    let logical_cpus = sys.cpus().len().max(1) as f32;
    let mut rows = Vec::with_capacity(sys.processes().len());

    for (&pid, proc_) in sys.processes() {
        let pid_u32 = pid.as_u32();
        let ppid = proc_.parent().map(|p| p.as_u32()).unwrap_or(0);
        let name = proc_.name().to_string_lossy().to_string();
        let exe_path = proc_
            .exe()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();
        let disk = proc_.disk_usage();

        let (handles, priority, arch) = query_process_win_quick(pid_u32);
        let status = match proc_.status() {
            ProcessStatus::Run => "Running",
            ProcessStatus::Sleep => "Sleeping",
            ProcessStatus::Idle => "Idle",
            ProcessStatus::Stop => "Suspended",
            _ => "Active",
        }
        .to_string();

        let start_time = proc_.start_time();
        let running_secs = if start_time > 0 && now_unix >= start_time {
            now_unix - start_time
        } else {
            0
        };

        rows.push(ProcessRow {
            pid: pid_u32,
            ppid,
            name: name.clone(),
            cpu_pct: (proc_.cpu_usage() / logical_cpus).clamp(0.0, 100.0),
            memory_bytes: proc_.memory(),
            gpu_pct: None,
            gpu_memory_bytes: None,
            disk_read_bps: disk.read_bytes,
            disk_write_bps: disk.written_bytes,
            net_bps: None,
            threads: proc_.tasks().map(|t| t.len() as u32).unwrap_or(1),
            handles,
            arch,
            exe_path,
            publisher: None,
            start_time_unix: start_time,
            running_secs,
            priority,
            status,
            is_protected: is_protected_process(pid_u32, &name),
        });
    }

    rows.sort_by(|a, b| {
        b.cpu_pct
            .partial_cmp(&a.cpu_pct)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| b.memory_bytes.cmp(&a.memory_bytes))
    });
    rows
}

fn query_process_win_quick(pid: u32) -> (Option<u32>, String, String) {
    if pid <= 4 {
        return (None, "System".into(), "x64".into());
    }
    // SAFETY: Least-privilege `PROCESS_QUERY_LIMITED_INFORMATION` open; handle closed immediately.
    let Ok(handle) = (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }) else {
        return (None, "Protected".into(), "x64".into());
    };

    let mut handles: u32 = 0;
    let h_opt = if unsafe { GetProcessHandleCount(handle, &mut handles) }.is_ok() {
        Some(handles)
    } else {
        None
    };

    let prio_raw = unsafe { GetPriorityClass(handle) };
    let priority = match prio_raw {
        x if x == IDLE_PRIORITY_CLASS.0 => "Idle",
        x if x == BELOW_NORMAL_PRIORITY_CLASS.0 => "Below Normal",
        x if x == NORMAL_PRIORITY_CLASS.0 => "Normal",
        x if x == ABOVE_NORMAL_PRIORITY_CLASS.0 => "Above Normal",
        x if x == HIGH_PRIORITY_CLASS.0 => "High",
        x if x == REALTIME_PRIORITY_CLASS.0 => "Realtime",
        _ => "Normal",
    }
    .to_string();

    let mut proc_machine = IMAGE_FILE_MACHINE::default();
    let mut native_machine = IMAGE_FILE_MACHINE::default();
    let arch = if unsafe { IsWow64Process2(handle, &mut proc_machine, Some(&mut native_machine)) }.is_ok() {
        if proc_machine == IMAGE_FILE_MACHINE_UNKNOWN {
            "x64".to_string()
        } else {
            "x86 (WoW64)".to_string()
        }
    } else {
        "x64".to_string()
    };

    unsafe {
        let _ = CloseHandle(handle);
    }
    (h_opt, priority, arch)
}

pub fn inspect_process_detail(sys: &System, pid: u32, compute_hash: bool) -> Result<ProcessDetail, String> {
    let spid = Pid::from_u32(pid);
    let proc_ = sys
        .process(spid)
        .ok_or_else(|| format!("Process {pid} not found or exited"))?;

    let rows = list_processes(sys);
    let row = rows
        .iter()
        .find(|r| r.pid == pid)
        .cloned()
        .ok_or_else(|| format!("Process {pid} unavailable"))?;

    let children: Vec<u32> = rows
        .iter()
        .filter(|r| r.ppid == pid && r.pid != pid)
        .map(|r| r.pid)
        .collect();

    let cmd = proc_
        .cmd()
        .iter()
        .map(|s| s.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(" ");
    let command_line = if cmd.is_empty() { None } else { Some(cmd) };

    let signature_status = if !row.exe_path.is_empty() {
        verify_file_signature(&row.exe_path)
    } else {
        "Unavailable".to_string()
    };

    let sha256 = if compute_hash && !row.exe_path.is_empty() {
        compute_file_sha256(&row.exe_path).ok()
    } else {
        None
    };

    let (modules, restriction_note) = enumerate_process_modules(pid);
    let threads = enumerate_process_threads(pid);

    let mut pid_names: HashMap<u32, String> = HashMap::new();
    for r in &rows {
        pid_names.insert(r.pid, r.name.clone());
    }
    let (all_tcp, _) = get_tcp_udp_connections(&pid_names);
    let connections: Vec<TcpConnectionRow> = all_tcp.into_iter().filter(|c| c.pid == pid).collect();

    Ok(ProcessDetail {
        handles_accessible: row.handles.is_some(),
        row,
        command_line,
        signature_status,
        signature_subject: None,
        sha256,
        children,
        modules,
        threads,
        connections,
        restriction_note,
    })
}

fn enumerate_process_modules(pid: u32) -> (Vec<ProcessModuleInfo>, Option<String>) {
    let mut modules = Vec::new();
    // SAFETY: Permission-aware read of target modules; protected/elevated processes cleanly return access denied.
    let Ok(handle) = (unsafe {
        OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, false, pid)
    }) else {
        return (
            modules,
            Some("Protected or elevated process restricts module enumeration without administrator rights.".into()),
        );
    };

    let mut hmods = vec![windows::Win32::Foundation::HMODULE::default(); 512];
    let mut needed = 0u32;
    let ok = unsafe {
        EnumProcessModulesEx(
            handle,
            hmods.as_mut_ptr(),
            (hmods.len() * std::mem::size_of::<windows::Win32::Foundation::HMODULE>()) as u32,
            &mut needed,
            LIST_MODULES_ALL,
        )
    };
    if ok.is_ok() {
        let count = (needed as usize / std::mem::size_of::<windows::Win32::Foundation::HMODULE>())
            .min(hmods.len());
        for &hm in &hmods[..count] {
            let mut name_buf = [0u16; MAX_PATH as usize];
            let mut path_buf = [0u16; MAX_PATH as usize];
            let nlen = unsafe { GetModuleBaseNameW(handle, Some(hm), &mut name_buf) };
            let plen = unsafe { GetModuleFileNameExW(Some(handle), Some(hm), &mut path_buf) };
            let mut minfo = MODULEINFO::default();
            let _ = unsafe {
                GetModuleInformation(
                    handle,
                    hm,
                    &mut minfo,
                    std::mem::size_of::<MODULEINFO>() as u32,
                )
            };
            if nlen > 0 {
                modules.push(ProcessModuleInfo {
                    name: String::from_utf16_lossy(&name_buf[..nlen as usize]),
                    path: String::from_utf16_lossy(&path_buf[..plen as usize]),
                    size_bytes: minfo.SizeOfImage as u64,
                });
            }
        }
    }
    unsafe {
        let _ = CloseHandle(handle);
    }
    (modules, None)
}

fn enumerate_process_threads(pid: u32) -> Vec<ProcessThreadInfo> {
    let mut threads = Vec::new();
    // SAFETY: Toolhelp snapshot of system threads filtered by `pid`.
    let Ok(snap) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0) }) else {
        return threads;
    };
    let mut entry = THREADENTRY32 {
        dwSize: std::mem::size_of::<THREADENTRY32>() as u32,
        ..Default::default()
    };
    if unsafe { Thread32First(snap, &mut entry) }.is_ok() {
        loop {
            if entry.th32OwnerProcessID == pid {
                threads.push(ProcessThreadInfo {
                    tid: entry.th32ThreadID,
                    base_priority: entry.tpBasePri,
                });
            }
            if threads.len() >= 256 || unsafe { Thread32Next(snap, &mut entry) }.is_err() {
                break;
            }
        }
    }
    unsafe {
        let _ = CloseHandle(snap);
    }
    threads
}

fn compute_file_sha256(path: &str) -> std::io::Result<String> {
    let mut f = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn terminate_process_by_pid(sys: &System, pid: u32, include_tree: bool) -> Result<u32, String> {
    let Some(target) = sys.process(Pid::from_u32(pid)) else {
        return Err(format!("Process {pid} no longer exists"));
    };
    let tname = target.name().to_string_lossy().to_string();
    if is_protected_process(pid, &tname) {
        return Err(format!(
            "Refused to terminate protected OS process '{tname}' (PID {pid})"
        ));
    }

    let mut to_kill = vec![pid];
    if include_tree {
        let mut idx = 0;
        while idx < to_kill.len() {
            let cur = to_kill[idx];
            for (&cpid, cp) in sys.processes() {
                if cp.parent().map(|p| p.as_u32()) == Some(cur) {
                    let c_u32 = cpid.as_u32();
                    let cname = cp.name().to_string_lossy().to_string();
                    if !to_kill.contains(&c_u32) && !is_protected_process(c_u32, &cname) {
                        to_kill.push(c_u32);
                    }
                }
            }
            idx += 1;
        }
    }

    let mut terminated = 0u32;
    for kpid in to_kill.into_iter().rev() {
        // SAFETY: `OpenProcess(PROCESS_TERMINATE)` respects Windows ACLs; protected/admin PIDs return Access Denied.
        let handle = unsafe { OpenProcess(PROCESS_TERMINATE, false, kpid) }
            .map_err(|e| format!("Permission denied or failed to open PID {kpid}: {e}"))?;
        let res = unsafe { TerminateProcess(handle, 1) };
        unsafe {
            let _ = CloseHandle(handle);
        }
        res.map_err(|e| format!("Failed to terminate PID {kpid}: {e}"))?;
        terminated += 1;
    }
    Ok(terminated)
}

pub fn set_process_priority(sys: &System, pid: u32, priority: &str) -> Result<(), String> {
    if let Some(p) = sys.process(Pid::from_u32(pid)) {
        let name = p.name().to_string_lossy().to_string();
        if is_protected_process(pid, &name) {
            return Err(format!("Cannot modify protected process '{name}'"));
        }
    }
    let class = match priority {
        "Idle" => IDLE_PRIORITY_CLASS,
        "Below Normal" => BELOW_NORMAL_PRIORITY_CLASS,
        "Normal" => NORMAL_PRIORITY_CLASS,
        "Above Normal" => ABOVE_NORMAL_PRIORITY_CLASS,
        "High" => HIGH_PRIORITY_CLASS,
        _ => return Err(format!("Unsupported priority level: {priority}")),
    };
    let handle = unsafe { OpenProcess(PROCESS_SET_INFORMATION, false, pid) }
        .map_err(|e| format!("Permission denied for PID {pid}: {e}"))?;
    let res = unsafe { SetPriorityClass(handle, class) };
    unsafe {
        let _ = CloseHandle(handle);
    }
    res.map_err(|e| format!("SetPriorityClass failed: {e}"))
}

pub fn set_process_affinity(sys: &System, pid: u32, mask: usize) -> Result<(), String> {
    if mask == 0 {
        return Err("CPU affinity mask must select at least one logical processor".into());
    }
    if let Some(p) = sys.process(Pid::from_u32(pid)) {
        let name = p.name().to_string_lossy().to_string();
        if is_protected_process(pid, &name) {
            return Err(format!("Cannot modify protected process '{name}'"));
        }
    }
    let handle = unsafe { OpenProcess(PROCESS_SET_INFORMATION, false, pid) }
        .map_err(|e| format!("Permission denied for PID {pid}: {e}"))?;
    let res = unsafe { SetProcessAffinityMask(handle, mask) };
    unsafe {
        let _ = CloseHandle(handle);
    }
    res.map_err(|e| format!("SetProcessAffinityMask failed: {e}"))
}
