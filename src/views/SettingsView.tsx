import { isTauriRuntime } from "@/lib/backend";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface, SegmentedControl, Slider, Switch } from "@/components/LiquidGlass";

export function SettingsView() {
  const settings = useMonitorStore((s) => s.settings);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const patch = (partial: Partial<typeof settings>) => {
    void updateSettings({ ...settings, ...partial });
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
          Settings
        </h1>
        <p className="text-[12px] text-[var(--text-secondary)]">
          Appearance, Apple Liquid Glass rendering, telemetry sampling frequency, and desktop behavior
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <LiquidSurface className="space-y-4 p-4 text-[12px]">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">Appearance & Material</h2>

          <div className="flex items-center justify-between">
            <span>Theme</span>
            <SegmentedControl
              size="sm"
              value={settings.theme}
              onValueChange={(v) => patch({ theme: v as "dark" | "light" | "system" })}
              items={[
                { value: "dark", label: "Dark" },
                { value: "light", label: "Light" },
                { value: "system", label: "System" },
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between">
              <span>Liquid Glass Blur & Refraction Intensity</span>
              <span className="tabular-nums text-[var(--text-secondary)]">
                {Math.round(settings.glass_intensity * 100)}%
              </span>
            </div>
            <Slider
              min={0}
              max={1}
              step={0.05}
              value={settings.glass_intensity}
              onValueChange={(v) => patch({ glass_intensity: v })}
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <div>Reduced Transparency Fallback</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Replace backdrop blur and refraction with solid surfaces
              </div>
            </div>
            <Switch
              aria-label="Reduced Transparency"
              checked={settings.reduced_transparency}
              onCheckedChange={(v) => patch({ reduced_transparency: v })}
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <div>Low-Performance Mode</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Disable SVG optical distortion filters and pointer specular lighting
              </div>
            </div>
            <Switch
              aria-label="Low Performance Mode"
              checked={settings.low_performance_mode}
              onCheckedChange={(v) => patch({ low_performance_mode: v })}
            />
          </div>

          <div className="flex items-center justify-between">
            <span>Reduced Motion</span>
            <Switch
              aria-label="Reduced Motion"
              checked={settings.reduced_motion}
              onCheckedChange={(v) => patch({ reduced_motion: v })}
            />
          </div>
        </LiquidSurface>

        <LiquidSurface className="space-y-4 p-4 text-[12px]">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">Telemetry & Units</h2>

          <div className="flex items-center justify-between">
            <span>Sampling Interval</span>
            <SegmentedControl
              size="sm"
              value={String(settings.sampling_interval_ms)}
              onValueChange={(v) => patch({ sampling_interval_ms: Number(v) })}
              items={[
                { value: "250", label: "250ms" },
                { value: "500", label: "500ms" },
                { value: "1000", label: "1s" },
                { value: "2000", label: "2s" },
                { value: "5000", label: "5s" },
              ]}
            />
          </div>

          <div className="flex items-center justify-between">
            <span>Temperature Unit</span>
            <SegmentedControl
              size="sm"
              value={settings.temp_unit}
              onValueChange={(v) => patch({ temp_unit: v as "C" | "F" })}
              items={[
                { value: "C", label: "Celsius (°C)" },
                { value: "F", label: "Fahrenheit (°F)" },
              ]}
            />
          </div>

          <div className="flex items-center justify-between">
            <span>Storage Unit</span>
            <SegmentedControl
              size="sm"
              value={settings.storage_unit}
              onValueChange={(v) => patch({ storage_unit: v as "IEC" | "SI" })}
              items={[
                { value: "IEC", label: "Binary (GiB)" },
                { value: "SI", label: "Decimal (GB)" },
              ]}
            />
          </div>

          <div className="flex items-center justify-between">
            <span>SQLite History Retention (days)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={settings.retention_days}
              onChange={(e) => patch({ retention_days: Number(e.target.value) })}
              className="w-16 rounded border border-[var(--border-subtle)] bg-[var(--surface)] px-2 py-0.5 text-right tabular-nums"
            />
          </div>
        </LiquidSurface>

        <LiquidSurface className="space-y-4 p-4 text-[12px] lg:col-span-2">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
            Windows Desktop & Mini Monitor
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center justify-between">
              <span>Minimize to Tray on Close</span>
              <Switch
                aria-label="Minimize to Tray"
                disabled={!isTauriRuntime()}
                checked={settings.minimize_to_tray}
                onCheckedChange={(v) => patch({ minimize_to_tray: v })}
              />
            </div>
            <div className="flex items-center justify-between">
              <span>Launch at Startup</span>
              <Switch
                aria-label="Launch at Startup"
                disabled={!isTauriRuntime()}
                checked={settings.launch_at_startup}
                onCheckedChange={(v) => patch({ launch_at_startup: v })}
              />
            </div>
            <div className="flex items-center justify-between">
              <span>Desktop Alert Notifications</span>
              <Switch
                aria-label="Desktop Notifications"
                checked={settings.desktop_notifications}
                onCheckedChange={(v) => patch({ desktop_notifications: v })}
              />
            </div>
            <div className="flex items-center justify-between">
              <span>Mini Layout</span>
              <SegmentedControl
                size="sm"
                value={settings.mini_layout}
                onValueChange={(v) => patch({ mini_layout: v as "horizontal" | "vertical" })}
                items={[
                  { value: "horizontal", label: "Row" },
                  { value: "vertical", label: "Stack" },
                ]}
              />
            </div>
          </div>
        </LiquidSurface>
      </div>
    </div>
  );
}
