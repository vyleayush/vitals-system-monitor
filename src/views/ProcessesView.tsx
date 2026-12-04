import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowUp, ChevronRight, FolderOpen, ShieldAlert, Skull, X } from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import { formatBytes, formatUptime } from "@/lib/format";
import { SPRING_LAYOUT } from "@/lib/motion";
import type { ProcessDetail, ProcessRow } from "@/lib/types";
import { useMonitorStore } from "@/store/useMonitorStore";
import { Button, Dialog, LiquidSurface, SegmentedControl, Select } from "@/components/LiquidGlass";

type SortKey = "cpu_pct" | "memory_bytes" | "name" | "pid" | "disk_read_bps" | "threads";

export function ProcessesView() {
  const settings = useMonitorStore((s) => s.settings);
  const [rows, setRows] = useState<ProcessRow[]>([]);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("cpu_pct");
  const [sortAsc, setSortAsc] = useState(false);
  const [viewMode, setViewMode] = useState("flat");
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [detail, setDetail] = useState<ProcessDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [confirmKill, setConfirmKill] = useState<{ row: ProcessRow; tree: boolean } | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [expandedPids, setExpandedPids] = useState<Record<number, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  const fetchProcesses = async () => {
    if (!isTauriRuntime()) return;
    try {
      const list = await backend.getProcesses();
      setRows(list);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    fetchProcesses();
    const id = window.setInterval(fetchProcesses, 1500);
    return () => window.clearInterval(id);
  }, []);

  const openInspector = async (pid: number, computeHash = false) => {
    setSelectedPid(pid);
    if (!isTauriRuntime()) return;
    setDetailLoading(true);
    try {
      const d = await backend.inspectProcess(pid, computeHash);
      setDetail(d);
    } catch (e) {
      setActionMsg(String(e));
    } finally {
      setDetailLoading(false);
    }
  };

  const displayList = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? rows.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            String(r.pid).includes(q) ||
            r.exe_path.toLowerCase().includes(q),
        )
      : rows;

    if (viewMode === "tree" && !q) {
      const byPpid = new Map<number, ProcessRow[]>();
      const pidSet = new Set(filtered.map((r) => r.pid));
      for (const r of filtered) {
        const key = pidSet.has(r.ppid) && r.ppid !== r.pid ? r.ppid : 0;
        const arr = byPpid.get(key) ?? [];
        arr.push(r);
        byPpid.set(key, arr);
      }
      const out: { row: ProcessRow; depth: number; hasChildren: boolean }[] = [];
      const walk = (parent: number, depth: number) => {
        const children = (byPpid.get(parent) ?? []).slice().sort((a, b) => b.cpu_pct - a.cpu_pct);
        for (const c of children) {
          const kids = byPpid.get(c.pid) ?? [];
          out.push({ row: c, depth, hasChildren: kids.length > 0 });
          if (expandedPids[c.pid]) {
            walk(c.pid, depth + 1);
          }
        }
      };
      walk(0, 0);
      return out;
    }

    const sorted = filtered.slice().sort((a, b) => {
      const mul = sortAsc ? 1 : -1;
      if (sortKey === "name") return a.name.localeCompare(b.name) * mul;
      return ((a[sortKey] as number) - (b[sortKey] as number)) * mul;
    });
    return sorted.map((row) => ({ row, depth: 0, hasChildren: false }));
  }, [rows, search, sortKey, sortAsc, viewMode, expandedPids]);

  const rowVirtualizer = useVirtualizer({
    count: displayList.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 36,
    overscan: 12,
  });

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const handleTerminate = async () => {
    if (!confirmKill) return;
    try {
      const count = await backend.terminateProcess(confirmKill.row.pid, confirmKill.tree);
      setActionMsg(`Terminated ${count} process(es)`);
      setConfirmKill(null);
      fetchProcesses();
    } catch (e) {
      setActionMsg(String(e));
      setConfirmKill(null);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            Processes
          </h1>
          <p className="tabular-nums text-[12px] text-[var(--text-secondary)]">
            {rows.length} active processes · Click any row to inspect modules, threads, handles, and signatures
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, PID, or path..."
            className="h-8 w-56 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 text-[12px] focus:border-[var(--accent)] focus:outline-none"
          />
          <SegmentedControl
            size="sm"
            value={viewMode}
            onValueChange={setViewMode}
            items={[
              { value: "flat", label: "List" },
              { value: "tree", label: "Process Tree" },
            ]}
          />
        </div>
      </div>

      {actionMsg && (
        <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--elevated)] px-3 py-1.5 text-[12px]">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg(null)} className="text-[var(--text-secondary)]">
            Dismiss
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-3">
        <LiquidSurface className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="grid grid-cols-[1.6fr_72px_74px_92px_96px_68px_82px] items-center border-b border-[var(--border-subtle)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
            {(
              [
                ["name", "Name", "left"],
                ["pid", "PID", "right"],
                ["cpu_pct", "CPU %", "right"],
                ["memory_bytes", "Memory", "right"],
                ["disk_read_bps", "Disk I/O", "right"],
                ["threads", "Threads", "right"],
              ] as [SortKey, string, string][]
            ).map(([k, label, align]) => (
              <button
                key={k}
                type="button"
                onClick={() => handleSort(k)}
                className={`flex items-center gap-1 hover:text-[var(--text-primary)] ${
                  align === "right" ? "justify-end" : "justify-start"
                }`}
              >
                <span>{label}</span>
                {sortKey === k &&
                  (sortAsc ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
              </button>
            ))}
            <span className="text-right">Priority</span>
          </div>

          <div ref={scrollRef} className="flex-1 overflow-y-auto">
            {displayList.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-[var(--text-secondary)]">
                {isTauriRuntime()
                  ? "No matching processes."
                  : "Windows Process Manager & Inspector requires the native Tauri desktop app."}
              </div>
            ) : (
              <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: "relative" }}>
                {rowVirtualizer.getVirtualItems().map((vItem) => {
                  const item = displayList[vItem.index]!;
                  const r = item.row;
                  const isSel = selectedPid === r.pid;
                  return (
                    <div
                      key={r.pid}
                      onClick={() => openInspector(r.pid)}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        height: `${vItem.size}px`,
                        transform: `translateY(${vItem.start}px)`,
                      }}
                      className={`grid cursor-pointer grid-cols-[1.6fr_72px_74px_92px_96px_68px_82px] items-center border-b border-[var(--border-subtle)]/50 px-3 text-[12px] transition-colors ${
                        isSel ? "bg-[var(--accent)]/15" : "hover:bg-white/[0.04]"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: item.depth * 14 }}>
                        {item.hasChildren && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedPids((prev) => ({ ...prev, [r.pid]: !prev[r.pid] }));
                            }}
                            className="p-0.5 text-[var(--text-secondary)]"
                          >
                            <ChevronRight
                              className={`h-3 w-3 transition-transform ${
                                expandedPids[r.pid] ? "rotate-90" : ""
                              }`}
                            />
                          </button>
                        )}
                        <span className="truncate font-medium text-[var(--text-primary)]">{r.name}</span>
                        {r.is_protected && (
                          <span title="Protected OS Process" className="text-[10px] text-[#FF9F0A]">
                            OS
                          </span>
                        )}
                      </div>
                      <span className="tabular-nums text-right text-[var(--text-secondary)]">{r.pid}</span>
                      <span className="tabular-nums text-right font-medium text-[#0A84FF]">
                        {r.cpu_pct.toFixed(1)}%
                      </span>
                      <span className="tabular-nums text-right text-[var(--text-primary)]">
                        {formatBytes(r.memory_bytes, settings.storage_unit)}
                      </span>
                      <span className="tabular-nums text-right text-[11px] text-[var(--text-secondary)]">
                        {formatBytes(r.disk_read_bps + r.disk_write_bps, settings.storage_unit)}
                      </span>
                      <span className="tabular-nums text-right text-[var(--text-secondary)]">{r.threads}</span>
                      <span className="truncate text-right text-[11px] text-[var(--text-secondary)]">
                        {r.priority}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </LiquidSurface>

        <AnimatePresence>
          {selectedPid !== null && (
            <motion.div
              initial={{ opacity: 0, transform: "translateX(16px)" }}
              animate={{ opacity: 1, transform: "translateX(0px)" }}
              exit={{ opacity: 0, transform: "translateX(16px)" }}
              transition={SPRING_LAYOUT}
              className="w-80 shrink-0 xl:w-96"
            >
              <LiquidSurface refract elevated className="flex h-full flex-col overflow-hidden p-4 text-[12px]">
                <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                  <div className="min-w-0">
                    <h2 className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                      {detail?.row.name ?? `PID ${selectedPid}`}
                    </h2>
                    <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                      PID {selectedPid} · PPID {detail?.row.ppid ?? "—"} · {detail?.row.arch ?? "x64"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPid(null);
                      setDetail(null);
                    }}
                    className="rounded p-1 text-[var(--text-secondary)] hover:bg-white/10"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {detailLoading && !detail ? (
                  <div className="py-8 text-center text-[var(--text-secondary)]">Inspecting process...</div>
                ) : detail ? (
                  <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1">
                    {detail.restriction_note && (
                      <div className="flex items-start gap-2 rounded-lg border border-[#FF9F0A]/30 bg-[#FF9F0A]/10 p-2 text-[11px] text-[#FF9F0A]">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>{detail.restriction_note}</span>
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="text-[11px] text-[var(--text-secondary)]">Executable Path</div>
                      <div className="break-all rounded bg-[var(--surface)] p-2 font-mono text-[11px]">
                        {detail.row.exe_path || "Protected / Unavailable"}
                      </div>
                    </div>

                    {detail.command_line && (
                      <div className="space-y-1">
                        <div className="text-[11px] text-[var(--text-secondary)]">Command Line</div>
                        <div className="break-all rounded bg-[var(--surface)] p-2 font-mono text-[11px]">
                          {detail.command_line}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-2.5 text-[11px]">
                      <div>Signature: <strong>{detail.signature_status}</strong></div>
                      <div>Uptime: <strong className="tabular-nums">{formatUptime(detail.row.running_secs)}</strong></div>
                      <div>Handles: <strong className="tabular-nums">{detail.row.handles ?? "Restricted"}</strong></div>
                      <div>Children: <strong className="tabular-nums">{detail.children.length}</strong></div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-[var(--text-secondary)]">Priority Class</span>
                        <Select
                          size="sm"
                          value={detail.row.priority}
                          disabled={detail.row.is_protected}
                          onValueChange={async (p) => {
                            try {
                              await backend.setProcessPriority(detail.row.pid, p);
                              openInspector(detail.row.pid);
                            } catch (e) {
                              setActionMsg(String(e));
                            }
                          }}
                          items={[
                            { value: "Idle", label: "Idle" },
                            { value: "Below Normal", label: "Below Normal" },
                            { value: "Normal", label: "Normal" },
                            { value: "Above Normal", label: "Above Normal" },
                            { value: "High", label: "High" },
                          ]}
                        />
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {detail.row.exe_path && (
                          <Button
                            size="sm"
                            icon={<FolderOpen className="h-3.5 w-3.5" />}
                            onClick={() => backend.openInExplorer(detail.row.exe_path)}
                          >
                            Open Location
                          </Button>
                        )}
                        <Button size="sm" onClick={() => openInspector(detail.row.pid, true)}>
                          Compute SHA-256
                        </Button>
                        {!detail.row.is_protected && (
                          <>
                            <Button
                              size="sm"
                              destructive
                              icon={<Skull className="h-3.5 w-3.5" />}
                              onClick={() => setConfirmKill({ row: detail.row, tree: false })}
                            >
                              End Task
                            </Button>
                            <Button
                              size="sm"
                              destructive
                              onClick={() => setConfirmKill({ row: detail.row, tree: true })}
                            >
                              End Tree
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    {detail.sha256 && (
                      <div className="break-all rounded bg-[var(--surface)] p-2 font-mono text-[10px]">
                        SHA-256: {detail.sha256}
                      </div>
                    )}

                    <div>
                      <div className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">
                        Loaded Modules ({detail.modules.length})
                      </div>
                      <div className="max-h-36 overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--surface)] p-2 font-mono text-[10px]">
                        {detail.modules.length > 0
                          ? detail.modules.slice(0, 60).map((m, i) => (
                              <div key={i} className="flex justify-between gap-2 py-0.5">
                                <span className="truncate">{m.name}</span>
                                <span className="shrink-0 text-[var(--text-secondary)]">
                                  {(m.size_bytes / 1024).toFixed(0)} KB
                                </span>
                              </div>
                            ))
                          : "Module list unavailable"}
                      </div>
                    </div>

                    {detail.connections.length > 0 && (
                      <div>
                        <div className="mb-1 text-[11px] font-medium text-[var(--text-secondary)]">
                          Active Sockets ({detail.connections.length})
                        </div>
                        <div className="max-h-28 overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--surface)] p-2 font-mono text-[10px]">
                          {detail.connections.map((c, i) => (
                            <div key={i}>
                              {c.local_addr}:{c.local_port} → {c.remote_addr}:{c.remote_port} ({c.state})
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </LiquidSurface>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <Dialog
        open={confirmKill !== null}
        onOpenChange={(o) => {
          if (!o) setConfirmKill(null);
        }}
        title={confirmKill?.tree ? "Terminate Process Tree?" : "Terminate Process?"}
        description={
          confirmKill
            ? `${confirmKill.row.name} (PID ${confirmKill.row.pid}) will be closed immediately.`
            : ""
        }
        actions={
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setConfirmKill(null)}>
              Cancel
            </Button>
            <Button size="sm" destructive onClick={handleTerminate}>
              Terminate
            </Button>
          </div>
        }
      />
    </div>
  );
}
