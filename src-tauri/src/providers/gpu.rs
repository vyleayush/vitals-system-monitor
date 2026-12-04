//! GPU monitoring provider combining NVML (NVIDIA), DXGI adapter enumeration, and PDH GPU Engine / Memory counters (AMD, Intel, multi-GPU).

use crate::models::GpuLiveMetrics;
use crate::win_api::PdhSnapshot;
use nvml_wrapper::enum_wrappers::device::{Clock, TemperatureSensor};
use nvml_wrapper::Nvml;
use std::collections::HashMap;
use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};

pub struct GpuProvider {
    nvml: Option<Nvml>,
    nvml_error: Option<String>,
}

// SAFETY: `Nvml` uses thread-safe C library handle internally; accessed behind sampler mutex/sync.
unsafe impl Send for GpuProvider {}

impl GpuProvider {
    pub fn new() -> Self {
        match Nvml::init() {
            Ok(nvml) => Self {
                nvml: Some(nvml),
                nvml_error: None,
            },
            Err(e) => Self {
                nvml: None,
                nvml_error: Some(format!("NVML unavailable: {e}")),
            },
        }
    }

    pub fn health_status(&self) -> (String, String) {
        if let Some(nv) = &self.nvml {
            let count = nv.device_count().unwrap_or(0);
            let drv = nv.sys_driver_version().unwrap_or_else(|_| "Unknown".into());
            ("ok".into(), format!("NVML active ({count} NVIDIA GPU, driver {drv}) + DXGI/PDH"))
        } else {
            (
                "degraded".into(),
                self.nvml_error
                    .clone()
                    .unwrap_or_else(|| "DXGI/PDH fallback active".into()),
            )
        }
    }

    pub fn sample(&self, pdh: &PdhSnapshot) -> Vec<GpuLiveMetrics> {
        let mut out = Vec::new();
        let nvml_by_luid: HashMap<(u32, i32), GpuLiveMetrics> = HashMap::new();
        let mut nvml_by_name: HashMap<String, GpuLiveMetrics> = HashMap::new();

        if let Some(nvml) = &self.nvml {
            let drv = nvml
                .sys_driver_version()
                .unwrap_or_else(|_| "Unavailable".to_string());
            let count = nvml.device_count().unwrap_or(0);
            for i in 0..count {
                if let Ok(dev) = nvml.device_by_index(i) {
                    let name = dev.name().unwrap_or_else(|_| format!("NVIDIA GPU {i}"));
                    let util = dev.utilization_rates().ok();
                    let mem = dev.memory_info().ok();
                    let temp = dev.temperature(TemperatureSensor::Gpu).ok().map(|v| v as f64);
                    let core_clk = dev.clock_info(Clock::Graphics).ok();
                    let mem_clk = dev.clock_info(Clock::Memory).ok();
                    let power_w = dev.power_usage().ok().map(|mw| (mw as f64) / 1000.0);
                    let power_lim = dev.enforced_power_limit().ok().map(|mw| (mw as f64) / 1000.0);
                    let fan = dev.fan_speed(0).ok();
                    let pcie_gen = dev.current_pcie_link_gen().ok();
                    let pcie_width = dev.current_pcie_link_width().ok();
                    let pstate = dev.performance_state().ok().map(|p| format!("{p:?}"));
                    let enc = dev.encoder_utilization().ok().map(|u| u.utilization as f64);
                    let dec = dev.decoder_utilization().ok().map(|u| u.utilization as f64);
                    let throttle = dev
                        .current_throttle_reasons()
                        .ok()
                        .map(|r| decode_throttle_bits(r.bits()))
                        .unwrap_or_default();

                    let metrics = GpuLiveMetrics {
                        id: format!("nvml-{i}"),
                        index: i,
                        name: name.clone(),
                        vendor: "NVIDIA".to_string(),
                        is_integrated: false,
                        driver_version: drv.clone(),
                        source: "NVML".to_string(),
                        utilization_pct: util.as_ref().map(|u| u.gpu as f64),
                        graphics_pct: util.as_ref().map(|u| u.gpu as f64),
                        compute_pct: None,
                        encoder_pct: enc,
                        decoder_pct: dec,
                        vram_used_bytes: mem.as_ref().map(|m| m.used),
                        vram_total_bytes: mem.as_ref().map(|m| m.total),
                        shared_used_bytes: None,
                        temp_c: temp,
                        hotspot_temp_c: None,
                        memory_temp_c: None,
                        core_clock_mhz: core_clk,
                        mem_clock_mhz: mem_clk,
                        power_w,
                        power_limit_w: power_lim,
                        fan_pct: fan,
                        pcie_gen,
                        pcie_width,
                        pstate,
                        throttle_reasons: throttle,
                        supported_apis: vec![
                            "DirectX 12 Ultimate".into(),
                            "Vulkan 1.3".into(),
                            "CUDA / NVML".into(),
                        ],
                    };
                    nvml_by_name.insert(name.to_lowercase(), metrics);
                }
            }
        }

        // Enumerate DXGI adapters for multi-GPU (Intel iGPU, AMD Radeon, NVIDIA LUID matching for PDH shared memory & 3D/Compute engines)
        let dxgi_adapters = enumerate_dxgi_adapters();
        let pdh_luid_engines = aggregate_pdh_gpu_engines(pdh);
        let pdh_luid_mem = aggregate_pdh_gpu_memory(pdh);

        let mut matched_nvml = HashMap::new();
        for (idx, ad) in dxgi_adapters.into_iter().enumerate() {
            // Skip Microsoft Basic Render Driver (software adapter)
            if ad.vendor_id == 0x1414 {
                continue;
            }
            let luid_key = format!("0x{:08X}_0x{:08X}", ad.luid_high, ad.luid_low);
            let eng = pdh_luid_engines.get(&luid_key);
            let pmem = pdh_luid_mem.get(&luid_key);

            if let Some((_, mut nv)) = nvml_by_name
                .iter()
                .find(|(k, _)| ad.name.to_lowercase().contains(k.as_str()) || k.contains(&ad.name.to_lowercase()))
                .map(|(k, v)| (k.clone(), v.clone()))
            {
                nv.index = idx as u32;
                if let Some(e) = eng {
                    if nv.graphics_pct.is_none() {
                        nv.graphics_pct = e.eng_3d;
                    }
                    nv.compute_pct = e.compute;
                    if nv.encoder_pct.is_none() {
                        nv.encoder_pct = e.encode;
                    }
                    if nv.decoder_pct.is_none() {
                        nv.decoder_pct = e.decode;
                    }
                }
                if let Some(m) = pmem {
                    nv.shared_used_bytes = m.shared;
                }
                matched_nvml.insert(nv.name.to_lowercase(), true);
                out.push(nv);
                continue;
            }

            let vendor = match ad.vendor_id {
                0x10DE => "NVIDIA",
                0x1002 => "AMD",
                0x8086 => "Intel",
                _ => "Unknown",
            }
            .to_string();

            let is_integrated = ad.dedicated_vram_bytes < 512 * 1024 * 1024 && ad.shared_mem_bytes > ad.dedicated_vram_bytes;
            let util_3d = eng.and_then(|e| e.eng_3d);
            let compute = eng.and_then(|e| e.compute);
            let encode = eng.and_then(|e| e.encode);
            let decode = eng.and_then(|e| e.decode);
            let overall = [util_3d, compute, encode, decode]
                .into_iter()
                .flatten()
                .fold(None, |acc: Option<f64>, v| Some(acc.map_or(v, |a| a.max(v))));

            out.push(GpuLiveMetrics {
                id: format!("dxgi-{idx}"),
                index: idx as u32,
                name: ad.name,
                vendor,
                is_integrated,
                driver_version: "Windows WDDM".to_string(),
                source: "DXGI + PDH".to_string(),
                utilization_pct: overall,
                graphics_pct: util_3d,
                compute_pct: compute,
                encoder_pct: encode,
                decoder_pct: decode,
                vram_used_bytes: pmem.and_then(|m| m.dedicated),
                vram_total_bytes: if ad.dedicated_vram_bytes > 0 {
                    Some(ad.dedicated_vram_bytes)
                } else {
                    None
                },
                shared_used_bytes: pmem.and_then(|m| m.shared),
                temp_c: None,
                hotspot_temp_c: None,
                memory_temp_c: None,
                core_clock_mhz: None,
                mem_clock_mhz: None,
                power_w: None,
                power_limit_w: None,
                fan_pct: None,
                pcie_gen: None,
                pcie_width: None,
                pstate: None,
                throttle_reasons: Vec::new(),
                supported_apis: vec!["DirectX 12".into(), "Vulkan".into()],
            });
        }

        // Ensure any NVML devices not matched by DXGI still appear
        for (k, nv) in nvml_by_name {
            if !matched_nvml.contains_key(&k) {
                out.push(nv);
            }
        }
        let _ = nvml_by_luid;
        out
    }
}

struct DxgiAdapterRaw {
    name: String,
    vendor_id: u32,
    dedicated_vram_bytes: u64,
    shared_mem_bytes: u64,
    luid_low: u32,
    luid_high: i32,
}

fn enumerate_dxgi_adapters() -> Vec<DxgiAdapterRaw> {
    let mut res = Vec::new();
    let Ok(factory) = (unsafe { CreateDXGIFactory1::<IDXGIFactory1>() }) else {
        return res;
    };
    let mut idx = 0u32;
    loop {
        let Ok(adapter) = (unsafe { factory.EnumAdapters1(idx) }) else {
            break;
        };
        if let Ok(desc) = unsafe { adapter.GetDesc1() } {
            res.push(DxgiAdapterRaw {
                name: crate::win_api::from_wide_slice(&desc.Description),
                vendor_id: desc.VendorId,
                dedicated_vram_bytes: desc.DedicatedVideoMemory as u64,
                shared_mem_bytes: desc.SharedSystemMemory as u64,
                luid_low: desc.AdapterLuid.LowPart,
                luid_high: desc.AdapterLuid.HighPart,
            });
        }
        idx += 1;
    }
    res
}

#[derive(Default)]
struct EngineAgg {
    eng_3d: Option<f64>,
    compute: Option<f64>,
    encode: Option<f64>,
    decode: Option<f64>,
}

fn extract_luid(instance: &str) -> Option<String> {
    let pos = instance.find("luid_")?;
    let rest = &instance[pos + 5..];
    let parts: Vec<&str> = rest.split('_').collect();
    if parts.len() >= 2 {
        Some(format!("{}_{}", parts[0].to_uppercase().replace("0X", "0x"), parts[1].to_uppercase().replace("0X", "0x")))
    } else {
        None
    }
}

fn aggregate_pdh_gpu_engines(pdh: &PdhSnapshot) -> HashMap<String, EngineAgg> {
    let mut map: HashMap<String, EngineAgg> = HashMap::new();
    for (inst, &val) in &pdh.gpu_engine_util {
        let Some(luid) = extract_luid(inst) else { continue };
        let entry = map.entry(luid).or_default();
        let lower = inst.to_lowercase();
        if lower.contains("engtype_3d") {
            entry.eng_3d = Some(entry.eng_3d.unwrap_or(0.0) + val);
        } else if lower.contains("engtype_compute") || lower.contains("engtype_cuda") {
            entry.compute = Some(entry.compute.unwrap_or(0.0) + val);
        } else if lower.contains("engtype_videoencode") {
            entry.encode = Some(entry.encode.unwrap_or(0.0) + val);
        } else if lower.contains("engtype_videodecode") {
            entry.decode = Some(entry.decode.unwrap_or(0.0) + val);
        }
    }
    for v in map.values_mut() {
        if let Some(x) = v.eng_3d.as_mut() { *x = x.clamp(0.0, 100.0); }
        if let Some(x) = v.compute.as_mut() { *x = x.clamp(0.0, 100.0); }
        if let Some(x) = v.encode.as_mut() { *x = x.clamp(0.0, 100.0); }
        if let Some(x) = v.decode.as_mut() { *x = x.clamp(0.0, 100.0); }
    }
    map
}

#[derive(Default)]
struct GpuMemAgg {
    dedicated: Option<u64>,
    shared: Option<u64>,
}

fn aggregate_pdh_gpu_memory(pdh: &PdhSnapshot) -> HashMap<String, GpuMemAgg> {
    let mut map: HashMap<String, GpuMemAgg> = HashMap::new();
    for (inst, &val) in &pdh.gpu_ded_mem {
        if let Some(luid) = extract_luid(inst) {
            map.entry(luid).or_default().dedicated = Some(val.max(0.0) as u64);
        }
    }
    for (inst, &val) in &pdh.gpu_shared_mem {
        if let Some(luid) = extract_luid(inst) {
            map.entry(luid).or_default().shared = Some(val.max(0.0) as u64);
        }
    }
    map
}

fn decode_throttle_bits(bits: u64) -> Vec<String> {
    let mut reasons = Vec::new();
    if (bits & 0x0000_0001) != 0 { reasons.push("GPU Idle".into()); }
    if (bits & 0x0000_0002) != 0 { reasons.push("App Clocks".into()); }
    if (bits & 0x0000_0004) != 0 { reasons.push("Power Cap".into()); }
    if (bits & 0x0000_0008) != 0 { reasons.push("Thermal Slowdown (SW)".into()); }
    if (bits & 0x0000_0020) != 0 { reasons.push("Thermal Slowdown (HW)".into()); }
    if (bits & 0x0000_0040) != 0 { reasons.push("Power Brake (HW)".into()); }
    reasons
}
