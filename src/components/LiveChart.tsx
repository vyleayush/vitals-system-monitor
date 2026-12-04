import { useEffect, useMemo, useRef, useState } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { Maximize2, Minimize2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { SPRING_PANEL } from "@/lib/motion";
import { useMonitorStore } from "@/store/useMonitorStore";
import { LiquidSurface } from "./LiquidGlass";

export interface ChartSeriesDef {
  label: string;
  color: string;
  data: (number | null)[];
  fillAlpha?: number;
}

interface LiveChartProps {
  chartKey: string;
  title: string;
  unit: string;
  timestamps: number[];
  series: ChartSeriesDef[];
  height?: number;
  minY?: number;
  maxY?: number;
  timeframeSecs?: number;
  onTimeframeChange?: (secs: number) => void;
  allowFullscreen?: boolean;
}

const TIMEFRAMES = [
  { label: "30s", secs: 30 },
  { label: "1m", secs: 60 },
  { label: "2m", secs: 120 },
  { label: "5m", secs: 300 },
];

export function LiveChart({
  chartKey,
  title,
  unit,
  timestamps,
  series,
  height = 200,
  minY = 0,
  maxY,
  timeframeSecs,
  onTimeframeChange,
  allowFullscreen = true,
}: LiveChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const theme = useMonitorStore((s) => s.settings.theme);
  const fullscreenKey = useMonitorStore((s) => s.fullscreenChartKey);
  const setFullscreenKey = useMonitorStore((s) => s.setFullscreenChartKey);
  const [hoverInfo, setHoverInfo] = useState<{ ts: number; values: (number | null)[] } | null>(null);
  const [localWindow, setLocalWindow] = useState<number>(timeframeSecs ?? 120);

  const activeWindow = timeframeSecs ?? localWindow;
  const isFullscreen = fullscreenKey === chartKey;

  const sliced = useMemo(() => {
    if (timestamps.length === 0) {
      return {
        ts: [Date.now() / 1000 - 1, Date.now() / 1000],
        ys: series.map(() => [0, 0] as (number | null)[]),
      };
    }
    const lastTs = timestamps[timestamps.length - 1] ?? Date.now() / 1000;
    const cutoff = lastTs - activeWindow;
    let startIdx = 0;
    while (startIdx < timestamps.length && (timestamps[startIdx] ?? 0) < cutoff) {
      startIdx++;
    }
    const ts = timestamps.slice(startIdx);
    const ys = series.map((s) => s.data.slice(startIdx));
    if (ts.length === 1) {
      ts.unshift((ts[0] ?? 0) - 1);
      ys.forEach((arr) => arr.unshift(arr[0] ?? null));
    }
    return { ts, ys };
  }, [timestamps, series, activeWindow]);

  const seriesMetaKey = series.map((s) => `${s.label}:${s.color}`).join("|");

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const isLight =
      theme === "light" ||
      (theme === "system" && window.matchMedia?.("(prefers-color-scheme: light)").matches);
    const axisStroke = isLight ? "#52525B" : "#A1A1AA";
    const gridStroke = isLight ? "rgba(17,17,19,0.08)" : "rgba(255,255,255,0.06)";

    const opts: uPlot.Options = {
      width: Math.max(240, el.clientWidth),
      height: isFullscreen ? Math.max(360, window.innerHeight - 240) : height,
      cursor: {
        drag: { x: false, y: false },
        points: { size: 7, width: 2 },
      },
      legend: { show: false },
      scales: {
        x: { time: true },
        y: {
          auto: maxY === undefined,
          range: maxY !== undefined ? [minY, maxY] : undefined,
        },
      },
      axes: [
        {
          stroke: axisStroke,
          grid: { show: false },
          ticks: { stroke: gridStroke, width: 1 },
          font: "11px system-ui, sans-serif",
          gap: 6,
        },
        {
          stroke: axisStroke,
          grid: { stroke: gridStroke, width: 1 },
          ticks: { show: false },
          font: "11px system-ui, sans-serif",
          size: 46,
          values: (_u, splits) => splits.map((v) => `${v}${unit === "%" ? "%" : ""}`),
        },
      ],
      series: [
        {},
        ...series.map((s) => ({
          label: s.label,
          stroke: s.color,
          width: 2,
          fill: s.fillAlpha ? `${s.color}${Math.round(s.fillAlpha * 255).toString(16).padStart(2, "0")}` : undefined,
          points: { show: false },
          spanGaps: true,
        })),
      ],
      hooks: {
        setCursor: [
          (u) => {
            const idx = u.cursor.idx;
            if (idx === null || idx === undefined) {
              setHoverInfo(null);
              return;
            }
            const tsVal = u.data[0]?.[idx];
            if (typeof tsVal === "number") {
              setHoverInfo({
                ts: tsVal,
                values: u.data.slice(1).map((col) => (col?.[idx] as number | null) ?? null),
              });
            }
          },
        ],
      },
    };

    const plot = new uPlot(opts, [sliced.ts, ...sliced.ys] as uPlot.AlignedData, el);
    plotRef.current = plot;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 120 && plotRef.current) {
          plotRef.current.setSize({
            width: w,
            height: isFullscreen ? Math.max(360, window.innerHeight - 240) : height,
          });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      plot.destroy();
      plotRef.current = null;
    };
  }, [seriesMetaKey, theme, height, minY, maxY, isFullscreen]);

  // Imperative data update without recreating chart instance
  useEffect(() => {
    if (plotRef.current) {
      plotRef.current.setData([sliced.ts, ...sliced.ys] as uPlot.AlignedData);
    }
  }, [sliced]);

  const header = (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-[13px] font-medium text-[var(--text-primary)]">{title}</h3>
        <div className="flex flex-wrap items-center gap-3">
          {series.map((s, idx) => {
            const latestVal = hoverInfo ? hoverInfo.values[idx] : s.data[s.data.length - 1];
            return (
              <div key={s.label} className="flex items-center gap-1.5 whitespace-nowrap text-[12px]">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="text-[var(--text-secondary)]">{s.label}</span>
                <span className="tabular-nums font-medium text-[var(--text-primary)]">
                  {latestVal !== null && latestVal !== undefined ? `${latestVal.toFixed(1)} ${unit}` : "—"}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-0.5">
          {TIMEFRAMES.map((tf) => {
            const active = activeWindow === tf.secs;
            return (
              <button
                key={tf.secs}
                type="button"
                onClick={() => (onTimeframeChange ? onTimeframeChange(tf.secs) : setLocalWindow(tf.secs))}
                className={`vitals-press relative rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  active ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={`tf-${chartKey}`}
                    className="absolute inset-0 rounded-md bg-[var(--elevated)]"
                    style={{ zIndex: 0 }}
                    transition={{ type: "spring", stiffness: 450, damping: 32, mass: 0.7 }}
                  />
                )}
                <span className="relative z-10">{tf.label}</span>
              </button>
            );
          })}
        </div>

        {allowFullscreen && (
          <button
            type="button"
            aria-label={isFullscreen ? "Exit fullscreen chart" : "Expand chart"}
            onClick={() => setFullscreenKey(isFullscreen ? null : chartKey)}
            className="vitals-press flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {!isFullscreen && (
        <motion.div layoutId={`chart-shell-${chartKey}`} transition={SPRING_PANEL}>
          {header}
          <div ref={containerRef} className="w-full overflow-hidden" />
        </motion.div>
      )}

      <AnimatePresence>
        {isFullscreen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm"
            onClick={() => setFullscreenKey(null)}
          >
            <motion.div
              layoutId={`chart-shell-${chartKey}`}
              transition={SPRING_PANEL}
              className="w-full max-w-6xl"
              onClick={(e) => e.stopPropagation()}
            >
              <LiquidSurface refract className="p-5">
                {header}
                <div ref={containerRef} className="w-full overflow-hidden" />
              </LiquidSurface>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
