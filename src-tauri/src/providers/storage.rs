//! Storage inventory, IOCTL NVMe/SATA temperature probe, and parallel WizTree-style directory analyzer.

use crate::models::{
    DuplicateGroup, FileEntryInfo, FileTypeStat, LogicalVolumeInfo, StorageDeviceInfo, StorageNode,
    StorageScanResult,
};
use crate::win_api::to_wide_null;
use rayon::prelude::*;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{BinaryHeap, HashMap};
use std::fs::{self, File};
use std::io::Read;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Instant, UNIX_EPOCH};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, GENERIC_READ};
use windows::Win32::Storage::FileSystem::{
    CreateFileW, FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_REPARSE_POINT, FILE_SHARE_READ,
    FILE_SHARE_WRITE, OPEN_EXISTING,
};
use windows::Win32::System::IO::DeviceIoControl;
use windows::Win32::System::Ioctl::{
    PropertyStandardQuery, StorageDeviceTemperatureProperty, STORAGE_PROPERTY_QUERY,
    STORAGE_TEMPERATURE_DATA_DESCRIPTOR,
};

#[derive(Debug, Clone, Serialize)]
pub struct ScanProgressEvent {
    pub files_scanned: u64,
    pub bytes_scanned: u64,
    pub current_path: String,
    pub stage: String,
}

/// Probes drive temperature safely via `IOCTL_STORAGE_QUERY_PROPERTY` (`StorageDeviceTemperatureProperty`).
/// Falls back cleanly to `None` when the storage controller denies unprivileged handle access.
pub fn query_drive_temperature_ioctl(device_index: u32) -> Option<f64> {
    let path = format!("\\\\.\\PhysicalDrive{device_index}");
    let wide = to_wide_null(&path);
    // SAFETY: Read-only shared device open; returns invalid handle if unprivileged or missing.
    let handle = unsafe {
        CreateFileW(
            PCWSTR(wide.as_ptr()),
            GENERIC_READ.0,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            None,
            OPEN_EXISTING,
            Default::default(),
            None,
        )
    }
    .ok()?;

    let query = STORAGE_PROPERTY_QUERY {
        PropertyId: StorageDeviceTemperatureProperty,
        QueryType: PropertyStandardQuery,
        AdditionalParameters: [0],
    };
    let mut desc = STORAGE_TEMPERATURE_DATA_DESCRIPTOR::default();
    let mut returned = 0u32;

    // SAFETY: Stack buffers `query` and `desc` match documented IOCTL input/output structs.
    let ok = unsafe {
        DeviceIoControl(
            handle,
            windows::Win32::System::Ioctl::IOCTL_STORAGE_QUERY_PROPERTY,
            Some(&query as *const _ as *const _),
            std::mem::size_of::<STORAGE_PROPERTY_QUERY>() as u32,
            Some(&mut desc as *mut _ as *mut _),
            std::mem::size_of::<STORAGE_TEMPERATURE_DATA_DESCRIPTOR>() as u32,
            Some(&mut returned),
            None,
        )
    };
    unsafe {
        let _ = CloseHandle(handle);
    }

    if ok.is_ok() && desc.InfoCount > 0 {
        let temp = desc.TemperatureInfo[0].Temperature as f64;
        if temp > -20.0 && temp < 120.0 {
            return Some(temp);
        }
    }
    None
}

pub fn attach_volumes_and_temps(mut drives: Vec<StorageDeviceInfo>) -> Vec<StorageDeviceInfo> {
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let mut volumes: Vec<LogicalVolumeInfo> = Vec::new();
    if let Ok(ref d_list) = disks {
        for d in d_list {
            let mount = d.mount_point().to_string_lossy().to_string();
            let total = d.total_space();
            let avail = d.available_space();
            volumes.push(LogicalVolumeInfo {
                mount_point: mount,
                label: d.name().to_string_lossy().to_string(),
                file_system: d.file_system().to_string_lossy().to_string(),
                total_bytes: total,
                available_bytes: avail,
                used_bytes: total.saturating_sub(avail),
            });
        }
    }

    for drv in &mut drives {
        if drv.temp_c.is_none() {
            drv.temp_c = query_drive_temperature_ioctl(drv.device_index);
        }
    }

    // Attach logical volumes cleanly: if only 1 fixed drive or matching index 0 -> C:, attach unassigned volumes to drive 0
    if let Some(first) = drives.first_mut() {
        first.volumes = volumes;
    } else if !volumes.is_empty() {
        drives.push(StorageDeviceInfo {
            id: "disk-0".into(),
            device_index: 0,
            model: "Local Storage".into(),
            manufacturer: "Standard".into(),
            drive_type: "Drive".into(),
            interface_type: "Local".into(),
            firmware: "Unavailable".into(),
            serial_redacted: "Unavailable".into(),
            total_bytes: volumes.iter().map(|v| v.total_bytes).sum(),
            smart_health_status: "Unknown".into(),
            wear_pct_used: None,
            temp_c: None,
            power_on_hours: None,
            total_host_reads_gb: None,
            total_host_writes_gb: None,
            is_removable: false,
            volumes,
        });
    }

    drives
}

#[derive(Clone)]
struct RawFileRec {
    name: String,
    path: String,
    size: u64,
    modified_unix: u64,
    is_hidden: bool,
    is_temp: bool,
    ext: String,
}

#[derive(Clone, Eq, PartialEq)]
struct HeapItem {
    size: u64,
    idx: usize,
}

impl Ord for HeapItem {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        other.size.cmp(&self.size).then_with(|| self.idx.cmp(&other.idx))
    }
}
impl PartialOrd for HeapItem {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

pub fn scan_directory<F>(
    root_str: &str,
    cancel: Arc<AtomicBool>,
    include_duplicates: bool,
    on_progress: F,
) -> Result<StorageScanResult, String>
where
    F: Fn(ScanProgressEvent) + Send + Sync + 'static,
{
    let start = Instant::now();
    let root = PathBuf::from(root_str);
    if !root.exists() || !root.is_dir() {
        return Err(format!("Directory does not exist: {root_str}"));
    }

    let files_counter = Arc::new(AtomicU64::new(0));
    let bytes_counter = Arc::new(AtomicU64::new(0));
    let symlink_counter = Arc::new(AtomicU64::new(0));
    let denied_counter = Arc::new(AtomicU64::new(0));
    let folder_counter = Arc::new(AtomicU64::new(0));
    let progress_cb = Arc::new(on_progress);

    let (tree, flat_files, flat_folders) = scan_node_recursive(
        &root,
        0,
        6,
        &cancel,
        &files_counter,
        &bytes_counter,
        &symlink_counter,
        &denied_counter,
        &folder_counter,
        &progress_cb,
    );

    let cancelled = cancel.load(Ordering::Relaxed);

    // Compute largest files, temp files, hidden files, and extension breakdown
    let mut top_files_heap: BinaryHeap<HeapItem> = BinaryHeap::new();
    let mut temp_files: Vec<FileEntryInfo> = Vec::new();
    let mut hidden_files: Vec<FileEntryInfo> = Vec::new();
    let mut ext_map: HashMap<String, (u64, u64)> = HashMap::new();
    let mut size_groups: HashMap<u64, Vec<usize>> = HashMap::new();

    for (idx, f) in flat_files.iter().enumerate() {
        if top_files_heap.len() < 150 {
            top_files_heap.push(HeapItem { size: f.size, idx });
        } else if let Some(min) = top_files_heap.peek() {
            if f.size > min.size {
                top_files_heap.pop();
                top_files_heap.push(HeapItem { size: f.size, idx });
            }
        }

        if f.is_temp && f.size >= 1024 * 1024 && temp_files.len() < 200 {
            temp_files.push(to_file_entry(f));
        }
        if f.is_hidden && f.size >= 1024 * 1024 && hidden_files.len() < 200 {
            hidden_files.push(to_file_entry(f));
        }

        let ext_key = if f.ext.is_empty() { "(no ext)".to_string() } else { f.ext.clone() };
        let entry = ext_map.entry(ext_key).or_insert((0, 0));
        entry.0 = entry.0.saturating_add(f.size);
        entry.1 += 1;

        if include_duplicates && !cancelled && f.size >= 1024 * 1024 {
            size_groups.entry(f.size).or_default().push(idx);
        }
    }

    let mut largest_files: Vec<FileEntryInfo> = top_files_heap
        .into_iter()
        .map(|h| to_file_entry(&flat_files[h.idx]))
        .collect();
    largest_files.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    temp_files.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    hidden_files.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));

    let mut largest_folders = flat_folders;
    largest_folders.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    largest_folders.truncate(100);

    let mut file_types: Vec<FileTypeStat> = ext_map
        .into_iter()
        .map(|(extension, (total_bytes, file_count))| FileTypeStat {
            extension,
            total_bytes,
            file_count,
        })
        .collect();
    file_types.sort_by(|a, b| b.total_bytes.cmp(&a.total_bytes));
    file_types.truncate(24);

    let duplicates = if include_duplicates && !cancelled {
        progress_cb(ScanProgressEvent {
            files_scanned: files_counter.load(Ordering::Relaxed),
            bytes_scanned: bytes_counter.load(Ordering::Relaxed),
            current_path: "Hashing candidate duplicate files...".into(),
            stage: "duplicates".into(),
        });
        find_duplicates(&flat_files, size_groups, &cancel)
    } else {
        Vec::new()
    };

    Ok(StorageScanResult {
        root_path: root_str.to_string(),
        total_bytes: tree.size_bytes,
        total_files: files_counter.load(Ordering::Relaxed),
        total_folders: folder_counter.load(Ordering::Relaxed),
        duration_ms: start.elapsed().as_millis() as u64,
        cancelled,
        skipped_symlinks: symlink_counter.load(Ordering::Relaxed),
        access_denied_count: denied_counter.load(Ordering::Relaxed),
        tree,
        largest_files,
        largest_folders,
        temp_files,
        hidden_files,
        file_types,
        duplicates,
    })
}

fn to_file_entry(f: &RawFileRec) -> FileEntryInfo {
    FileEntryInfo {
        name: f.name.clone(),
        path: f.path.clone(),
        size_bytes: f.size,
        modified_unix: f.modified_unix,
        is_hidden: f.is_hidden,
        is_temp: f.is_temp,
        extension: f.ext.clone(),
    }
}

#[allow(clippy::too_many_arguments)]
fn scan_node_recursive<F>(
    path: &Path,
    depth: usize,
    max_tree_depth: usize,
    cancel: &Arc<AtomicBool>,
    files_counter: &Arc<AtomicU64>,
    bytes_counter: &Arc<AtomicU64>,
    symlink_counter: &Arc<AtomicU64>,
    denied_counter: &Arc<AtomicU64>,
    folder_counter: &Arc<AtomicU64>,
    progress_cb: &Arc<F>,
) -> (StorageNode, Vec<RawFileRec>, Vec<FileEntryInfo>)
where
    F: Fn(ScanProgressEvent) + Send + Sync + 'static,
{
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string());
    let path_str = path.to_string_lossy().to_string();

    if cancel.load(Ordering::Relaxed) {
        return (
            StorageNode {
                name,
                path: path_str,
                size_bytes: 0,
                file_count: 0,
                folder_count: 0,
                is_dir: true,
                modified_unix: 0,
                extension: String::new(),
                is_hidden: false,
                children: Vec::new(),
            },
            Vec::new(),
            Vec::new(),
        );
    }

    let entries = match fs::read_dir(path) {
        Ok(rd) => rd,
        Err(_) => {
            denied_counter.fetch_add(1, Ordering::Relaxed);
            return (
                StorageNode {
                    name,
                    path: path_str,
                    size_bytes: 0,
                    file_count: 0,
                    folder_count: 0,
                    is_dir: true,
                    modified_unix: 0,
                    extension: String::new(),
                    is_hidden: false,
                    children: Vec::new(),
                },
                Vec::new(),
                Vec::new(),
            );
        }
    };

    let mut subdirs = Vec::new();
    let mut local_files = Vec::new();
    let mut direct_size: u64 = 0;
    let mut direct_file_count: u64 = 0;

    for entry in entries.flatten() {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        let Ok(meta) = fs::symlink_metadata(entry.path()) else {
            denied_counter.fetch_add(1, Ordering::Relaxed);
            continue;
        };

        let attrs = meta.file_attributes();
        // Cycle & junction protection: never traverse Windows reparse points / symlinks
        if (attrs & FILE_ATTRIBUTE_REPARSE_POINT.0) != 0 || meta.file_type().is_symlink() {
            symlink_counter.fetch_add(1, Ordering::Relaxed);
            continue;
        }

        let is_hidden = (attrs & FILE_ATTRIBUTE_HIDDEN.0) != 0;

        if meta.is_dir() {
            folder_counter.fetch_add(1, Ordering::Relaxed);
            subdirs.push(entry.path());
        } else if meta.is_file() {
            let size = meta.file_size();
            let modified_unix = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let fname = entry.file_name().to_string_lossy().to_string();
            let fpath = entry.path().to_string_lossy().to_string();
            let ext = entry
                .path()
                .extension()
                .map(|e| format!(".{}", e.to_string_lossy().to_lowercase()))
                .unwrap_or_default();
            let lower_path = fpath.to_lowercase();
            let is_temp = matches!(ext.as_str(), ".tmp" | ".temp" | ".bak" | ".dmp" | ".log" | ".cache")
                || lower_path.contains("\\temp\\")
                || lower_path.contains("\\cache\\");

            direct_size = direct_size.saturating_add(size);
            direct_file_count += 1;
            let total_f = files_counter.fetch_add(1, Ordering::Relaxed) + 1;
            let total_b = bytes_counter.fetch_add(size, Ordering::Relaxed) + size;
            if total_f % 2000 == 0 {
                progress_cb(ScanProgressEvent {
                    files_scanned: total_f,
                    bytes_scanned: total_b,
                    current_path: fpath.clone(),
                    stage: "scanning".into(),
                });
            }

            local_files.push(RawFileRec {
                name: fname,
                path: fpath,
                size,
                modified_unix,
                is_hidden,
                is_temp,
                ext,
            });
        }
    }

    let child_results: Vec<(StorageNode, Vec<RawFileRec>, Vec<FileEntryInfo>)> = if depth < 2 {
        subdirs
            .par_iter()
            .map(|sd| {
                scan_node_recursive(
                    sd,
                    depth + 1,
                    max_tree_depth,
                    cancel,
                    files_counter,
                    bytes_counter,
                    symlink_counter,
                    denied_counter,
                    folder_counter,
                    progress_cb,
                )
            })
            .collect()
    } else {
        subdirs
            .iter()
            .map(|sd| {
                scan_node_recursive(
                    sd,
                    depth + 1,
                    max_tree_depth,
                    cancel,
                    files_counter,
                    bytes_counter,
                    symlink_counter,
                    denied_counter,
                    folder_counter,
                    progress_cb,
                )
            })
            .collect()
    };

    let mut total_size = direct_size;
    let mut total_files = direct_file_count;
    let mut total_folders = subdirs.len() as u64;
    let mut tree_children = Vec::new();
    let mut all_files = local_files.clone();
    let mut all_folders = Vec::new();

    for (child_node, mut child_files, mut child_folders) in child_results {
        total_size = total_size.saturating_add(child_node.size_bytes);
        total_files = total_files.saturating_add(child_node.file_count);
        total_folders = total_folders.saturating_add(child_node.folder_count);
        all_files.append(&mut child_files);
        all_folders.append(&mut child_folders);
        if depth < max_tree_depth {
            tree_children.push(child_node);
        }
    }

    if depth < max_tree_depth {
        for f in local_files {
            if f.size > 0 {
                tree_children.push(StorageNode {
                    name: f.name,
                    path: f.path,
                    size_bytes: f.size,
                    file_count: 1,
                    folder_count: 0,
                    is_dir: false,
                    modified_unix: f.modified_unix,
                    extension: f.ext,
                    is_hidden: f.is_hidden,
                    children: Vec::new(),
                });
            }
        }
        tree_children.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
        tree_children.truncate(40);
    }

    if depth > 0 && total_size >= 10 * 1024 * 1024 {
        all_folders.push(FileEntryInfo {
            name: name.clone(),
            path: path_str.clone(),
            size_bytes: total_size,
            modified_unix: 0,
            is_hidden: false,
            is_temp: false,
            extension: "folder".into(),
        });
    }

    let node = StorageNode {
        name,
        path: path_str,
        size_bytes: total_size,
        file_count: total_files,
        folder_count: total_folders,
        is_dir: true,
        modified_unix: 0,
        extension: String::new(),
        is_hidden: false,
        children: tree_children,
    };

    (node, all_files, all_folders)
}

fn find_duplicates(
    files: &[RawFileRec],
    size_groups: HashMap<u64, Vec<usize>>,
    cancel: &Arc<AtomicBool>,
) -> Vec<DuplicateGroup> {
    let candidates: Vec<(u64, Vec<usize>)> = size_groups
        .into_iter()
        .filter(|(_, idxs)| idxs.len() >= 2)
        .take(500)
        .collect();

    let groups: Vec<Vec<DuplicateGroup>> = candidates
        .par_iter()
        .map(|(size, idxs)| {
            if cancel.load(Ordering::Relaxed) {
                return Vec::new();
            }
            // Step 1: Quick 4KB partial hash
            let mut partial_map: HashMap<[u8; 32], Vec<usize>> = HashMap::new();
            for &i in idxs {
                if let Ok(h) = hash_file_prefix(&files[i].path, 4096) {
                    partial_map.entry(h).or_default().push(i);
                }
            }
            // Step 2: Full SHA-256 only for partial collisions
            let mut full_map: HashMap<String, Vec<String>> = HashMap::new();
            for (_, p_idxs) in partial_map.into_iter().filter(|(_, v)| v.len() >= 2) {
                for i in p_idxs {
                    if cancel.load(Ordering::Relaxed) {
                        break;
                    }
                    if let Ok(full_h) = hash_file_full(&files[i].path) {
                        full_map.entry(full_h).or_default().push(files[i].path.clone());
                    }
                }
            }
            full_map
                .into_iter()
                .filter(|(_, paths)| paths.len() >= 2)
                .map(|(sha256, paths)| DuplicateGroup {
                    sha256,
                    size_bytes: *size,
                    wasted_bytes: (*size).saturating_mul((paths.len() - 1) as u64),
                    paths,
                })
                .collect()
        })
        .collect();

    let mut out: Vec<DuplicateGroup> = groups.into_iter().flatten().collect();
    out.sort_by(|a, b| b.wasted_bytes.cmp(&a.wasted_bytes));
    out.truncate(100);
    out
}

fn hash_file_prefix(path: &str, max_bytes: usize) -> std::io::Result<[u8; 32]> {
    let mut f = File::open(path)?;
    let mut buf = vec![0u8; max_bytes];
    let n = f.read(&mut buf)?;
    let mut hasher = Sha256::new();
    hasher.update(&buf[..n]);
    Ok(hasher.finalize().into())
}

pub fn hash_file_full(path: &str) -> std::io::Result<String> {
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
