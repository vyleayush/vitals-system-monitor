import { useState } from "react";
import { Download } from "lucide-react";
import { backend } from "@/lib/backend";
import { formatBytes, formatFreqMhz, formatUptime } from "@/lib/format";
import { useMonitorStore } from "@/store/useMonitorStore";
import { Button, LiquidSurface } from "@/components/LiquidGlass";

export function HardwareInfoView() {
  const inv = useMonitorStore((s) => s.inventory);
  const settings = useMonitorStore((s) => s.settings);
  const [redact, setRedact] = useState(true);

  const handleExport = async () => {
    const json = await backend.exportHardwareReport(redact);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vitals-hardware-spec-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!inv) {
    return (
      <LiquidSurface className="p-6 text-[12px] text-[var(--text-secondary)]">
        Querying SMBIOS, DXGI, and Windows hardware inventory...
      </LiquidSurface>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            Hardware Information
          </h1>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Complete SMBIOS, processor, motherboard, graphics, storage, displays, and OS security inventory
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
            <input type="checkbox" checked={redact} onChange={(e) => setRedact(e.target.checked)} />
            Redact serials & hostname
          </label>
          <Button size="sm" variant="filled" icon={<Download className="h-3.5 w-3.5" />} onClick={handleExport}>
            Export Spec Report
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <LiquidSurface className="p-4 text-[12px]">
          <h2 className="mb-2 text-[13px] font-semibold text-[#0A84FF]">Processor</h2>
          <dl className="grid grid-cols-[140px_1fr] gap-y-1.5">
            <dt className="text-[var(--text-secondary)]">Model</dt>
            <dd className="font-medium">{inv.cpu.name}</dd>
            <dt className="text-[var(--text-secondary)]">Architecture</dt>
            <dd>{inv.cpu.architecture} · Socket {inv.cpu.socket}</dd>
            <dt className="text-[var(--text-secondary)]">Topology</dt>
            <dd className="tabular-nums">
              {inv.cpu.physical_cores} Physical / {inv.cpu.logical_processors} Logical
              {inv.cpu.e_core_count > 0 ? ` (${inv.cpu.p_core_count} P-Cores + ${inv.cpu.e_core_count} E-Cores)` : ""}
            </dd>
            <dt className="text-[var(--text-secondary)]">Base / Max Clock</dt>
            <dd className="tabular-nums">
              {formatFreqMhz(inv.cpu.base_clock_mhz)} / {formatFreqMhz(inv.cpu.max_clock_mhz)}
            </dd>
            <dt className="text-[var(--text-secondary)]">Instruction Sets</dt>
            <dd>{inv.cpu.instruction_sets.join(", ") || "—"}</dd>
          </dl>
        </LiquidSurface>

        <LiquidSurface className="p-4 text-[12px]">
          <h2 className="mb-2 text-[13px] font-semibold text-[var(--text-primary)]">Motherboard & Firmware</h2>
          <dl className="grid grid-cols-[140px_1fr] gap-y-1.5">
            <dt className="text-[var(--text-secondary)]">Manufacturer</dt>
            <dd className="font-medium">{inv.motherboard.manufacturer}</dd>
            <dt className="text-[var(--text-secondary)]">Product</dt>
            <dd>{inv.motherboard.model}</dd>
            <dt className="text-[var(--text-secondary)]">BIOS Vendor</dt>
            <dd>{inv.motherboard.bios_vendor}</dd>
            <dt className="text-[var(--text-secondary)]">BIOS Version</dt>
            <dd>{inv.motherboard.bios_version}</dd>
            <dt className="text-[var(--text-secondary)]">BIOS Date</dt>
            <dd className="tabular-nums">{inv.motherboard.bios_release_date}</dd>
          </dl>
        </LiquidSurface>

        <LiquidSurface className="p-4 text-[12px]">
          <h2 className="mb-2 text-[13px] font-semibold text-[#30D158]">Graphics Devices</h2>
          <div className="space-y-2.5">
            {inv.gpus.map((g) => (
              <div key={g.id} className="border-b border-[var(--border-subtle)] pb-2 last:border-b-0 last:pb-0">
                <div className="font-medium text-[var(--text-primary)]">{g.name}</div>
                <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                  {g.vendor} · VRAM {formatBytes(g.vram_total_bytes, settings.storage_unit)} · Driver {g.driver_version}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  APIs: {g.supported_apis.join(", ")}
                </div>
              </div>
            ))}
          </div>
        </LiquidSurface>

        <LiquidSurface className="p-4 text-[12px]">
          <h2 className="mb-2 text-[13px] font-semibold text-[#64D2FF]">Displays (DXGI)</h2>
          <div className="space-y-2">
            {inv.displays.map((d) => (
              <div key={d.id} className="border-b border-[var(--border-subtle)] pb-2 last:border-b-0 last:pb-0">
                <div className="font-medium text-[var(--text-primary)]">
                  {d.name} {d.is_primary ? "(Primary)" : ""}
                </div>
                <div className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                  {d.width} × {d.height} @ {d.refresh_hz} Hz · {d.bits_per_color ?? "—"} bpc · HDR:{" "}
                  {d.hdr_supported === null ? "Unknown" : d.hdr_supported ? "Supported" : "SDR"}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">Adapter: {d.adapter_name}</div>
              </div>
            ))}
          </div>
        </LiquidSurface>

        <LiquidSurface className="p-4 text-[12px]">
          <h2 className="mb-2 text-[13px] font-semibold text-[#AF52DE]">Memory Modules</h2>
          {inv.memory_modules.length > 0 ? (
            <div className="space-y-1.5">
              {inv.memory_modules.map((m, i) => (
                <div key={i} className="flex justify-between border-b border-[var(--border-subtle)] pb-1 last:border-b-0">
                  <span>{m.slot} · {m.manufacturer} ({m.memory_type})</span>
                  <span className="tabular-nums font-medium">
                    {formatBytes(m.capacity_bytes, settings.storage_unit)} @ {m.speed_mhz ?? "—"} MT/s
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[var(--text-secondary)]">Unavailable in browser environment.</p>
          )}
        </LiquidSurface>

        <LiquidSurface className="p-4 text-[12px]">
          <h2 className="mb-2 text-[13px] font-semibold text-[var(--text-primary)]">Operating System & Security</h2>
          <dl className="grid grid-cols-[140px_1fr] gap-y-1.5">
            <dt className="text-[var(--text-secondary)]">Edition</dt>
            <dd className="font-medium">{inv.os.edition}</dd>
            <dt className="text-[var(--text-secondary)]">Version / Build</dt>
            <dd className="tabular-nums">{inv.os.version} (Build {inv.os.build_number})</dd>
            <dt className="text-[var(--text-secondary)]">Install Date</dt>
            <dd className="tabular-nums">{inv.os.install_date ?? "Unavailable"}</dd>
            <dt className="text-[var(--text-secondary)]">Uptime</dt>
            <dd className="tabular-nums">{formatUptime(inv.os.uptime_secs)}</dd>
            <dt className="text-[var(--text-secondary)]">Secure Boot</dt>
            <dd>{inv.os.secure_boot === null ? "Unavailable" : inv.os.secure_boot ? "Enabled" : "Disabled"}</dd>
            <dt className="text-[var(--text-secondary)]">TPM</dt>
            <dd>
              {inv.os.tpm_present === null
                ? "Unavailable"
                : inv.os.tpm_present
                  ? `Present (${inv.os.tpm_version ?? "2.0"})`
                  : "Not detected"}
            </dd>
          </dl>
        </LiquidSurface>
      </div>
    </div>
  );
}
