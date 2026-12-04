# Roadmap — Vitals System Monitor

## Phase 1: Project Initialization & GSD Setup
- Establish `.planning/` and `.memory/` artifacts.
- Scaffold Vite + React 19 + TypeScript strict + Tailwind + Glisse + Motion + uPlot + Zustand + Tauri 2 (`src-tauri/`).

## Phase 2: Native Rust Hardware & OS Backend
- Hardware discovery (CPU hybrid P/E topology, GPU via NVML + DXGI/WMI, SMBIOS RAM modules, Motherboard/BIOS, Displays/HDR, OS/TPM/Secure Boot).
- Real-time sampling pipeline (Tokio tasks, bounded channels, ring buffers, adaptive intervals 250ms–5s, minimized throttling, provider health).
- CPU, Memory (commit, pools, pagefile, compression), Storage (SMART, PDH IOPS/read/write/active/response), Network (adapters, Wi-Fi RSSI, TCP/UDP, diagnostics).
- Process Manager & Inspector (tree, threads, handles, modules, digital signature, on-demand SHA-256, priority/affinity/terminate with OS protection).
- Startup Applications, Windows Services (SCM), Storage Analyzer (Rayon parallel scan, treemap, duplicates, Recycle Bin), Benchmarks, Performance History (SQLite/SQLx), Alerts, Self-Monitoring.

## Phase 3: Native Desktop Windowing, Tray & Mini Monitor
- Frameless custom Tauri window with native drag, resize, minimize/maximize/close, Snap support, remembered geometry, always-on-top, autostart.
- System tray integration and floating Liquid Glass mini monitor / gaming frame-stats overlay with click-through toggle.

## Phase 4: Apple Liquid Glass Material System & Motion Architecture
- Glisse + SVG displacement refraction + adaptive opacity + specular highlights + reduced-transparency / low-performance fallbacks.
- Centralized Motion.dev springs & layoutId transitions, Dynamic Island morphing activity pill, Spotlight Ctrl+K command palette.

## Phase 5: Complete Monitoring & Utility Views
- All 15 views: Overview (customizable layout), CPU, GPU, Memory, Storage + Analyzer, Network + Diagnostics, Temperatures/Sensors, Processes + Inspector, Startup Apps, Services, Hardware Info + Redacted Export, Benchmarks, Performance History, Alerts, Settings.

## Phase 6: Audits, Verification & Distribution
- Rust `cargo check`, `cargo clippy`, `cargo test`, `tsc --noEmit`, `vite build`, Tauri NSIS/MSI build.
- Live visual & animation inspection, security audit, real hardware verification on Intel i5-14600KF + RTX 4060 Ti.
- Create GitHub repository, push source, and deploy web preview + portal to Vercel.
