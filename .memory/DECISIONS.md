# Architectural Decisions
1. **Charting Engine**: Use `uPlot` for real-time 60fps time-series graphs (lightweight ~50KB, canvas-based, zero React re-render per tick via ref/setData) and custom crisp SVG/Canvas treemap for Storage Analyzer.
2. **Liquid Glass**: Use `glisse@1.0.2` paired with an SVG `feDisplacementMap` refraction layer and CSS specular rim lighting, plus strict `reducedTransparency` and `lowPerformance` fallback modes.
3. **Browser / Vercel Compatibility**: Wrap all Tauri `invoke`/`listen` calls in a runtime detector (`isTauriRuntime()`). On Vercel (browser mode), read only genuine browser APIs and explicitly mark native Windows hardware sensors as unavailable in browser without fabricating any values.
4. **Security**: Never expose arbitrary shell/PowerShell commands over Tauri IPC; validate all PIDs, service names, registry targets, and file paths; protect critical Windows OS processes and system directories.
