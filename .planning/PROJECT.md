# Vitals — Native Windows System Monitor (Rust + Apple Liquid Glass)

## Vision
A native Windows desktop utility combining the depth of HWiNFO, MSI Afterburner, Process Explorer, Task Manager, Resource Monitor, and WizTree with Apple Activity Monitor hierarchy, Apple Liquid Glass optical materials, and physically connected Motion.dev transitions.

## Core Architecture
- **Native Runtime**: Rust + Tauri 2 + Tokio + Windows API (`windows-rs`, PDH Performance Counters, WMI, NVML via `nvml-wrapper`, `sysinfo`, `rayon`, `sqlx` + SQLite).
- **Frontend**: React 19 + TypeScript strict + Vite + Tailwind CSS + Glisse + Motion.dev (`motion/react`) + uPlot + Zustand + `@tanstack/react-virtual` + Lucide React.
- **Data Integrity**: Zero fabricated hardware readings, benchmark scores, or sensor values. Unsupported sensors report explicit unavailability and source metadata.
- **Security**: Least-privilege operation (no default elevation, no unsigned kernel drivers, no arbitrary shell IPC, protected OS process/directory guards, explicit confirmation + Recycle Bin preference for deletions, redacted hardware export by default).
- **Distribution**: Windows NSIS/MSI installer via Tauri bundler, full source on GitHub, and honest browser-mode UI preview + download portal hosted on Vercel.
