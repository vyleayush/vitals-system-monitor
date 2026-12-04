import { useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { motion } from "motion/react";
import { ArrowLeft, Download, FolderSearch, HardDrive, Trash2, XCircle } from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import { formatBytes, formatRate, formatTemp } from "@/lib/format";
import { SPRING_PANEL } from "@/lib/motion";
import type { StorageNode, StorageScanResult } from "@/lib/types";
import { useMonitorStore } from "@/store/useMonitorStore";
import { Button, Dialog, LiquidSurface, SegmentedControl } from "@/components/LiquidGlass";
import { LiveChart } from "@/components/LiveChart";

interface TreemapRect {
  node: StorageNode;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

const TREEMAP_COLORS = ["#FF9F0A", "#0A84FF", "#30D158", "#AF52DE", "#64D2FF", "#FF453A", "#FFD60A"];

function computeTreemap(nodes: StorageNode[], width: number, height: number): TreemapRect[] {
  const valid = nodes.filter((n) => n.size_bytes > 0).slice(0, 28);
  const total = valid.reduce((a, b) => a + b.size_bytes, 0);
  if (total <= 0 || valid.length === 0) return [];

  const rects: TreemapRect[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let remaining = total;

  valid.forEach((node, idx) => {
    const ratio = node.size_bytes / remaining;
    const horizontal = w >= h;
    if (horizontal) {
      const rw = Math.max(2, w * ratio);
      rects.push({ node, x, y, w: rw, h, color: TREEMAP_COLORS[idx % TREEMAP_COLORS.length]! });
      x += rw;
      w -= rw;
    } else {
      const rh = Math.max(2, h * ratio);
      rects.push({ node, x, y, w, h: rh, color: TREEMAP_COLORS[idx % TREEMAP_COLORS.length]! });
      y += rh;
      h -= rh;
    }
    remaining -= node.size_bytes;
  });

  return rects;
}

export function StorageView() {
  const tick = useMonitorStore((s) => s.latestTick);
  const inv = useMonitorStore((s) => s.inventory);
  const series = useMonitorStore((s) => s.series);
  const settings = useMonitorStore((s) => s.settings);
  const setRoute = useMonitorStore((s) => s.setRoute);
  const upsertActivity = useMonitorStore((s) => s.upsertActivity);
  const removeActivity = useMonitorStore((s) => s.removeActivity);

  const [scanPath, setScanPath] = useState("C:\\Users");
  const [includeDupes, setIncludeDupes] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<StorageScanResult | null>(null);
  const [analyzerTab, setAnalyzerTab] = useState<string>("treemap");
  const [zoomStack, setZoomStack] = useState<StorageNode[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [minAgeDays, setMinAgeDays] = useState(0);
  const [pendingDeletePath, setPendingDeletePath] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    listen<{ files_scanned: number; bytes_scanned: number; current_path: string; stage: string }>(
      "storage-scan-progress",
      (ev) => {
        upsertActivity({
          id: "storage-scan",
          kind: "scan",
          title: ev.payload.stage === "duplicates" ? "Hashing Duplicates" : "Scanning Storage",
          detail: `${ev.payload.files_scanned.toLocaleString()} files (${formatBytes(ev.payload.bytes_scanned, settings.storage_unit)})`,
          status: "processing",
          progress: null,
          cancellable: true,
          onCancel: () => {
            backend.cancelStorageScan();
          },
        });
      },
    )
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => unlisten?.();
  }, [upsertActivity, settings.storage_unit]);

  const handleStartScan = async () => {
    if (!isTauriRuntime()) return;
    setScanning(true);
    setScanError(null);
    upsertActivity({
      id: "storage-scan",
      kind: "scan",
      title: "Scanning Storage",
      detail: `Traversing ${scanPath}`,
      status: "processing",
      progress: null,
      cancellable: true,
      onCancel: () => backend.cancelStorageScan(),
    });
    try {
      const res = await backend.scanStoragePath(scanPath, includeDupes);
      setScanResult(res);
      setZoomStack([res.tree]);
      upsertActivity({
        id: "storage-scan",
        kind: "scan",
        title: res.cancelled ? "Scan Cancelled" : "Scan Complete",
        detail: `${res.total_files.toLocaleString()} files · ${formatBytes(res.total_bytes, settings.storage_unit)}`,
        status: "success",
        progress: 100,
      });
      window.setTimeout(() => removeActivity("storage-scan"), 2600);
    } catch (e) {
      setScanError(String(e));
      removeActivity("storage-scan");
    } finally {
      setScanning(false);
    }
  };

  const activeTreeNode = zoomStack[zoomStack.length - 1] ?? scanResult?.tree ?? null;
  const treemapRects = useMemo(
    () => (activeTreeNode ? computeTreemap(activeTreeNode.children, 900, 260) : []),
    [activeTreeNode],
  );

  const filterList = <T extends { name: string; path: string; modified_unix: number }>(list: T[]) => {
    const q = searchQuery.trim().toLowerCase();
    const nowSec = Date.now() / 1000;
    return list.filter((item) => {
      if (q && !item.name.toLowerCase().includes(q) && !item.path.toLowerCase().includes(q)) return false;
      if (minAgeDays > 0 && item.modified_unix > 0) {
        const ageDays = (nowSec - item.modified_unix) / 86400;
        if (ageDays < minAgeDays) return false;
      }
      return true;
    });
  };

  const handleExportReport = () => {
    if (!scanResult) return;
    const blob = new Blob([JSON.stringify(scanResult, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `storage-report-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const confirmDelete = async () => {
    if (!pendingDeletePath) return;
    try {
      await backend.moveToRecycleBin(pendingDeletePath);
      setPendingDeletePath(null);
      if (scanResult) {
        setScanResult({
          ...scanResult,
          largest_files: scanResult.largest_files.filter((f) => f.path !== pendingDeletePath),
          temp_files: scanResult.temp_files.filter((f) => f.path !== pendingDeletePath),
          hidden_files: scanResult.hidden_files.filter((f) => f.path !== pendingDeletePath),
        });
      }
    } catch (e) {
      setScanError(String(e));
      setPendingDeletePath(null);
    }
  };

  return (
    <div className="space-y-4">
      <motion.div layoutId="panel-storage" transition={SPRING_PANEL}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setRoute("overview")}
              className="vitals-press flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
                Storage & Disk Analyser
              </h1>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Physical SMART health, live IOPS/throughput, and concurrent Rayon treemap scanner
              </p>
            </div>
          </div>
        </div>
      </motion.div>

      <LiquidSurface refract className="p-4">
        <LiveChart
          chartKey="storage-io"
          title="Aggregate Disk Throughput"
          unit="MB/s"
          timestamps={series.timestamps}
          series={[
            { label: "Read", color: "#FF9F0A", data: series.diskRead, fillAlpha: 0.14 },
            { label: "Write", color: "#64D2FF", data: series.diskWrite, fillAlpha: 0.1 },
          ]}
          height={175}
        />
      </LiquidSurface>

      {/* Physical drives & volumes */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <LiquidSurface tint="storage" className="p-4">
          <h2 className="mb-2.5 text-[13px] font-semibold text-[var(--text-primary)]">
            Physical Drives & SMART Status
          </h2>
          {inv?.storage.length ? (
            <div className="space-y-2.5">
              {inv.storage.map((d) => {
                const live = tick?.disks_io.find((x) => x.physical_index === d.device_index);
                return (
                  <div key={d.id} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-3 text-[12px]">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                        <HardDrive className="h-4 w-4 text-[#FF9F0A]" />
                        {d.model}
                      </span>
                      <span className={d.smart_health_status === "Healthy" ? "text-[#30D158]" : "text-[#FF9F0A]"}>
                        {d.smart_health_status}
                      </span>
                    </div>
                    <div className="tabular-nums mt-1.5 grid grid-cols-2 gap-1 text-[11px] text-[var(--text-secondary)] sm:grid-cols-4">
                      <span>{d.drive_type} · {d.interface_type}</span>
                      <span>Cap: {formatBytes(d.total_bytes, settings.storage_unit)}</span>
                      <span>Temp: {formatTemp(live?.temp_c ?? d.temp_c, settings.temp_unit)}</span>
                      <span>FW: {d.firmware}</span>
                    </div>
                    {live && (
                      <div className="tabular-nums mt-1.5 flex flex-wrap gap-3 border-t border-[var(--border-subtle)] pt-1.5 text-[11px] text-[var(--text-secondary)]">
                        <span>Read: {formatRate(live.read_bps, settings.storage_unit)}</span>
                        <span>Write: {formatRate(live.write_bps, settings.storage_unit)}</span>
                        <span>Active: {live.active_pct?.toFixed(0) ?? "—"}%</span>
                        <span>Latency: {live.response_ms?.toFixed(2) ?? "—"} ms</span>
                        <span>
                          IOPS: {live.read_iops ? Math.round(live.read_iops) : 0}R /{" "}
                          {live.write_iops ? Math.round(live.write_iops) : 0}W
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[12px] text-[var(--text-secondary)]">
              Physical drive SMART & IOCTL counters are available in the native Windows app.
            </p>
          )}
        </LiquidSurface>

        <LiquidSurface className="p-4">
          <h2 className="mb-2.5 text-[13px] font-semibold text-[var(--text-primary)]">
            Logical Volumes
          </h2>
          {inv?.storage.flatMap((d) => d.volumes).length ? (
            <div className="space-y-2.5">
              {inv.storage
                .flatMap((d) => d.volumes)
                .map((v) => {
                  const pct = v.total_bytes > 0 ? (v.used_bytes / v.total_bytes) * 100 : 0;
                  return (
                    <div key={v.mount_point} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-3 text-[12px]">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {v.mount_point} {v.label ? `(${v.label})` : ""} · {v.file_system}
                        </span>
                        <span className="tabular-nums text-[var(--text-secondary)]">
                          {formatBytes(v.available_bytes, settings.storage_unit)} free of{" "}
                          {formatBytes(v.total_bytes, settings.storage_unit)}
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full transition-[width] duration-200"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: pct > 90 ? "#FF453A" : "#FF9F0A",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>
          ) : (
            <p className="text-[12px] text-[var(--text-secondary)]">No logical volumes exposed in browser.</p>
          )}
        </LiquidSurface>
      </div>

      {/* WizTree-style Storage Analyser */}
      <LiquidSurface refract className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FolderSearch className="h-4 w-4 text-[#FF9F0A]" />
            <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">Storage Analyser</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={scanPath}
              onChange={(e) => setScanPath(e.target.value)}
              placeholder="C:\Users"
              className="h-8 w-56 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
            <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={includeDupes}
                onChange={(e) => setIncludeDupes(e.target.checked)}
              />
              Hash duplicates
            </label>
            {!scanning ? (
              <Button size="sm" variant="filled" onClick={handleStartScan} disabled={!isTauriRuntime()}>
                Scan Directory
              </Button>
            ) : (
              <Button size="sm" destructive icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => backend.cancelStorageScan()}>
                Cancel
              </Button>
            )}
            {scanResult && (
              <Button size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={handleExportReport}>
                Export JSON
              </Button>
            )}
          </div>
        </div>

        {scanError && (
          <div className="mt-2 rounded-lg border border-[#FF453A]/30 bg-[#FF453A]/10 px-3 py-1.5 text-[12px] text-[#FF453A]">
            {scanError}
          </div>
        )}

        {scanResult && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--border-subtle)] py-2 text-[12px]">
              <div className="tabular-nums flex flex-wrap gap-4 text-[var(--text-secondary)]">
                <span>Total: <strong className="text-[var(--text-primary)]">{formatBytes(scanResult.total_bytes, settings.storage_unit)}</strong></span>
                <span>Files: {scanResult.total_files.toLocaleString()}</span>
                <span>Folders: {scanResult.total_folders.toLocaleString()}</span>
                <span>Time: {(scanResult.duration_ms / 1000).toFixed(2)}s</span>
                <span>Symlinks skipped: {scanResult.skipped_symlinks}</span>
              </div>

              <SegmentedControl
                size="sm"
                value={analyzerTab}
                onValueChange={setAnalyzerTab}
                items={[
                  { value: "treemap", label: "Treemap" },
                  { value: "files", label: "Largest Files" },
                  { value: "folders", label: "Folders" },
                  { value: "types", label: "Types" },
                  { value: "temp", label: "Temp/Hidden" },
                  { value: "dupes", label: `Duplicates (${scanResult.duplicates.length})` },
                ]}
              />
            </div>

            {analyzerTab === "treemap" && activeTreeNode && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {zoomStack.map((n, idx) => (
                    <button
                      key={n.path}
                      type="button"
                      onClick={() => setZoomStack((s) => s.slice(0, idx + 1))}
                      className="rounded bg-[var(--surface)] px-2 py-0.5 text-[var(--text-primary)] hover:bg-white/10"
                    >
                      {n.name || n.path}
                    </button>
                  ))}
                </div>
                <div className="relative h-[260px] w-full overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)]">
                  <svg viewBox="0 0 900 260" preserveAspectRatio="none" className="h-full w-full">
                    {treemapRects.map((r) => (
                      <g
                        key={r.node.path}
                        className={r.node.is_dir ? "cursor-pointer" : "cursor-default"}
                        onClick={() => {
                          if (r.node.is_dir && r.node.children.length > 0) {
                            setZoomStack((s) => [...s, r.node]);
                          }
                        }}
                      >
                        <rect
                          x={r.x + 1}
                          y={r.y + 1}
                          width={Math.max(0, r.w - 2)}
                          height={Math.max(0, r.h - 2)}
                          rx={4}
                          fill={r.color}
                          fillOpacity={0.28}
                          stroke={r.color}
                          strokeOpacity={0.55}
                          strokeWidth={1}
                        />
                        {r.w > 70 && r.h > 28 && (
                          <text
                            x={r.x + 8}
                            y={r.y + 18}
                            fill="var(--text-primary)"
                            fontSize="11"
                            fontWeight="600"
                          >
                            {r.node.name.slice(0, 22)}
                          </text>
                        )}
                        {r.w > 70 && r.h > 44 && (
                          <text x={r.x + 8} y={r.y + 33} fill="var(--text-secondary)" fontSize="10">
                            {formatBytes(r.node.size_bytes, settings.storage_unit)}
                          </text>
                        )}
                      </g>
                    ))}
                  </svg>
                </div>
              </div>
            )}

            {(analyzerTab === "files" || analyzerTab === "temp") && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter path or file name..."
                    className="h-7 w-60 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 text-[12px]"
                  />
                  <select
                    value={minAgeDays}
                    onChange={(e) => setMinAgeDays(Number(e.target.value))}
                    className="h-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2 text-[12px]"
                  >
                    <option value={0}>Any age</option>
                    <option value={30}>Older than 30 days</option>
                    <option value={90}>Older than 90 days</option>
                    <option value={365}>Older than 1 year</option>
                  </select>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)] text-[12px]">
                  {filterList(
                    analyzerTab === "files"
                      ? scanResult.largest_files
                      : [...scanResult.temp_files, ...scanResult.hidden_files],
                  )
                    .slice(0, 80)
                    .map((f) => (
                      <div key={f.path} className="flex items-center justify-between gap-3 py-1.5">
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--text-primary)]">{f.name}</div>
                          <div className="truncate text-[11px] text-[var(--text-secondary)]">{f.path}</div>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <span className="tabular-nums font-medium text-[#FF9F0A]">
                            {formatBytes(f.size_bytes, settings.storage_unit)}
                          </span>
                          <button
                            type="button"
                            title="Move to Recycle Bin"
                            onClick={() => setPendingDeletePath(f.path)}
                            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[#FF453A]/15 hover:text-[#FF453A]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {analyzerTab === "folders" && (
              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)] text-[12px]">
                {scanResult.largest_folders.map((f) => (
                  <div key={f.path} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="truncate text-[var(--text-primary)]">{f.path}</span>
                    <span className="tabular-nums shrink-0 font-medium text-[#FF9F0A]">
                      {formatBytes(f.size_bytes, settings.storage_unit)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {analyzerTab === "types" && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {scanResult.file_types.map((ft) => (
                  <div key={ft.extension} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-2.5 text-[12px]">
                    <div className="font-semibold text-[var(--text-primary)]">{ft.extension}</div>
                    <div className="tabular-nums mt-0.5 text-[#FF9F0A]">{formatBytes(ft.total_bytes, settings.storage_unit)}</div>
                    <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                      {ft.file_count.toLocaleString()} files
                    </div>
                  </div>
                ))}
              </div>
            )}

            {analyzerTab === "dupes" && (
              <div className="max-h-72 overflow-y-auto space-y-2 text-[12px]">
                {scanResult.duplicates.length === 0 ? (
                  <p className="text-[var(--text-secondary)]">No duplicate files over 1 MiB found.</p>
                ) : (
                  scanResult.duplicates.map((g) => (
                    <div key={g.sha256} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          SHA-256: {g.sha256.slice(0, 16)}...
                        </span>
                        <span className="tabular-nums text-[11px] font-medium text-[#FF9F0A]">
                          Wasted: {formatBytes(g.wasted_bytes, settings.storage_unit)} ({g.paths.length} copies)
                        </span>
                      </div>
                      <div className="mt-1.5 space-y-1">
                        {g.paths.map((p) => (
                          <div key={p} className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="truncate text-[var(--text-primary)]">{p}</span>
                            <button
                              type="button"
                              onClick={() => setPendingDeletePath(p)}
                              className="text-[#FF453A] hover:underline"
                            >
                              Recycle
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </LiquidSurface>

      <Dialog
        open={pendingDeletePath !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDeletePath(null);
        }}
        title="Move File to Recycle Bin?"
        description={pendingDeletePath ?? ""}
        actions={
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setPendingDeletePath(null)}>
              Cancel
            </Button>
            <Button size="sm" destructive onClick={confirmDelete}>
              Move to Recycle Bin
            </Button>
          </div>
        }
      />
    </div>
  );
}
