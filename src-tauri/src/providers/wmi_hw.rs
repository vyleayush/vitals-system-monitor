//! WMI hardware discovery (Motherboard, BIOS, Memory Modules, OS/TPM/SecureBoot, Storage, Thermal Zones).
//! Queries run on demand or at slow intervals on a blocking thread so they never stall live telemetry.

use crate::models::{MemoryModuleInfo, MotherboardInfo, OsInfo, StorageDeviceInfo};
use serde::Deserialize;
use std::collections::HashMap;
use wmi::WMIConnection;

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct Win32BaseBoard {
    manufacturer: Option<String>,
    product: Option<String>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct Win32Bios {
    manufacturer: Option<String>,
    #[serde(rename = "SMBIOSBIOSVersion")]
    smbios_bios_version: Option<String>,
    release_date: Option<String>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct Win32PhysicalMemory {
    device_locator: Option<String>,
    bank_label: Option<String>,
    manufacturer: Option<String>,
    part_number: Option<String>,
    capacity: Option<u64>,
    speed: Option<u32>,
    configured_clock_speed: Option<u32>,
    #[serde(rename = "SMBIOSMemoryType")]
    smbios_memory_type: Option<u32>,
    form_factor: Option<u16>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct Win32PhysicalMemoryArray {
    memory_devices: Option<u32>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct Win32OperatingSystem {
    caption: Option<String>,
    version: Option<String>,
    build_number: Option<String>,
    os_architecture: Option<String>,
    install_date: Option<String>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct Win32ProcessorWmi {
    socket_designation: Option<String>,
    max_clock_speed: Option<u32>,
    virtualization_firmware_enabled: Option<bool>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct Win32DiskDrive {
    index: Option<u32>,
    model: Option<String>,
    manufacturer: Option<String>,
    interface_type: Option<String>,
    media_type: Option<String>,
    firmware_revision: Option<String>,
    serial_number: Option<String>,
    size: Option<u64>,
    status: Option<String>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct MsftPhysicalDisk {
    device_id: Option<String>,
    friendly_name: Option<String>,
    media_type: Option<u16>,
    bus_type: Option<u16>,
    health_status: Option<u16>,
    firmware_version: Option<String>,
    size: Option<u64>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct MsftStorageReliabilityCounter {
    device_id: Option<String>,
    temperature: Option<u32>,
    wear: Option<u32>,
    power_on_hours: Option<u32>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct MsAcpiThermalZoneTemperature {
    instance_name: Option<String>,
    current_temperature: Option<u32>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "PascalCase")]
struct Win32Tpm {
    spec_version: Option<String>,
    is_enabled_initial_value: Option<bool>,
}

pub struct WmiStaticSnapshot {
    pub motherboard: MotherboardInfo,
    pub memory_modules: Vec<MemoryModuleInfo>,
    pub memory_slots: Option<u32>,
    pub socket: String,
    pub max_clock_mhz: Option<u64>,
    pub virtualization_enabled: Option<bool>,
    pub os_edition: String,
    pub os_version: String,
    pub os_build: String,
    pub os_arch: String,
    pub os_install_date: Option<String>,
    pub tpm_present: Option<bool>,
    pub tpm_version: Option<String>,
    pub secure_boot: Option<bool>,
    pub storage_drives: Vec<StorageDeviceInfo>,
}

fn clean_str(s: Option<String>, fallback: &str) -> String {
    s.map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| fallback.to_string())
}

fn memory_type_label(code: Option<u32>) -> String {
    match code.unwrap_or(0) {
        20 => "DDR",
        21 => "DDR2",
        24 => "DDR3",
        26 => "DDR4",
        30 => "LPDDR4",
        34 => "DDR5",
        35 => "LPDDR5",
        _ => "Unknown",
    }
    .to_string()
}

fn form_factor_label(code: Option<u16>) -> String {
    match code.unwrap_or(0) {
        8 => "DIMM",
        12 => "SO-DIMM",
        _ => "Module",
    }
    .to_string()
}

fn format_wmi_date(raw: Option<String>) -> Option<String> {
    let s = raw?;
    if s.len() >= 8 {
        Some(format!("{}-{}-{}", &s[0..4], &s[4..6], &s[6..8]))
    } else {
        Some(s)
    }
}

fn redact_serial(serial: Option<String>) -> String {
    let s = serial.unwrap_or_default().trim().to_string();
    if s.is_empty() {
        return "Unavailable".to_string();
    }
    if s.len() <= 4 {
        return "••••".to_string();
    }
    format!("••••{}", &s[s.len() - 4..])
}

pub fn collect_wmi_static() -> WmiStaticSnapshot {
    let wmi_cimv2 = WMIConnection::new().ok();

    let mut motherboard = MotherboardInfo {
        manufacturer: "Unavailable".into(),
        model: "Unavailable".into(),
        bios_vendor: "Unavailable".into(),
        bios_version: "Unavailable".into(),
        bios_release_date: "Unavailable".into(),
        chipset: None,
    };

    let mut memory_modules = Vec::new();
    let mut memory_slots = None;
    let mut socket = "Unavailable".to_string();
    let mut max_clock_mhz = None;
    let mut virtualization_enabled = None;
    let mut os_edition = "Windows".to_string();
    let mut os_version = "".to_string();
    let mut os_build = "".to_string();
    let mut os_arch = std::env::consts::ARCH.to_string();
    let mut os_install_date = None;
    let mut storage_drives = Vec::new();

    if let Some(conn) = &wmi_cimv2 {
        if let Ok(boards) = conn.raw_query::<Win32BaseBoard>("SELECT Manufacturer, Product FROM Win32_BaseBoard") {
            if let Some(b) = boards.into_iter().next() {
                motherboard.manufacturer = clean_str(b.manufacturer, "Unavailable");
                motherboard.model = clean_str(b.product, "Unavailable");
            }
        }
        if let Ok(bios) = conn.raw_query::<Win32Bios>("SELECT Manufacturer, SMBIOSBIOSVersion, ReleaseDate FROM Win32_BIOS") {
            if let Some(b) = bios.into_iter().next() {
                motherboard.bios_vendor = clean_str(b.manufacturer, "Unavailable");
                motherboard.bios_version = clean_str(b.smbios_bios_version, "Unavailable");
                motherboard.bios_release_date = format_wmi_date(b.release_date).unwrap_or_else(|| "Unavailable".into());
            }
        }
        if let Ok(arrs) = conn.raw_query::<Win32PhysicalMemoryArray>("SELECT MemoryDevices FROM Win32_PhysicalMemoryArray") {
            let total: u32 = arrs.into_iter().filter_map(|a| a.memory_devices).sum();
            if total > 0 {
                memory_slots = Some(total);
            }
        }
        if let Ok(mems) = conn.raw_query::<Win32PhysicalMemory>(
            "SELECT DeviceLocator, BankLabel, Manufacturer, PartNumber, Capacity, Speed, ConfiguredClockSpeed, SMBIOSMemoryType, FormFactor FROM Win32_PhysicalMemory",
        ) {
            for m in mems {
                let cap = m.capacity.unwrap_or(0);
                if cap == 0 {
                    continue;
                }
                memory_modules.push(MemoryModuleInfo {
                    slot: clean_str(m.device_locator.or(m.bank_label), "DIMM"),
                    manufacturer: clean_str(m.manufacturer, "Unknown"),
                    part_number: clean_str(m.part_number, "—"),
                    capacity_bytes: cap,
                    speed_mhz: m.configured_clock_speed.or(m.speed),
                    memory_type: memory_type_label(m.smbios_memory_type),
                    form_factor: form_factor_label(m.form_factor),
                });
            }
        }
        if let Ok(cpus) = conn.raw_query::<Win32ProcessorWmi>(
            "SELECT SocketDesignation, MaxClockSpeed, VirtualizationFirmwareEnabled FROM Win32_Processor",
        ) {
            if let Some(c) = cpus.into_iter().next() {
                socket = clean_str(c.socket_designation, "Unavailable");
                max_clock_mhz = c.max_clock_speed.map(|v| v as u64);
                virtualization_enabled = c.virtualization_firmware_enabled;
            }
        }
        if let Ok(oses) = conn.raw_query::<Win32OperatingSystem>(
            "SELECT Caption, Version, BuildNumber, OSArchitecture, InstallDate FROM Win32_OperatingSystem",
        ) {
            if let Some(o) = oses.into_iter().next() {
                os_edition = clean_str(o.caption, "Windows");
                os_version = clean_str(o.version, "");
                os_build = clean_str(o.build_number, "");
                os_arch = clean_str(o.os_architecture, std::env::consts::ARCH);
                os_install_date = format_wmi_date(o.install_date);
            }
        }

        // Storage physical drives + Storage namespace reliability counters
        let mut msft_map: HashMap<u32, MsftPhysicalDisk> = HashMap::new();
        let mut rel_map: HashMap<u32, MsftStorageReliabilityCounter> = HashMap::new();
        if let Ok(stor_conn) = WMIConnection::with_namespace_path("ROOT\\Microsoft\\Windows\\Storage") {
            if let Ok(pds) = stor_conn.raw_query::<MsftPhysicalDisk>(
                "SELECT DeviceId, FriendlyName, MediaType, BusType, HealthStatus, FirmwareVersion, Size FROM MSFT_PhysicalDisk",
            ) {
                for pd in pds {
                    if let Some(idx) = pd.device_id.as_deref().and_then(|s| s.parse::<u32>().ok()) {
                        msft_map.insert(idx, pd);
                    }
                }
            }
            if let Ok(rels) = stor_conn.raw_query::<MsftStorageReliabilityCounter>(
                "SELECT DeviceId, Temperature, Wear, PowerOnHours, ReadErrorsTotal FROM MSFT_StorageReliabilityCounter",
            ) {
                for r in rels {
                    if let Some(idx) = r.device_id.as_deref().and_then(|s| s.parse::<u32>().ok()) {
                        rel_map.insert(idx, r);
                    }
                }
            }
        }

        if let Ok(disks) = conn.raw_query::<Win32DiskDrive>(
            "SELECT Index, Model, Manufacturer, InterfaceType, MediaType, FirmwareRevision, SerialNumber, Size, Status FROM Win32_DiskDrive",
        ) {
            for d in disks {
                let idx = d.index.unwrap_or(0);
                let msft = msft_map.get(&idx);
                let rel = rel_map.get(&idx);
                let bus = msft.and_then(|m| m.bus_type).unwrap_or(0);
                let media = msft.and_then(|m| m.media_type).unwrap_or(0);
                let interface_type = match bus {
                    17 => "NVMe",
                    11 => "SATA",
                    7 => "USB",
                    8 => "RAID",
                    10 => "SAS",
                    _ => d.interface_type.as_deref().unwrap_or("Unknown"),
                }
                .to_string();
                let drive_type = match (bus, media) {
                    (17, _) => "NVMe SSD",
                    (7, _) => "USB Storage",
                    (_, 4) => "SSD",
                    (_, 3) => "HDD",
                    _ => d.media_type.as_deref().unwrap_or("Drive"),
                }
                .to_string();
                let health = match msft.and_then(|m| m.health_status) {
                    Some(0) => "Healthy",
                    Some(1) => "Warning",
                    Some(2) => "Unhealthy",
                    _ => d.status.as_deref().unwrap_or("Unknown"),
                }
                .to_string();

                let model = msft
                    .and_then(|m| m.friendly_name.clone())
                    .or(d.model)
                    .unwrap_or_else(|| format!("PhysicalDrive{idx}"));

                storage_drives.push(StorageDeviceInfo {
                    id: format!("disk-{idx}"),
                    device_index: idx,
                    model: model.trim().to_string(),
                    manufacturer: clean_str(d.manufacturer, "Standard"),
                    drive_type,
                    interface_type: interface_type.clone(),
                    firmware: clean_str(
                        msft.and_then(|m| m.firmware_version.clone()).or(d.firmware_revision),
                        "Unavailable",
                    ),
                    serial_redacted: redact_serial(d.serial_number),
                    total_bytes: msft.and_then(|m| m.size).or(d.size).unwrap_or(0),
                    smart_health_status: health,
                    wear_pct_used: rel.and_then(|r| r.wear),
                    temp_c: rel.and_then(|r| r.temperature).map(|t| t as f64),
                    power_on_hours: rel.and_then(|r| r.power_on_hours).map(|h| h as u64),
                    total_host_reads_gb: None,
                    total_host_writes_gb: None,
                    is_removable: bus == 7,
                    volumes: Vec::new(),
                });
            }
        }
    }

    // TPM & Secure Boot checks (safe read-only registry + WMI)
    let mut tpm_present = None;
    let mut tpm_version = None;
    if let Ok(tpm_conn) = WMIConnection::with_namespace_path("ROOT\\CIMV2\\Security\\MicrosoftTpm") {
        if let Ok(tpms) = tpm_conn.raw_query::<Win32Tpm>("SELECT SpecVersion, IsEnabled_InitialValue FROM Win32_Tpm") {
            if let Some(t) = tpms.into_iter().next() {
                tpm_present = t.is_enabled_initial_value.or(Some(true));
                tpm_version = t.spec_version;
            }
        }
    }
    let secure_boot = read_secure_boot_registry();

    WmiStaticSnapshot {
        motherboard,
        memory_modules,
        memory_slots,
        socket,
        max_clock_mhz,
        virtualization_enabled,
        os_edition,
        os_version,
        os_build,
        os_arch,
        os_install_date,
        tpm_present,
        tpm_version,
        secure_boot,
        storage_drives,
    }
}

fn read_secure_boot_registry() -> Option<bool> {
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ, REG_VALUE_TYPE,
    };
    let subkey = crate::win_api::to_wide_null("SYSTEM\\CurrentControlSet\\Control\\SecureBoot\\State");
    let valname = crate::win_api::to_wide_null("UEFISecureBootEnabled");
    let mut hkey = HKEY::default();
    // SAFETY: Read-only registry open on HKLM SecureBoot state key.
    let rc = unsafe {
        RegOpenKeyExW(
            HKEY_LOCAL_MACHINE,
            windows::core::PCWSTR(subkey.as_ptr()),
            Some(0),
            KEY_READ,
            &mut hkey,
        )
    };
    if rc.is_err() {
        return None;
    }
    let mut data: u32 = 0;
    let mut size: u32 = 4;
    let mut ty = REG_VALUE_TYPE::default();
    let qrc = unsafe {
        RegQueryValueExW(
            hkey,
            windows::core::PCWSTR(valname.as_ptr()),
            None,
            Some(&mut ty),
            Some(&mut data as *mut u32 as *mut u8),
            Some(&mut size),
        )
    };
    unsafe {
        let _ = RegCloseKey(hkey);
    }
    if qrc.is_ok() {
        Some(data == 1)
    } else {
        None
    }
}

/// Reads ACPI thermal zones (`ROOT\WMI` -> `MSAcpi_ThermalZoneTemperature`) where motherboard exposes them.
pub fn read_acpi_thermal_zones() -> Vec<(String, f64)> {
    let mut zones = Vec::new();
    let Ok(conn) = WMIConnection::with_namespace_path("ROOT\\WMI") else {
        return zones;
    };
    if let Ok(rows) = conn.raw_query::<MsAcpiThermalZoneTemperature>(
        "SELECT InstanceName, CurrentTemperature FROM MSAcpi_ThermalZoneTemperature",
    ) {
        for r in rows {
            if let Some(dk) = r.current_temperature {
                let c = (dk as f64) / 10.0 - 273.15;
                if c > -20.0 && c < 130.0 {
                    let name = clean_str(r.instance_name, "ACPI Thermal Zone");
                    zones.push((name, (c * 10.0).round() / 10.0));
                }
            }
        }
    }
    zones
}

pub fn build_os_info(wmi: &WmiStaticSnapshot, uptime_secs: u64) -> OsInfo {
    let hostname = sysinfo::System::host_name().unwrap_or_else(|_| "Windows-PC".into());
    OsInfo {
        name: "Microsoft Windows".to_string(),
        edition: wmi.os_edition.clone(),
        version: wmi.os_version.clone(),
        build_number: wmi.os_build.clone(),
        architecture: wmi.os_arch.clone(),
        hostname,
        install_date: wmi.os_install_date.clone(),
        uptime_secs,
        secure_boot: wmi.secure_boot,
        tpm_present: wmi.tpm_present,
        tpm_version: wmi.tpm_version.clone(),
        virtualization_status: wmi.virtualization_enabled.map(|v| {
            if v { "Enabled in Firmware" } else { "Disabled in Firmware" }.to_string()
        }),
    }
}
