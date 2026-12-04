import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Copy,
  Download,
  Maximize2,
  Minimize2,
  Minus,
  PictureInPicture2,
  Pin,
  PinOff,
  Radio,
  Search,
  Square,
  X,
} from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface } from "./LiquidGlass";

export function TitleBar() {
  const isNative = isTauriRuntime();
  const [maximized, setMaximized] = useState(false);
  const settings = useMonitorStore((s) => s.settings);
  const updateSettings = useMonitorStore((s) => s.updateSettings);
  const setCommandPaletteOpen = useMonitorStore((s) => s.setCommandPaletteOpen);
  const isRecording = useMonitorStore((s) => s.isRecording);
  const setRecordingState = useMonitorStore((s) => s.setRecordingState);
  const setRoute = useMonitorStore((s) => s.setRoute);

  useEffect(() => {
    if (!isNative) return;
    const win = getCurrentWindow();
    win.isMaximized().then(setMaximized).catch(() => {});
  }, [isNative]);

  const handleToggleMaximize = async () => {
    if (!isNative) return;
    const win = getCurrentWindow();
    await win.toggleMaximize();
    setMaximized(await win.isMaximized());
  };

  const handleToggleRecording = async () => {
    if (!isNative) {
      setRoute("history");
      return;
    }
    if (isRecording) {
      await backend.stopRecording();
      setRecordingState(false, null);
    } else {
      const sess = await backend.startRecording("", ["cpu", "gpu", "ram", "disk", "net"]);
      setRecordingState(true, sess.id);
    }
  };

  return (
    <header className="relative z-30 flex h-10 shrink-0 items-center justify-between gap-3 px-3 pt-1.5 select-none">
      <div
        data-tauri-drag-region={isNative ? true : undefined}
        onDoubleClick={handleToggleMaximize}
        className="flex min-w-0 flex-1 items-center gap-2.5"
      >
        <div className="flex items-center gap-2 pl-1">
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[var(--elevated)] border border-[var(--border-subtle)]">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="2 13 6 13 9 5 13 19 16 10 18 13 22 13" />
            </svg>
          </span>
          <span className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
            Vitals
          </span>
        </div>

        {!isNative && (
          <div className="hidden lg:flex items-center gap-2 whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#FF9F0A]" />
            <span>Web Preview (Native Sensors Require Windows App)</span>
            <a
              href="https://github.com/vyleayush/vitals-system-monitor"
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--accent)] hover:underline"
            >
              <Download className="h-3 w-3" />
              Get Windows App
            </a>
          </div>
        )}
      </div>

      {/* Spotlight search pill */}
      <LiquidSurface className="rounded-lg">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="vitals-press flex h-7 w-52 sm:w-64 items-center justify-between gap-2 px-2.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <span className="flex items-center gap-1.5 truncate">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Search sensors, processes...</span>
          </span>
          <kbd className="rounded border border-[var(--border-subtle)] px-1 py-0.2 text-[10px]">
            Ctrl+K
          </kbd>
        </button>
      </LiquidSurface>

      {/* Utility + Window controls */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleToggleRecording}
          title={isRecording ? "Stop Recording" : "Record Telemetry Session"}
          className={`vitals-press flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors ${
            isRecording
              ? "border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]"
              : "border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          {isRecording ? <Square className="h-3 w-3 fill-current" /> : <Radio className="h-3 w-3" />}
          <span className="hidden md:inline">{isRecording ? "Recording" : "Record"}</span>
        </button>

        {isNative && (
          <>
            <button
              type="button"
              title="Toggle Compact Mini Monitor"
              onClick={() => backend.toggleMiniMonitor()}
              className="vitals-press flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <PictureInPicture2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              title={settings.always_on_top ? "Disable Always on Top" : "Always on Top"}
              onClick={() => updateSettings({ ...settings, always_on_top: !settings.always_on_top })}
              className={`vitals-press flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
                settings.always_on_top
                  ? "border-[var(--accent)]/40 bg-[var(--accent)]/15 text-[var(--accent)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {settings.always_on_top ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
            </button>

            <div className="ml-1 flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-0.5">
              <button
                type="button"
                aria-label="Minimize"
                onClick={() => getCurrentWindow().minimize()}
                className="vitals-press flex h-6 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-white/10 hover:text-[var(--text-primary)]"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={maximized ? "Restore" : "Maximize"}
                onClick={handleToggleMaximize}
                className="vitals-press flex h-6 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-white/10 hover:text-[var(--text-primary)]"
              >
                {maximized ? <Copy className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
              </button>
              <button
                type="button"
                aria-label="Close"
                onClick={() => getCurrentWindow().close()}
                className="vitals-press flex h-6 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[#FF453A]/20 hover:text-[#FF453A]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}

        {!isNative && (
          <button
            type="button"
            aria-label="Toggle Fullscreen"
            onClick={() => {
              if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.().catch(() => {});
              } else {
                document.exitFullscreen?.().catch(() => {});
              }
            }}
            className="vitals-press flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Minimize2 className="hidden" />
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </header>
  );
}
