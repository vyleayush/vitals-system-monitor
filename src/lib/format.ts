export function formatBytes(bytes: number | null | undefined, unit: "IEC" | "SI" = "IEC"): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const base = unit === "IEC" ? 1024 : 1000;
  const units = unit === "IEC" ? ["B", "KiB", "MiB", "GiB", "TiB"] : ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(Math.abs(bytes)) / Math.log(base)), units.length - 1);
  const val = bytes / Math.pow(base, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatRate(bytesPerSec: number | null | undefined, unit: "IEC" | "SI" = "IEC"): string {
  if (bytesPerSec === null || bytesPerSec === undefined || !Number.isFinite(bytesPerSec)) return "—";
  return `${formatBytes(bytesPerSec, unit)}/s`;
}

export function formatNetRate(bytesPerSec: number | null | undefined): string {
  if (bytesPerSec === null || bytesPerSec === undefined || !Number.isFinite(bytesPerSec)) return "—";
  const bits = bytesPerSec * 8;
  if (bits < 1000) return `${bits.toFixed(0)} bps`;
  if (bits < 1_000_000) return `${(bits / 1000).toFixed(1)} Kbps`;
  if (bits < 1_000_000_000) return `${(bits / 1_000_000).toFixed(2)} Mbps`;
  return `${(bits / 1_000_000_000).toFixed(2)} Gbps`;
}

export function formatTemp(tempC: number | null | undefined, unit: "C" | "F" = "C"): string {
  if (tempC === null || tempC === undefined || !Number.isFinite(tempC)) return "Unavailable";
  if (unit === "F") {
    return `${(tempC * 1.8 + 32).toFixed(1)} °F`;
  }
  return `${tempC.toFixed(1)} °C`;
}

export function formatPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return `${val.toFixed(digits)}%`;
}

export function formatFreqMhz(mhz: number | null | undefined): string {
  if (mhz === null || mhz === undefined || !Number.isFinite(mhz) || mhz <= 0) return "Unavailable";
  if (mhz >= 1000) return `${(mhz / 1000).toFixed(2)} GHz`;
  return `${Math.round(mhz)} MHz`;
}

export function formatUptime(secs: number): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}
