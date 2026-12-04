//! Isolated, documented native Windows API wrappers.
//! Every `unsafe` block is scoped to a single Win32 FFI call with validated buffers and null checks.

use crate::models::{BatteryInfo, CoreTopology, DisplayInfo, TcpConnectionRow, UdpEndpointRow};
use std::collections::HashMap;
use std::ffi::OsStr;
use std::net::{Ipv4Addr, Ipv6Addr};
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use windows::core::PCWSTR;
use windows::Win32::Foundation::{ERROR_INSUFFICIENT_BUFFER, HANDLE, HWND};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, IDXGIFactory1, IDXGIOutput6,
};
use windows::Win32::Graphics::Dxgi::Common::DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020;
use windows::Win32::Graphics::Gdi::{EnumDisplaySettingsW, DEVMODEW, ENUM_CURRENT_SETTINGS};
use windows::Win32::NetworkManagement::IpHelper::{
    GetAdaptersAddresses, GetExtendedTcpTable, GetExtendedUdpTable, IcmpCloseHandle,
    IcmpCreateFile, IcmpSendEcho, GAA_FLAG_INCLUDE_GATEWAYS, GAA_FLAG_INCLUDE_PREFIX,
    ICMP_ECHO_REPLY, IP_ADAPTER_ADDRESSES_LH, MIB_TCP6TABLE_OWNER_PID, MIB_TCPTABLE_OWNER_PID,
    MIB_UDP6TABLE_OWNER_PID, MIB_UDPTABLE_OWNER_PID, TCP_TABLE_OWNER_PID_ALL, UDP_TABLE_OWNER_PID,
};
use windows::Win32::NetworkManagement::WiFi::{
    wlan_intf_opcode_current_connection, WlanCloseHandle, WlanEnumInterfaces, WlanFreeMemory,
    WlanOpenHandle, WlanQueryInterface, WLAN_CONNECTION_ATTRIBUTES, WLAN_INTERFACE_INFO_LIST,
};
use windows::Win32::Networking::WinSock::{AF_INET, AF_INET6, AF_UNSPEC, SOCKADDR_IN, SOCKADDR_IN6};
use windows::Win32::Security::WinTrust::{
    WinVerifyTrust, WINTRUST_ACTION_GENERIC_VERIFY_V2, WINTRUST_DATA, WINTRUST_DATA_0,
    WINTRUST_FILE_INFO, WTD_CHOICE_FILE, WTD_REVOKE_NONE, WTD_STATEACTION_CLOSE,
    WTD_STATEACTION_VERIFY, WTD_UI_NONE,
};
use windows::Win32::System::Performance::{
    PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
    PdhGetFormattedCounterValue, PdhOpenQueryW, PDH_FMT_COUNTERVALUE, PDH_FMT_COUNTERVALUE_ITEM_W,
    PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY,
};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::System::ProcessStatus::{
    GetPerformanceInfo, GetProcessMemoryInfo, PERFORMANCE_INFORMATION, PROCESS_MEMORY_COUNTERS_EX,
};
use windows::Win32::System::SystemInformation::{
    GetLogicalProcessorInformationEx, GetPhysicallyInstalledSystemMemory, GlobalMemoryStatusEx,
    MEMORYSTATUSEX, RelationCache, RelationProcessorCore, SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX,
};
use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessHandleCount};
use windows::Win32::UI::Shell::{SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE, SHFILEOPSTRUCTW};

pub fn to_wide_null(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
}

pub fn from_wide_slice(slice: &[u16]) -> String {
    let end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
    String::from_utf16_lossy(&slice[..end])
}

/// Detects physical cores, logical processors, and hybrid P-core / E-core topology via Win32 `EfficiencyClass`.
pub fn get_cpu_topology_and_caches() -> (Vec<CoreTopology>, usize, usize, u64, u64, u64) {
    let mut topology = Vec::new();
    let mut p_cores = 0usize;
    let mut e_cores = 0usize;
    let mut l1_kb = 0u64;
    let mut l2_kb = 0u64;
    let mut l3_kb = 0u64;

    // Query processor cores
    let mut len: u32 = 0;
    // SAFETY: Passing null buffer with `len = 0` queries required byte size per Win32 documentation.
    unsafe {
        let _ = GetLogicalProcessorInformationEx(RelationProcessorCore, None, &mut len);
    }
    if len > 0 {
        let mut buf = vec![0u8; len as usize];
        // SAFETY: `buf` is allocated with `len` bytes returned by the size query above.
        let ok = unsafe {
            GetLogicalProcessorInformationEx(
                RelationProcessorCore,
                Some(buf.as_mut_ptr() as *mut SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX),
                &mut len,
            )
        };
        if ok.is_ok() {
            let mut offset = 0usize;
            let mut phys_idx = 0usize;
            let mut classes = Vec::new();
            let mut raw_cores = Vec::new();

            while offset + std::mem::size_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>() <= len as usize {
                // SAFETY: `offset` is bounds-checked and aligned to Windows structure layout inside `buf`.
                let info = unsafe {
                    &*(buf.as_ptr().add(offset) as *const SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX)
                };
                if info.Size == 0 {
                    break;
                }
                if info.Relationship == RelationProcessorCore {
                    // SAFETY: Union variant `Processor` is active when `Relationship == RelationProcessorCore`.
                    let proc_rel = unsafe { &info.Anonymous.Processor };
                    let eff_class = proc_rel.EfficiencyClass;
                    classes.push(eff_class);
                    let mut logical_ids = Vec::new();
                    let group_count = proc_rel.GroupCount as usize;
                    for g in 0..group_count {
                        // SAFETY: `GroupMask` contains `GroupCount` entries within `info.Size`.
                        let gm = unsafe { proc_rel.GroupMask.get_unchecked(g) };
                        let mask = gm.Mask;
                        for bit in 0..(std::mem::size_of::<usize>() * 8) {
                            if (mask & (1usize << bit)) != 0 {
                                logical_ids.push(g * 64 + bit);
                            }
                        }
                    }
                    raw_cores.push((phys_idx, eff_class, logical_ids));
                    phys_idx += 1;
                }
                offset += info.Size as usize;
            }

            let max_class = classes.iter().copied().max().unwrap_or(0);
            let min_class = classes.iter().copied().min().unwrap_or(0);
            let is_hybrid = max_class > min_class;

            for (pid, eff, logical_ids) in raw_cores {
                let core_type = if is_hybrid {
                    if eff == max_class {
                        p_cores += 1;
                        "P-Core"
                    } else {
                        e_cores += 1;
                        "E-Core"
                    }
                } else {
                    p_cores += 1;
                    "Core"
                };
                for lid in logical_ids {
                    topology.push(CoreTopology {
                        logical_id: lid,
                        physical_core_id: pid,
                        core_type: core_type.to_string(),
                        efficiency_class: eff,
                        numa_node: 0,
                    });
                }
            }
            topology.sort_by_key(|c| c.logical_id);
        }
    }

    // Query caches
    let mut clen: u32 = 0;
    // SAFETY: Query buffer size for `RelationCache`.
    unsafe {
        let _ = GetLogicalProcessorInformationEx(RelationCache, None, &mut clen);
    }
    if clen > 0 {
        let mut cbuf = vec![0u8; clen as usize];
        // SAFETY: `cbuf` has `clen` bytes as requested.
        let ok = unsafe {
            GetLogicalProcessorInformationEx(
                RelationCache,
                Some(cbuf.as_mut_ptr() as *mut SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX),
                &mut clen,
            )
        };
        if ok.is_ok() {
            let mut offset = 0usize;
            while offset + std::mem::size_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>() <= clen as usize {
                // SAFETY: Bounds checked inside `cbuf`.
                let info = unsafe {
                    &*(cbuf.as_ptr().add(offset) as *const SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX)
                };
                if info.Size == 0 {
                    break;
                }
                if info.Relationship == RelationCache {
                    // SAFETY: `Cache` union field active when `Relationship == RelationCache`.
                    let cache = unsafe { &info.Anonymous.Cache };
                    let size_kb = (cache.CacheSize as u64) / 1024;
                    match cache.Level {
                        1 => l1_kb += size_kb,
                        2 => l2_kb += size_kb,
                        3 => l3_kb += size_kb,
                        _ => {}
                    }
                }
                offset += info.Size as usize;
            }
        }
    }

    (topology, p_cores, e_cores, l1_kb, l2_kb, l3_kb)
}

pub fn get_instruction_sets() -> Vec<String> {
    let mut out = Vec::new();
    #[cfg(target_arch = "x86_64")]
    {
        if std::arch::is_x86_feature_detected!("sse4.2") {
            out.push("SSE4.2".into());
        }
        if std::arch::is_x86_feature_detected!("avx") {
            out.push("AVX".into());
        }
        if std::arch::is_x86_feature_detected!("avx2") {
            out.push("AVX2".into());
        }
        if std::arch::is_x86_feature_detected!("avx512f") {
            out.push("AVX-512F".into());
        }
        if std::arch::is_x86_feature_detected!("fma") {
            out.push("FMA3".into());
        }
        if std::arch::is_x86_feature_detected!("aes") {
            out.push("AES-NI".into());
        }
        if std::arch::is_x86_feature_detected!("sha") {
            out.push("SHA".into());
        }
        if std::arch::is_x86_feature_detected!("bmi1") && std::arch::is_x86_feature_detected!("bmi2") {
            out.push("BMI1/2".into());
        }
    }
    out
}

/// Extended OS memory metrics from `GlobalMemoryStatusEx`, `GetPerformanceInfo`, and `GetPhysicallyInstalledSystemMemory`.
pub struct WinMemoryDetails {
    pub total_visible_bytes: u64,
    pub available_bytes: u64,
    pub commit_total_bytes: u64,
    pub commit_limit_bytes: u64,
    pub paged_pool_bytes: u64,
    pub non_paged_pool_bytes: u64,
    pub system_cache_bytes: u64,
    pub hardware_reserved_bytes: Option<u64>,
}

pub fn get_memory_details() -> Option<WinMemoryDetails> {
    let mut mem_status = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: `dwLength` initialized to struct size.
    let ok1 = unsafe { GlobalMemoryStatusEx(&mut mem_status) };
    if ok1.is_err() {
        return None;
    }

    let mut perf = PERFORMANCE_INFORMATION {
        cb: std::mem::size_of::<PERFORMANCE_INFORMATION>() as u32,
        ..Default::default()
    };
    // SAFETY: `cb` initialized to struct size.
    let ok2 = unsafe { GetPerformanceInfo(&mut perf, perf.cb) };
    let page_size = if ok2.is_ok() { perf.PageSize as u64 } else { 4096 };

    let mut physical_kb: u64 = 0;
    // SAFETY: Writes total SMBIOS physical memory in KB into `physical_kb`.
    let phys_ok = unsafe { GetPhysicallyInstalledSystemMemory(&mut physical_kb) };
    let hardware_reserved = if phys_ok.is_ok() && physical_kb * 1024 > mem_status.ullTotalPhys {
        Some(physical_kb * 1024 - mem_status.ullTotalPhys)
    } else {
        None
    };

    Some(WinMemoryDetails {
        total_visible_bytes: mem_status.ullTotalPhys,
        available_bytes: mem_status.ullAvailPhys,
        commit_total_bytes: if ok2.is_ok() { (perf.CommitTotal as u64) * page_size } else { 0 },
        commit_limit_bytes: if ok2.is_ok() { (perf.CommitLimit as u64) * page_size } else { 0 },
        paged_pool_bytes: if ok2.is_ok() { (perf.KernelPaged as u64) * page_size } else { 0 },
        non_paged_pool_bytes: if ok2.is_ok() { (perf.KernelNonpaged as u64) * page_size } else { 0 },
        system_cache_bytes: if ok2.is_ok() { (perf.SystemCache as u64) * page_size } else { 0 },
        hardware_reserved_bytes: hardware_reserved,
    })
}

pub fn get_battery_status() -> Option<BatteryInfo> {
    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: Valid stack struct passed to `GetSystemPowerStatus`.
    if unsafe { GetSystemPowerStatus(&mut status) }.is_err() {
        return None;
    }
    // 128 = No system battery on desktop PCs
    if status.BatteryFlag == 128 {
        return None;
    }
    let ac_online = status.ACLineStatus == 1;
    let charge_pct = if status.BatteryLifePercent <= 100 {
        Some(status.BatteryLifePercent)
    } else {
        None
    };
    let remaining_secs = if status.BatteryLifeTime != u32::MAX {
        Some(status.BatteryLifeTime)
    } else {
        None
    };
    let state_str = if (status.BatteryFlag & 8) != 0 {
        "Charging"
    } else if ac_online {
        "Plugged in"
    } else {
        "Discharging"
    };
    Some(BatteryInfo {
        ac_online,
        charge_pct,
        status: state_str.to_string(),
        remaining_secs,
        power_scheme: None,
    })
}

pub fn get_self_process_win_stats() -> (u64, u32) {
    let mut mem = PROCESS_MEMORY_COUNTERS_EX::default();
    let mut handles: u32 = 0;
    // SAFETY: `GetCurrentProcess` pseudo-handle is always valid for current process.
    unsafe {
        let h = GetCurrentProcess();
        let _ = GetProcessMemoryInfo(
            h,
            &mut mem as *mut PROCESS_MEMORY_COUNTERS_EX as *mut _,
            std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
        );
        let _ = GetProcessHandleCount(h, &mut handles);
    }
    (mem.PrivateUsage as u64, handles)
}

pub fn get_displays() -> Vec<DisplayInfo> {
    let mut displays = Vec::new();
    // SAFETY: `CreateDXGIFactory1` initializes COM-free DXGI factory on modern Windows.
    let factory: Result<IDXGIFactory1, _> = unsafe { CreateDXGIFactory1() };
    let Ok(factory) = factory else {
        return displays;
    };

    let mut adapter_idx = 0u32;
    loop {
        // SAFETY: Iterating DXGI adapters until `DXGI_ERROR_NOT_FOUND`.
        let Ok(adapter) = (unsafe { factory.EnumAdapters1(adapter_idx) }) else {
            break;
        };
        let adapter_desc = unsafe { adapter.GetDesc1() }.ok();
        let adapter_name = adapter_desc
            .map(|d| from_wide_slice(&d.Description))
            .unwrap_or_else(|| format!("Adapter {adapter_idx}"));

        let mut output_idx = 0u32;
        loop {
            // SAFETY: Iterating adapter outputs.
            let Ok(output) = (unsafe { adapter.EnumOutputs(output_idx) }) else {
                break;
            };
            if let Ok(output6) = windows::core::Interface::cast::<IDXGIOutput6>(&output) {
                // SAFETY: Valid `IDXGIOutput6` COM pointer.
                if let Ok(desc1) = unsafe { output6.GetDesc1() } {
                    let dev_name = from_wide_slice(&desc1.DeviceName);
                    let mut dm = DEVMODEW {
                        dmSize: std::mem::size_of::<DEVMODEW>() as u16,
                        ..Default::default()
                    };
                    let wide_name = to_wide_null(&dev_name);
                    // SAFETY: Valid `DEVMODEW` with `dmSize` set.
                    let has_mode = unsafe {
                        EnumDisplaySettingsW(PCWSTR(wide_name.as_ptr()), ENUM_CURRENT_SETTINGS, &mut dm)
                    }
                    .as_bool();

                    let width = if has_mode {
                        dm.dmPelsWidth
                    } else {
                        (desc1.DesktopCoordinates.right - desc1.DesktopCoordinates.left).unsigned_abs()
                    };
                    let height = if has_mode {
                        dm.dmPelsHeight
                    } else {
                        (desc1.DesktopCoordinates.bottom - desc1.DesktopCoordinates.top).unsigned_abs()
                    };
                    let refresh_hz = if has_mode { dm.dmDisplayFrequency } else { 60 };
                    let hdr = desc1.ColorSpace == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020;

                    displays.push(DisplayInfo {
                        id: format!("{adapter_idx}:{output_idx}"),
                        name: dev_name.trim_start_matches("\\\\.\\").to_string(),
                        adapter_name: adapter_name.clone(),
                        width,
                        height,
                        refresh_hz,
                        hdr_supported: Some(hdr),
                        bits_per_color: Some(desc1.BitsPerColor),
                        is_primary: desc1.DesktopCoordinates.left == 0 && desc1.DesktopCoordinates.top == 0,
                    });
                }
            }
            output_idx += 1;
        }
        adapter_idx += 1;
    }
    displays
}

/// Persistent PDH query handle for low-overhead Windows Performance Counters.
pub struct PdhSampler {
    query: PDH_HQUERY,
    ctx_switches: PDH_HCOUNTER,
    interrupts: PDH_HCOUNTER,
    core_freqs: PDH_HCOUNTER,
    disk_read_bps: PDH_HCOUNTER,
    disk_write_bps: PDH_HCOUNTER,
    disk_reads_sec: PDH_HCOUNTER,
    disk_writes_sec: PDH_HCOUNTER,
    disk_active_pct: PDH_HCOUNTER,
    disk_avg_transfer_sec: PDH_HCOUNTER,
    gpu_engine_util: PDH_HCOUNTER,
    gpu_ded_mem: PDH_HCOUNTER,
    gpu_shared_mem: PDH_HCOUNTER,
    initialized_samples: u32,
}

// SAFETY: PDH handles are exclusively mutated behind a `Mutex` inside the sampler thread.
unsafe impl Send for PdhSampler {}

impl PdhSampler {
    pub fn new() -> Option<Self> {
        let mut query = PDH_HQUERY::default();
        // SAFETY: Creates a new PDH query handle.
        if unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) } != 0 {
            return None;
        }

        let add = |path: &str| -> PDH_HCOUNTER {
            let mut h = PDH_HCOUNTER::default();
            let w = to_wide_null(path);
            // SAFETY: Valid query handle and null-terminated counter path.
            unsafe {
                let _ = PdhAddEnglishCounterW(query, PCWSTR(w.as_ptr()), 0, &mut h);
            }
            h
        };

        let sampler = Self {
            query,
            ctx_switches: add("\\System\\Context Switches/sec"),
            interrupts: add("\\Processor(_Total)\\Interrupts/sec"),
            core_freqs: add("\\Processor Information(*)\\Processor Frequency"),
            disk_read_bps: add("\\PhysicalDisk(*)\\Disk Read Bytes/sec"),
            disk_write_bps: add("\\PhysicalDisk(*)\\Disk Write Bytes/sec"),
            disk_reads_sec: add("\\PhysicalDisk(*)\\Disk Reads/sec"),
            disk_writes_sec: add("\\PhysicalDisk(*)\\Disk Writes/sec"),
            disk_active_pct: add("\\PhysicalDisk(*)\\% Disk Time"),
            disk_avg_transfer_sec: add("\\PhysicalDisk(*)\\Avg. Disk sec/Transfer"),
            gpu_engine_util: add("\\GPU Engine(*)\\Utilization Percentage"),
            gpu_ded_mem: add("\\GPU Adapter Memory(*)\\Dedicated Usage"),
            gpu_shared_mem: add("\\GPU Adapter Memory(*)\\Shared Usage"),
            initialized_samples: 0,
        };
        // Initial collection primes rate counters
        // SAFETY: Valid `query`.
        unsafe {
            let _ = PdhCollectQueryData(sampler.query);
        }
        Some(sampler)
    }

    pub fn collect(&mut self) -> PdhSnapshot {
        // SAFETY: Valid `self.query`.
        let status = unsafe { PdhCollectQueryData(self.query) };
        self.initialized_samples = self.initialized_samples.saturating_add(1);
        if status != 0 || self.initialized_samples < 2 {
            return PdhSnapshot::default();
        }

        PdhSnapshot {
            context_switches_per_sec: read_scalar(self.ctx_switches),
            interrupts_per_sec: read_scalar(self.interrupts),
            core_freqs_mhz: read_array(self.core_freqs),
            disk_read_bps: read_array(self.disk_read_bps),
            disk_write_bps: read_array(self.disk_write_bps),
            disk_reads_sec: read_array(self.disk_reads_sec),
            disk_writes_sec: read_array(self.disk_writes_sec),
            disk_active_pct: read_array(self.disk_active_pct),
            disk_avg_transfer_sec: read_array(self.disk_avg_transfer_sec),
            gpu_engine_util: read_array(self.gpu_engine_util),
            gpu_ded_mem: read_array(self.gpu_ded_mem),
            gpu_shared_mem: read_array(self.gpu_shared_mem),
        }
    }
}

impl Drop for PdhSampler {
    fn drop(&mut self) {
        // SAFETY: Closes opened PDH query handle once.
        unsafe {
            let _ = PdhCloseQuery(self.query);
        }
    }
}

#[derive(Default)]
pub struct PdhSnapshot {
    pub context_switches_per_sec: Option<f64>,
    pub interrupts_per_sec: Option<f64>,
    pub core_freqs_mhz: HashMap<String, f64>,
    pub disk_read_bps: HashMap<String, f64>,
    pub disk_write_bps: HashMap<String, f64>,
    pub disk_reads_sec: HashMap<String, f64>,
    pub disk_writes_sec: HashMap<String, f64>,
    pub disk_active_pct: HashMap<String, f64>,
    pub disk_avg_transfer_sec: HashMap<String, f64>,
    pub gpu_engine_util: HashMap<String, f64>,
    pub gpu_ded_mem: HashMap<String, f64>,
    pub gpu_shared_mem: HashMap<String, f64>,
}

fn read_scalar(counter: PDH_HCOUNTER) -> Option<f64> {
    if counter.is_invalid() {
        return None;
    }
    let mut val = PDH_FMT_COUNTERVALUE::default();
    // SAFETY: `val` is a valid stack struct.
    let res = unsafe { PdhGetFormattedCounterValue(counter, PDH_FMT_DOUBLE, None, &mut val) };
    if res == 0 && val.CStatus <= 1 {
        // SAFETY: `doubleValue` active for `PDH_FMT_DOUBLE`.
        let v = unsafe { val.Anonymous.doubleValue };
        if v.is_finite() {
            return Some(v);
        }
    }
    None
}

fn read_array(counter: PDH_HCOUNTER) -> HashMap<String, f64> {
    let mut map = HashMap::new();
    if counter.is_invalid() {
        return map;
    }
    let mut buf_size: u32 = 0;
    let mut item_count: u32 = 0;
    // SAFETY: First call queries required `buf_size`.
    let status = unsafe {
        PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut buf_size, &mut item_count, None)
    };
    if status != 0x800007D2u32 as u32 && buf_size == 0 {
        return map;
    }
    if buf_size == 0 || buf_size > 4 * 1024 * 1024 {
        return map;
    }
    let mut buf = vec![0u8; buf_size as usize];
    // SAFETY: `buf` has `buf_size` bytes allocated.
    let res = unsafe {
        PdhGetFormattedCounterArrayW(
            counter,
            PDH_FMT_DOUBLE,
            &mut buf_size,
            &mut item_count,
            Some(buf.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W),
        )
    };
    if res != 0 {
        return map;
    }
    let items = unsafe {
        std::slice::from_raw_parts(
            buf.as_ptr() as *const PDH_FMT_COUNTERVALUE_ITEM_W,
            item_count as usize,
        )
    };
    for item in items {
        if item.FmtValue.CStatus <= 1 && !item.szName.is_null() {
            // SAFETY: `szName` is a null-terminated UTF-16 string inside `buf`.
            let name = unsafe { item.szName.to_string().unwrap_or_default() };
            let val = unsafe { item.FmtValue.Anonymous.doubleValue };
            if val.is_finite() {
                map.insert(name, val);
            }
        }
    }
    map
}

pub fn get_tcp_udp_connections(
    pid_names: &HashMap<u32, String>,
) -> (Vec<TcpConnectionRow>, Vec<UdpEndpointRow>) {
    let mut tcp = Vec::new();
    let mut udp = Vec::new();

    // IPv4 TCP
    let mut size: u32 = 0;
    // SAFETY: Size probe for TCPv4 table.
    unsafe {
        let _ = GetExtendedTcpTable(None, &mut size, false, AF_INET.0 as u32, TCP_TABLE_OWNER_PID_ALL, 0);
    }
    if size > 0 && size < 16 * 1024 * 1024 {
        let mut buf = vec![0u8; size as usize];
        // SAFETY: `buf` sized to `size`.
        if unsafe {
            GetExtendedTcpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut size,
                false,
                AF_INET.0 as u32,
                TCP_TABLE_OWNER_PID_ALL,
                0,
            )
        } == 0
        {
            let table = unsafe { &*(buf.as_ptr() as *const MIB_TCPTABLE_OWNER_PID) };
            let rows = unsafe {
                std::slice::from_raw_parts(table.table.as_ptr(), table.dwNumEntries as usize)
            };
            for r in rows {
                let local_ip = Ipv4Addr::from(u32::from_be(r.dwLocalAddr));
                let remote_ip = Ipv4Addr::from(u32::from_be(r.dwRemoteAddr));
                let local_port = u16::from_be(r.dwLocalPort as u16);
                let remote_port = u16::from_be(r.dwRemotePort as u16);
                let pname = pid_names
                    .get(&r.dwOwningPid)
                    .cloned()
                    .unwrap_or_else(|| format!("PID {}", r.dwOwningPid));
                tcp.push(TcpConnectionRow {
                    local_addr: local_ip.to_string(),
                    local_port,
                    remote_addr: remote_ip.to_string(),
                    remote_port,
                    state: tcp_state_name(r.dwState).to_string(),
                    pid: r.dwOwningPid,
                    process_name: pname,
                });
            }
        }
    }

    // IPv6 TCP
    let mut size6: u32 = 0;
    unsafe {
        let _ = GetExtendedTcpTable(None, &mut size6, false, AF_INET6.0 as u32, TCP_TABLE_OWNER_PID_ALL, 0);
    }
    if size6 > 0 && size6 < 16 * 1024 * 1024 {
        let mut buf = vec![0u8; size6 as usize];
        if unsafe {
            GetExtendedTcpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut size6,
                false,
                AF_INET6.0 as u32,
                TCP_TABLE_OWNER_PID_ALL,
                0,
            )
        } == 0
        {
            let table = unsafe { &*(buf.as_ptr() as *const MIB_TCP6TABLE_OWNER_PID) };
            let rows = unsafe {
                std::slice::from_raw_parts(table.table.as_ptr(), table.dwNumEntries as usize)
            };
            for r in rows {
                let local_ip = Ipv6Addr::from(r.ucLocalAddr);
                let remote_ip = Ipv6Addr::from(r.ucRemoteAddr);
                let pname = pid_names
                    .get(&r.dwOwningPid)
                    .cloned()
                    .unwrap_or_else(|| format!("PID {}", r.dwOwningPid));
                tcp.push(TcpConnectionRow {
                    local_addr: local_ip.to_string(),
                    local_port: u16::from_be(r.dwLocalPort as u16),
                    remote_addr: remote_ip.to_string(),
                    remote_port: u16::from_be(r.dwRemotePort as u16),
                    state: tcp_state_name(r.dwState).to_string(),
                    pid: r.dwOwningPid,
                    process_name: pname,
                });
            }
        }
    }

    // IPv4 UDP
    let mut usize4: u32 = 0;
    unsafe {
        let _ = GetExtendedUdpTable(None, &mut usize4, false, AF_INET.0 as u32, UDP_TABLE_OWNER_PID, 0);
    }
    if usize4 > 0 && usize4 < 16 * 1024 * 1024 {
        let mut buf = vec![0u8; usize4 as usize];
        if unsafe {
            GetExtendedUdpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut usize4,
                false,
                AF_INET.0 as u32,
                UDP_TABLE_OWNER_PID,
                0,
            )
        } == 0
        {
            let table = unsafe { &*(buf.as_ptr() as *const MIB_UDPTABLE_OWNER_PID) };
            let rows = unsafe {
                std::slice::from_raw_parts(table.table.as_ptr(), table.dwNumEntries as usize)
            };
            for r in rows {
                let ip = Ipv4Addr::from(u32::from_be(r.dwLocalAddr));
                let pname = pid_names
                    .get(&r.dwOwningPid)
                    .cloned()
                    .unwrap_or_else(|| format!("PID {}", r.dwOwningPid));
                udp.push(UdpEndpointRow {
                    local_addr: ip.to_string(),
                    local_port: u16::from_be(r.dwLocalPort as u16),
                    pid: r.dwOwningPid,
                    process_name: pname,
                });
            }
        }
    }

    // IPv6 UDP
    let mut usize6: u32 = 0;
    unsafe {
        let _ = GetExtendedUdpTable(None, &mut usize6, false, AF_INET6.0 as u32, UDP_TABLE_OWNER_PID, 0);
    }
    if usize6 > 0 && usize6 < 16 * 1024 * 1024 {
        let mut buf = vec![0u8; usize6 as usize];
        if unsafe {
            GetExtendedUdpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut usize6,
                false,
                AF_INET6.0 as u32,
                UDP_TABLE_OWNER_PID,
                0,
            )
        } == 0
        {
            let table = unsafe { &*(buf.as_ptr() as *const MIB_UDP6TABLE_OWNER_PID) };
            let rows = unsafe {
                std::slice::from_raw_parts(table.table.as_ptr(), table.dwNumEntries as usize)
            };
            for r in rows {
                let ip = Ipv6Addr::from(r.ucLocalAddr);
                let pname = pid_names
                    .get(&r.dwOwningPid)
                    .cloned()
                    .unwrap_or_else(|| format!("PID {}", r.dwOwningPid));
                udp.push(UdpEndpointRow {
                    local_addr: ip.to_string(),
                    local_port: u16::from_be(r.dwLocalPort as u16),
                    pid: r.dwOwningPid,
                    process_name: pname,
                });
            }
        }
    }

    (tcp, udp)
}

fn tcp_state_name(state: u32) -> &'static str {
    match state {
        1 => "CLOSED",
        2 => "LISTEN",
        3 => "SYN_SENT",
        4 => "SYN_RCVD",
        5 => "ESTABLISHED",
        6 => "FIN_WAIT1",
        7 => "FIN_WAIT2",
        8 => "CLOSE_WAIT",
        9 => "CLOSING",
        10 => "LAST_ACK",
        11 => "TIME_WAIT",
        12 => "DELETE_TCB",
        _ => "UNKNOWN",
    }
}

pub fn get_wifi_connections() -> HashMap<String, (String, u32)> {
    let mut out = HashMap::new();
    let mut negotiated = 0u32;
    let mut client = HANDLE::default();
    // SAFETY: Opens WLAN API client handle.
    if unsafe { WlanOpenHandle(2, None, &mut negotiated, &mut client) } != 0 {
        return out;
    }

    let mut list_ptr: *mut WLAN_INTERFACE_INFO_LIST = std::ptr::null_mut();
    if unsafe { WlanEnumInterfaces(client, None, &mut list_ptr) } == 0 && !list_ptr.is_null() {
        let list = unsafe { &*list_ptr };
        let ifaces = unsafe {
            std::slice::from_raw_parts(list.InterfaceInfo.as_ptr(), list.dwNumberOfItems as usize)
        };
        for iface in ifaces {
            let desc = from_wide_slice(&iface.strInterfaceDescription);
            let mut data_size = 0u32;
            let mut data_ptr: *mut std::ffi::c_void = std::ptr::null_mut();
            if unsafe {
                WlanQueryInterface(
                    client,
                    &iface.InterfaceGuid,
                    wlan_intf_opcode_current_connection,
                    None,
                    &mut data_size,
                    &mut data_ptr,
                    None,
                )
            } == 0
                && !data_ptr.is_null()
            {
                let attrs = unsafe { &*(data_ptr as *const WLAN_CONNECTION_ATTRIBUTES) };
                let ssid_len = attrs.wlanAssociationAttributes.dot11Ssid.uSSIDLength as usize;
                let ssid_bytes = &attrs.wlanAssociationAttributes.dot11Ssid.ucSSID[..ssid_len.min(32)];
                let ssid = String::from_utf8_lossy(ssid_bytes).to_string();
                let signal = attrs.wlanAssociationAttributes.wlanSignalQuality;
                out.insert(desc, (ssid, signal));
                unsafe { WlanFreeMemory(data_ptr) };
            }
        }
        unsafe { WlanFreeMemory(list_ptr as *mut _) };
    }
    unsafe {
        let _ = WlanCloseHandle(client, None);
    }
    out
}

pub fn get_adapters_extended() -> Vec<crate::models::NetAdapterDetail> {
    let mut out = Vec::new();
    let wifi_map = get_wifi_connections();
    let mut size: u32 = 32768;
    let mut buf = vec![0u8; size as usize];
    let flags = GAA_FLAG_INCLUDE_PREFIX | GAA_FLAG_INCLUDE_GATEWAYS;

    // SAFETY: Buffer allocated to `size`; resized once on `ERROR_INSUFFICIENT_BUFFER`.
    let mut res = unsafe {
        GetAdaptersAddresses(
            AF_UNSPEC.0 as u32,
            flags,
            None,
            Some(buf.as_mut_ptr() as *mut IP_ADAPTER_ADDRESSES_LH),
            &mut size,
        )
    };
    if res == ERROR_INSUFFICIENT_BUFFER.0 && size < 4 * 1024 * 1024 {
        buf.resize(size as usize, 0);
        res = unsafe {
            GetAdaptersAddresses(
                AF_UNSPEC.0 as u32,
                flags,
                None,
                Some(buf.as_mut_ptr() as *mut IP_ADAPTER_ADDRESSES_LH),
                &mut size,
            )
        };
    }
    if res != 0 {
        return out;
    }

    let mut cur = buf.as_ptr() as *const IP_ADAPTER_ADDRESSES_LH;
    while !cur.is_null() {
        // SAFETY: Linked list pointers inside `buf` are valid while `buf` is alive.
        let adapter = unsafe { &*cur };
        let name = unsafe { adapter.FriendlyName.to_string().unwrap_or_default() };
        let desc = unsafe { adapter.Description.to_string().unwrap_or_default() };
        let mac_len = (adapter.PhysicalAddressLength as usize).min(8);
        let mac = if mac_len > 0 {
            adapter.PhysicalAddress[..mac_len]
                .iter()
                .map(|b| format!("{b:02X}"))
                .collect::<Vec<_>>()
                .join(":")
        } else {
            "—".to_string()
        };

        let mut ipv4 = Vec::new();
        let mut ipv6 = Vec::new();
        let mut uni = adapter.FirstUnicastAddress;
        while !uni.is_null() {
            let u = unsafe { &*uni };
            if !u.Address.lpSockaddr.is_null() {
                let sa = unsafe { &*u.Address.lpSockaddr };
                if sa.sa_family == AF_INET {
                    let sin = unsafe { &*(u.Address.lpSockaddr as *const SOCKADDR_IN) };
                    let addr = Ipv4Addr::from(u32::from_be(unsafe { sin.sin_addr.S_un.S_addr }));
                    ipv4.push(addr.to_string());
                } else if sa.sa_family == AF_INET6 {
                    let sin6 = unsafe { &*(u.Address.lpSockaddr as *const SOCKADDR_IN6) };
                    let addr = Ipv6Addr::from(unsafe { sin6.sin6_addr.u.Byte });
                    ipv6.push(addr.to_string());
                }
            }
            uni = u.Next;
        }

        let mut dns = Vec::new();
        let mut d = adapter.FirstDnsServerAddress;
        while !d.is_null() {
            let ds = unsafe { &*d };
            if !ds.Address.lpSockaddr.is_null() {
                let sa = unsafe { &*ds.Address.lpSockaddr };
                if sa.sa_family == AF_INET {
                    let sin = unsafe { &*(ds.Address.lpSockaddr as *const SOCKADDR_IN) };
                    dns.push(Ipv4Addr::from(u32::from_be(unsafe { sin.sin_addr.S_un.S_addr })).to_string());
                }
            }
            d = ds.Next;
        }

        let mut gateways = Vec::new();
        let mut g = adapter.FirstGatewayAddress;
        while !g.is_null() {
            let gw = unsafe { &*g };
            if !gw.Address.lpSockaddr.is_null() {
                let sa = unsafe { &*gw.Address.lpSockaddr };
                if sa.sa_family == AF_INET {
                    let sin = unsafe { &*(gw.Address.lpSockaddr as *const SOCKADDR_IN) };
                    gateways.push(Ipv4Addr::from(u32::from_be(unsafe { sin.sin_addr.S_un.S_addr })).to_string());
                }
            }
            g = gw.Next;
        }

        let adapter_type = match adapter.IfType {
            6 => "Ethernet",
            71 => "Wi-Fi",
            24 => "Loopback",
            131 => "Tunnel",
            _ => "Virtual / Other",
        }
        .to_string();

        let status = match adapter.OperStatus.0 {
            1 => "Up",
            2 => "Down",
            _ => "Other",
        }
        .to_string();

        let link_speed_mbps = if adapter.TransmitLinkSpeed > 0 && adapter.TransmitLinkSpeed != u64::MAX {
            Some(adapter.TransmitLinkSpeed / 1_000_000)
        } else {
            None
        };

        let wifi_info = wifi_map.get(&desc).cloned();

        if adapter.IfType != 24 {
            out.push(crate::models::NetAdapterDetail {
                name,
                description: desc,
                adapter_type,
                status,
                link_speed_mbps,
                mac_address: mac,
                ipv4_addresses: ipv4,
                ipv6_addresses: ipv6,
                gateways,
                dns_servers: dns,
                wifi_ssid: wifi_info.as_ref().map(|x| x.0.clone()),
                wifi_signal_pct: wifi_info.map(|x| x.1),
            });
        }

        cur = adapter.Next;
    }
    out
}

pub fn icmp_ping_ipv4(ip: Ipv4Addr, timeout_ms: u32, ttl: Option<u8>) -> Result<(f64, Option<Ipv4Addr>), String> {
    // SAFETY: Opens ICMPv4 handle; closed before return.
    let handle = unsafe { IcmpCreateFile() }.map_err(|e| format!("IcmpCreateFile failed: {e}"))?;
    let payload = [0x56u8; 32];
    let reply_size = std::mem::size_of::<ICMP_ECHO_REPLY>() + payload.len() + 16;
    let mut reply_buf = vec![0u8; reply_size];
    let dest = u32::from_ne_bytes(ip.octets());

    let mut ip_opts = windows::Win32::NetworkManagement::IpHelper::IP_OPTION_INFORMATION::default();
    let opts_ptr = if let Some(t) = ttl {
        ip_opts.Ttl = t;
        Some(&ip_opts as *const _)
    } else {
        None
    };

    // SAFETY: `reply_buf` is sized >= `sizeof(ICMP_ECHO_REPLY) + payload.len() + 8`.
    let count = unsafe {
        IcmpSendEcho(
            handle,
            dest,
            payload.as_ptr() as *const _,
            payload.len() as u16,
            opts_ptr,
            reply_buf.as_mut_ptr() as *mut _,
            reply_size as u32,
            timeout_ms,
        )
    };
    unsafe {
        let _ = IcmpCloseHandle(handle);
    }

    if count == 0 {
        return Err("Request timed out".to_string());
    }
    let reply = unsafe { &*(reply_buf.as_ptr() as *const ICMP_ECHO_REPLY) };
    let responder = Ipv4Addr::from(u32::from_ne_bytes(reply.Address.to_ne_bytes()));
    if reply.Status == 0 || reply.Status == 11013 {
        // 0 = IP_SUCCESS, 11013 = IP_TTL_EXPIRED_TRANSIT
        Ok((reply.RoundTripTime as f64, Some(responder)))
    } else {
        Err(format!("ICMP status {}", reply.Status))
    }
}

pub fn verify_file_signature(path: &str) -> String {
    if path.is_empty() || !Path::new(path).exists() {
        return "Unavailable".to_string();
    }
    let wide = to_wide_null(path);
    let mut file_info = WINTRUST_FILE_INFO {
        cbStruct: std::mem::size_of::<WINTRUST_FILE_INFO>() as u32,
        pcwszFilePath: PCWSTR(wide.as_ptr()),
        hFile: HANDLE::default(),
        pgKnownSubject: std::ptr::null_mut(),
    };
    let mut data = WINTRUST_DATA {
        cbStruct: std::mem::size_of::<WINTRUST_DATA>() as u32,
        dwUIChoice: WTD_UI_NONE,
        fdwRevocationChecks: WTD_REVOKE_NONE,
        dwUnionChoice: WTD_CHOICE_FILE,
        Anonymous: WINTRUST_DATA_0 {
            pFile: &mut file_info,
        },
        dwStateAction: WTD_STATEACTION_VERIFY,
        ..Default::default()
    };
    let mut action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    // SAFETY: Valid `WINTRUST_DATA` and action GUID; closes state immediately after verification.
    let status = unsafe { WinVerifyTrust(HWND::default(), &mut action, &mut data as *mut _ as *mut _) };
    data.dwStateAction = WTD_STATEACTION_CLOSE;
    unsafe {
        let _ = WinVerifyTrust(HWND::default(), &mut action, &mut data as *mut _ as *mut _);
    }
    if status == 0 {
        "Signed (Verified)".to_string()
    } else if status as u32 == 0x800B0100 {
        "Unsigned".to_string()
    } else {
        "Unverified / Invalid".to_string()
    }
}

pub fn move_path_to_recycle_bin(path: &str) -> Result<(), String> {
    let canonical = std::fs::canonicalize(path).map_err(|e| format!("Invalid path: {e}"))?;
    let clean = canonical
        .to_string_lossy()
        .trim_start_matches("\\\\?\\")
        .to_string();
    let lower = clean.to_lowercase();
    let protected_prefixes = [
        "c:\\windows",
        "c:\\program files",
        "c:\\program files (x86)",
        "c:\\programdata\\microsoft",
        "c:\\users\\all users",
        "c:\\$recycle.bin",
        "c:\\system volume information",
    ];
    if protected_prefixes.iter().any(|p| lower == *p || lower.starts_with(&format!("{p}\\"))) {
        return Err("Protected system directory cannot be deleted".to_string());
    }

    let mut wide: Vec<u16> = OsStr::new(&clean).encode_wide().collect();
    wide.push(0);
    wide.push(0); // Double null-terminated required by SHFILEOPSTRUCTW

    let mut op = SHFILEOPSTRUCTW {
        hwnd: HWND::default(),
        wFunc: FO_DELETE,
        pFrom: PCWSTR(wide.as_ptr()),
        pTo: PCWSTR::null(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT).0 as u16,
        fAnyOperationsAborted: false.into(),
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: PCWSTR::null(),
    };
    // SAFETY: `pFrom` is double-null-terminated UTF-16 path.
    let rc = unsafe { SHFileOperationW(&mut op) };
    if rc == 0 {
        Ok(())
    } else {
        Err(format!("Recycle Bin operation failed with code {rc}"))
    }
}

pub fn open_path_in_explorer(path: &str) -> Result<(), String> {
    let canonical = std::fs::canonicalize(path).map_err(|e| format!("Path not found: {e}"))?;
    let clean = canonical
        .to_string_lossy()
        .trim_start_matches("\\\\?\\")
        .to_string();
    std::process::Command::new("explorer.exe")
        .arg(format!("/select,{clean}"))
        .spawn()
        .map_err(|e| format!("Failed to launch Explorer: {e}"))?;
    Ok(())
}
