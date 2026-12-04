import { useEffect } from "react";
import { motion } from "motion/react";
import {
  Activity,
  Bell,
  Cpu,
  Gauge,
  HardDrive,
  History,
  Info,
  Layers,
  MemoryStick,
  Monitor,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Power,
  Server,
  Settings,
  Thermometer,
} from "lucide-react";
import { SPRING_LAYOUT } from "@/lib/motion";
import type { NavRoute } from "@/lib/types";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface } from "./LiquidGlass";

interface NavDef {
  id: NavRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: string;
}

const NAV_GROUPS: { label: string; items: NavDef[] }[] = [
  {
    label: "Telemetry",
    items: [
      { id: "overview", label: "Overview", icon: Activity },
      { id: "cpu", label: "CPU", icon: Cpu, accent: "#0A84FF" },
      { id: "gpu", label: "GPU", icon: Monitor, accent: "#30D158" },
      { id: "memory", label: "Memory", icon: MemoryStick, accent: "#AF52DE" },
      { id: "storage", label: "Storage", icon: HardDrive, accent: "#FF9F0A" },
      { id: "network", label: "Network", icon: Network, accent: "#64D2FF" },
      { id: "temperatures", label: "Temperatures", icon: Thermometer, accent: "#FF453A" },
    ],
  },
  {
    label: "System",
    items: [
      { id: "processes", label: "Processes", icon: Layers },
      { id: "startup", label: "Startup Apps", icon: Power },
      { id: "services", label: "Services", icon: Server },
      { id: "hardware", label: "Hardware Info", icon: Info },
    ],
  },
  {
    label: "Diagnostics",
    items: [
      { id: "benchmarks", label: "Benchmarks", icon: Gauge },
      { id: "history", label: "Performance History", icon: History },
      { id: "alerts", label: "Alerts", icon: Bell },
      { id: "settings", label: "Settings", icon: Settings },
    ],
  },
];

export function Sidebar() {
  const route = useMonitorStore((s) => s.route);
  const setRoute = useMonitorStore((s) => s.setRoute);
  const collapsed = useMonitorStore((s) => s.sidebarCollapsed);
  const setCollapsed = useMonitorStore((s) => s.setSidebarCollapsed);
  const alertCount = useMonitorStore((s) => s.toastAlerts.length);

  useEffect(() => {
    const syncWidth = () => {
      if (window.innerWidth < 768) {
        setCollapsed(true);
      }
    };
    syncWidth();
    window.addEventListener("resize", syncWidth);
    return () => window.removeEventListener("resize", syncWidth);
  }, [setCollapsed]);

  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? 62 : 220 }}
      transition={SPRING_LAYOUT}
      className="h-full shrink-0 py-2 pl-2.5"
    >
      <LiquidSurface refract className="flex h-full flex-col overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between px-2.5 pt-2.5 pb-1.5">
          {!collapsed && (
            <motion.span
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="px-1.5 text-[11px] font-medium text-[var(--text-secondary)]"
            >
              System Monitor
            </motion.span>
          )}
          <button
            type="button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed(!collapsed)}
            className="vitals-press ml-auto flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-white/10 hover:text-[var(--text-primary)]"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-3 overflow-y-auto px-2 py-1.5">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!collapsed && (
                <div className="mb-1 px-2 text-[11px] font-medium text-[var(--text-secondary)]/80">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = route === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={collapsed ? item.label : undefined}
                      onClick={() => setRoute(item.id)}
                      className={`vitals-press relative flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-[13px] transition-colors ${
                        active
                          ? "font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={SPRING_LAYOUT}
                          className="absolute inset-0 rounded-lg border border-[var(--border-strong)] bg-white/[0.08]"
                        />
                      )}
                      <span
                        className="relative z-10 flex h-4 w-4 shrink-0 items-center justify-center"
                        style={active && item.accent ? { color: item.accent } : undefined}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      {!collapsed && (
                        <span className="relative z-10 flex-1 truncate text-left">{item.label}</span>
                      )}
                      {!collapsed && item.id === "alerts" && alertCount > 0 && (
                        <span className="relative z-10 tabular-nums rounded-full bg-[#FF453A]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#FF453A]">
                          {alertCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </LiquidSurface>
    </motion.aside>
  );
}
