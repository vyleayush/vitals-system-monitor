import { useMemo, useState } from "react";
import { ChevronDown, RotateCcw, Thermometer } from "lucide-react";
import { backend } from "@/lib/backend";
import { formatTemp } from "@/lib/format";
import { useMonitorStore } from "@/store/useMonitorStore";
import { Button, LiquidSurface } from "@/components/LiquidGlass";

export function TemperaturesView() {
  const tick = useMonitorStore((s) => s.latestTick);
  const settings = useMonitorStore((s) => s.settings);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [customThresholds, setCustomThresholds] = useState<Record<string, number>>({});

  const sensors = tick?.sensors ?? [];
  const grouped = useMemo(() => {
    const map = new Map<string, typeof sensors>();
    for (const s of sensors) {
      const list = map.get(s.hardware_group) ?? [];
      list.push(s);
      map.set(s.hardware_group, list);
    }
    return Array.from(map.entries());
  }, [sensors]);

  const formatSensorVal = (val: number | null, unit: string) => {
    if (val === null) return "Unavailable";
    if (unit === "°C") return formatTemp(val, settings.temp_unit);
    return `${val.toFixed(1)} ${unit}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            Temperatures & Hardware Sensors
          </h1>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Hardware-specific sensors via NVML, ACPI WMI, Windows PDH, and Storage IOCTL (no unsafe unsigned drivers)
          </p>
        </div>

        <Button
          size="sm"
          icon={<RotateCcw className="h-3.5 w-3.5" />}
          onClick={() => backend.resetSensorMinMax()}
        >
          Reset Min / Max
        </Button>
      </div>

      {grouped.length === 0 ? (
        <LiquidSurface className="p-5 text-[12px] text-[var(--text-secondary)]">
          No hardware temperature or voltage sensors exposed in the current environment.
        </LiquidSurface>
      ) : (
        <div className="space-y-3">
          {grouped.map(([groupName, list]) => {
            const collapsed = !!collapsedGroups[groupName];
            return (
              <LiquidSurface key={groupName} className="overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedGroups((prev) => ({ ...prev, [groupName]: !prev[groupName] }))
                  }
                  className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-white/[0.03]"
                >
                  <span className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                    <Thermometer className="h-4 w-4 text-[#FF453A]" />
                    {groupName}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 text-[var(--text-secondary)] transition-transform ${
                      collapsed ? "-rotate-90" : ""
                    }`}
                  />
                </button>

                {!collapsed && (
                  <div className="overflow-x-auto border-t border-[var(--border-subtle)] px-4 pb-3">
                    <table className="w-full text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                          <th className="py-1.5 font-normal">Sensor</th>
                          <th className="py-1.5 text-right font-normal">Current</th>
                          <th className="py-1.5 text-right font-normal">Min</th>
                          <th className="py-1.5 text-right font-normal">Max</th>
                          <th className="py-1.5 text-right font-normal">Average</th>
                          <th className="py-1.5 text-right font-normal">Warn Limit</th>
                          <th className="py-1.5 pl-4 font-normal">Source</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                        {list.map((s) => {
                          const warnLimit = customThresholds[s.sensor_id] ?? s.warning_threshold;
                          const isHot =
                            s.value !== null && warnLimit !== null && warnLimit !== undefined && s.value >= warnLimit;
                          return (
                            <tr key={s.sensor_id}>
                              <td className="py-2 font-medium text-[var(--text-primary)]">{s.label}</td>
                              <td
                                className={`py-2 text-right font-semibold ${
                                  s.value === null
                                    ? "text-[var(--text-secondary)]"
                                    : isHot
                                      ? "text-[#FF453A]"
                                      : "text-[var(--text-primary)]"
                                }`}
                              >
                                {formatSensorVal(s.value, s.unit)}
                              </td>
                              <td className="py-2 text-right text-[var(--text-secondary)]">
                                {formatSensorVal(s.min_value, s.unit)}
                              </td>
                              <td className="py-2 text-right text-[var(--text-secondary)]">
                                {formatSensorVal(s.max_value, s.unit)}
                              </td>
                              <td className="py-2 text-right text-[var(--text-secondary)]">
                                {formatSensorVal(s.avg_value, s.unit)}
                              </td>
                              <td className="py-2 text-right">
                                {s.unit === "°C" ? (
                                  <input
                                    type="number"
                                    value={warnLimit ?? 85}
                                    onChange={(e) =>
                                      setCustomThresholds((prev) => ({
                                        ...prev,
                                        [s.sensor_id]: Number(e.target.value),
                                      }))
                                    }
                                    className="w-14 rounded border border-[var(--border-subtle)] bg-[var(--surface)] px-1.5 py-0.5 text-right text-[11px]"
                                  />
                                ) : (
                                  <span className="text-[var(--text-secondary)]">—</span>
                                )}
                              </td>
                              <td className="py-2 pl-4 text-[11px] text-[var(--text-secondary)]">
                                {s.source}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </LiquidSurface>
            );
          })}
        </div>
      )}
    </div>
  );
}
