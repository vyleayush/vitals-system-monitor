# Vitals — Native Windows System Monitor

Native Windows hardware monitoring, process inspection, storage space analysis, and performance diagnostics built with **Rust**, **Tauri 2**, **React**, **TypeScript**, **Motion**, **uPlot**, and **Glisse** (Apple Liquid Glass).

## Architecture

- **Rust Native Backend (`src-tauri/`)**
  - **CPU & Topology**: `sysinfo`, Win32 `GetLogicalProcessorInformationEx` (distinguishes hybrid P-cores and E-cores and L1/L2/L3 caches), Win32 PDH per-core frequencies, context switches, and interrupts.
  - **GPU**: NVIDIA Management Library (`nvml-wrapper` via `nvml.dll`) + DXGI adapter enumeration + Windows PDH GPU Engine & Adapter Memory counters (NVIDIA, AMD, Intel, multi-GPU).
  - **Memory**: `GlobalMemoryStatusEx`, `GetPerformanceInfo`, `GetPhysicallyInstalledSystemMemory` (commit, paged/non-paged pools, system cache, hardware-reserved), and SMBIOS `Win32_PhysicalMemory` module inventory.
  - **Storage & Analyser**: WMI `Win32_DiskDrive` / `MSFT_PhysicalDisk` / `MSFT_StorageReliabilityCounter`, `IOCTL_STORAGE_QUERY_PROPERTY` drive temperatures, PDH read/write/IOPS/latency, and a concurrent `rayon` directory space analyser with reparse-point cycle protection, duplicate SHA-256 detection, treemap visualization, and Recycle Bin deletion (`SHFileOperationW`).
  - **Network**: `GetAdaptersAddresses`, `WlanQueryInterface` (Wi-Fi SSID/signal), `GetExtendedTcpTable` / `GetExtendedUdpTable`, and user-initiated ICMP ping, jitter, DNS, and traceroute diagnostics.
  - **Processes, Startup & Services**: Permission-aware process list, tree view, module/thread/socket inspection, `WinVerifyTrust` digital signature checks, on-demand SHA-256, priority & CPU affinity controls, `StartupApproved\Run` toggles, and Win32 Service Control Manager.
  - **Persistence**: Local SQLite (`sqlx`) for performance recording sessions, benchmark history, alert rules/events, and window/app settings.
- **Frontend (`src/`)**
  - React 19 + TypeScript strict + Vite + Tailwind CSS v4
  - Apple Liquid Glass UI (`glisse` + SVG `feDisplacementMap` refraction + `reducedTransparency` / `lowPerformance` fallbacks)
  - `uPlot` 60fps time-series charts with imperative updates and fullscreen expansion
  - `motion/react` spring transitions, `layoutId` shared-element drilldowns, Dynamic Island activity pill, and `Ctrl+K` command palette
  - `@tanstack/react-virtual` virtualized process tables

## Building from Source (Windows)

Prerequisites:
- Rust (stable MSVC toolchain `x86_64-pc-windows-msvc`)
- Node.js 20+
- Microsoft Edge WebView2 Runtime (pre-installed on Windows 11)

```bash
npm install
npm run build
npx tauri build
```

For development:

```bash
npx tauri dev
```

## Web Preview Mode

When the frontend is deployed to the web (e.g., Vercel) outside the Tauri desktop runtime, Vitals automatically enters **Web Preview Mode**: it reports only browser-exposed capabilities (`navigator.hardwareConcurrency`, WebGL2 renderer, `screen`) and marks native Windows hardware sensors as unavailable rather than fabricating readings.
