import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "motion/react";
import { AlertTriangle, X } from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import { PAGE_TRANSITION } from "@/lib/motion";
import type { NavRoute } from "@/lib/types";
import { useMonitorStore } from "@/store/useMonitorStore";
import { CommandPalette } from "@/components/CommandPalette";
import { DynamicIsland } from "@/components/DynamicIsland";
import { LiquidGlassSvgFilters, LiquidSurface } from "@/components/LiquidGlass";
import { MiniMonitor } from "@/components/MiniMonitor";
import { Sidebar } from "@/components/Sidebar";
import { TitleBar } from "@/components/TitleBar";
import { AlertsView } from "@/views/AlertsView";
import { BenchmarksView } from "@/views/BenchmarksView";
import { CpuView } from "@/views/CpuView";
import { GpuView } from "@/views/GpuView";
import { HardwareInfoView } from "@/views/HardwareInfoView";
import { HistoryView } from "@/views/HistoryView";
import { MemoryView } from "@/views/MemoryView";
import { NetworkView } from "@/views/NetworkView";
import { OverviewView } from "@/views/OverviewView";
import { ProcessesView } from "@/views/ProcessesView";
import { ServicesView } from "@/views/ServicesView";
import { SettingsView } from "@/views/SettingsView";
import { StartupAppsView } from "@/views/StartupAppsView";
import { StorageView } from "@/views/StorageView";
import { TemperaturesView } from "@/views/TemperaturesView";

const ROUTE_ORDER: NavRoute[] = [
  "overview",
  "cpu",
  "gpu",
  "memory",
  "storage",
  "network",
  "temperatures",
  "processes",
  "startup",
  "services",
  "hardware",
  "benchmarks",
  "history",
  "alerts",
  "settings",
];

function renderRoute(route: NavRoute) {
  switch (route) {
    case "overview":
      return <OverviewView />;
    case "cpu":
      return <CpuView />;
    case "gpu":
      return <GpuView />;
    case "memory":
      return <MemoryView />;
    case "storage":
      return <StorageView />;
    case "network":
      return <NetworkView />;
    case "temperatures":
      return <TemperaturesView />;
    case "processes":
      return <ProcessesView />;
    case "startup":
      return <StartupAppsView />;
    case "services":
      return <ServicesView />;
    case "hardware":
      return <HardwareInfoView />;
    case "benchmarks":
      return <BenchmarksView />;
    case "history":
      return <HistoryView />;
    case "alerts":
      return <AlertsView />;
    case "settings":
      return <SettingsView />;
  }
}

export function App() {
  const isMini =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("mode") === "mini";

  const route = useMonitorStore((s) => s.route);
  const prevRoute = useMonitorStore((s) => s.prevRoute);
  const setRoute = useMonitorStore((s) => s.setRoute);
  const settings = useMonitorStore((s) => s.settings);
  const initialize = useMonitorStore((s) => s.initialize);
  const toastAlerts = useMonitorStore((s) => s.toastAlerts);
  const dismissToastAlert = useMonitorStore((s) => s.dismissToastAlert);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    initialize().then((fn) => {
      cleanup = fn;
    });

    const unlisteners: Promise<() => void>[] = [];
    if (isTauriRuntime()) {
      unlisteners.push(
        listen<NavRoute>("navigate-route", (ev) => {
          setRoute(ev.payload);
        }),
      );
      unlisteners.push(
        listen("tray-toggle-recording", async () => {
          const st = useMonitorStore.getState();
          if (st.isRecording) {
            await backend.stopRecording();
            st.setRecordingState(false, null);
          } else {
            const s = await backend.startRecording("", ["cpu", "gpu", "ram", "disk", "net"]);
            st.setRecordingState(true, s.id);
          }
        }),
      );
    }

    return () => {
      cleanup?.();
      unlisteners.forEach((p) => p.then((u) => u()).catch(() => {}));
    };
  }, [initialize, setRoute]);

  if (isMini) {
    return (
      <MotionConfig reducedMotion={settings.reduced_motion ? "always" : "user"}>
        <LiquidGlassSvgFilters />
        <MiniMonitor />
      </MotionConfig>
    );
  }

  const dir = ROUTE_ORDER.indexOf(route) >= ROUTE_ORDER.indexOf(prevRoute) ? 1 : -1;

  return (
    <MotionConfig reducedMotion={settings.reduced_motion ? "always" : "user"}>
      <LayoutGroup>
        <LiquidGlassSvgFilters />
        <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg)] text-[var(--text-primary)]">
          <TitleBar />
          <DynamicIsland />
          <CommandPalette />

          <div className="flex min-h-0 flex-1 overflow-hidden">
            <Sidebar />

            <main className="min-w-0 flex-1 overflow-y-auto px-4 pt-2 pb-6">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={route}
                  initial={
                    settings.reduced_motion
                      ? { opacity: 0 }
                      : { opacity: 0, transform: `translateY(${dir * 8}px)` }
                  }
                  animate={{ opacity: 1, transform: "translateY(0px)" }}
                  exit={
                    settings.reduced_motion
                      ? { opacity: 0 }
                      : { opacity: 0, transform: `translateY(${dir * -6}px)` }
                  }
                  transition={PAGE_TRANSITION}
                  className="mx-auto max-w-[1680px]"
                >
                  {renderRoute(route)}
                </motion.div>
              </AnimatePresence>
            </main>
          </div>

          {/* Alert Toast Stack (click alert -> jump to sensors) */}
          {toastAlerts.length > 0 && (
            <div className="fixed right-4 bottom-4 z-40 flex w-80 flex-col gap-2">
              {toastAlerts.slice(0, 3).map((a) => (
                <LiquidSurface
                  key={a.id}
                  tint="alert"
                  elevated
                  className="flex items-start justify-between gap-2 p-3 text-[12px]"
                >
                  <button
                    type="button"
                    onClick={() => setRoute("temperatures")}
                    className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF453A]" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--text-primary)]">{a.metric}</div>
                      <div className="text-[11px] text-[var(--text-secondary)]">{a.message}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss alert"
                    onClick={() => dismissToastAlert(a.id)}
                    className="rounded p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </LiquidSurface>
              ))}
            </div>
          )}
        </div>
      </LayoutGroup>
    </MotionConfig>
  );
}
export default App;
