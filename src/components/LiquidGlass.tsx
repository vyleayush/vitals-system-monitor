import React, { useRef } from "react";
import { Glass } from "glisse";
import { motion, useMotionValue, useSpring } from "motion/react";
import { useMonitorStore } from "@/store/useMonitorStore";

export {
  Button,
  Checkbox,
  Combobox,
  ContextMenu,
  Dialog,
  Glass,
  Input,
  Menu,
  Modal,
  Progress,
  RadioGroup,
  ScrollArea,
  SearchField,
  SegmentedControl,
  Select,
  Sheet,
  Slider,
  Spinner,
  Stepper,
  Switch,
} from "glisse";

export function LiquidGlassSvgFilters() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none fixed h-0 w-0 overflow-hidden"
      width="0"
      height="0"
    >
      <defs>
        <filter id="liquid-glass-refract" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.014 0.014"
            numOctaves="2"
            seed="7"
            result="noise"
          />
          <feGaussianBlur in="noise" stdDeviation="2.5" result="smoothNoise" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="smoothNoise"
            scale="6"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}

type TintKind = "neutral" | "cpu" | "gpu" | "memory" | "storage" | "network" | "alert";

const TINT_BORDERS: Record<TintKind, string> = {
  neutral: "rgba(255,255,255,0.09)",
  cpu: "rgba(10,132,255,0.22)",
  gpu: "rgba(48,209,88,0.22)",
  memory: "rgba(175,82,222,0.22)",
  storage: "rgba(255,159,10,0.22)",
  network: "rgba(100,210,255,0.22)",
  alert: "rgba(255,69,58,0.32)",
};

interface LiquidSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  tint?: TintKind;
  elevated?: boolean;
  refract?: boolean;
  interactive?: boolean;
  children: React.ReactNode;
}

export function LiquidSurface({
  tint = "neutral",
  elevated = false,
  refract = false,
  interactive = false,
  className = "",
  style,
  children,
  ...rest
}: LiquidSurfaceProps) {
  const reducedTransparency = useMonitorStore((s) => s.settings.reduced_transparency);
  const lowPerf = useMonitorStore((s) => s.settings.low_performance_mode);
  const reducedMotion = useMonitorStore((s) => s.settings.reduced_motion);

  const ref = useRef<HTMLDivElement>(null);
  const rawX = useMotionValue(50);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 180, damping: 24 });
  const springY = useSpring(rawY, { stiffness: 180, damping: 24 });

  const useFallback = reducedTransparency || lowPerf;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || useFallback || reducedMotion || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      rawX.set(((e.clientX - rect.left) / rect.width) * 100);
      rawY.set(((e.clientY - rect.top) / rect.height) * 100);
    }
  };

  if (useFallback) {
    return (
      <div
        ref={ref}
        className={`rounded-xl border transition-colors duration-150 ${
          elevated ? "bg-[var(--elevated)]" : "bg-[var(--surface)]"
        } ${className}`}
        style={{
          borderColor: tint === "neutral" ? "var(--border-subtle)" : TINT_BORDERS[tint],
          ...style,
        }}
        {...rest}
      >
        {children}
      </div>
    );
  }

  return (
    <div
      ref={ref}
      onPointerMove={handlePointerMove}
      className={`liquid-glass ${refract ? "liquid-glass-refract" : ""} rounded-xl ${className}`}
      style={{
        borderColor: tint === "neutral" ? "var(--border-subtle)" : TINT_BORDERS[tint],
        ...style,
      }}
      {...rest}
    >
      {interactive && !reducedMotion && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 -left-10 h-24 w-24 rounded-full bg-white/[0.06] blur-xl"
          style={{
            transform: `translate3d(${springX.get() * 2}px, ${springY.get()}px, 0)`,
          }}
        />
      )}
      {children}
    </div>
  );
}

export function GlassControlBar({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const reducedTransparency = useMonitorStore((s) => s.settings.reduced_transparency);
  const lowPerf = useMonitorStore((s) => s.settings.low_performance_mode);

  if (reducedTransparency || lowPerf) {
    return (
      <div
        className={`inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--elevated)] p-1 ${className}`}
      >
        {children}
      </div>
    );
  }

  return (
    <Glass variant="regular" className={`inline-flex items-center gap-1 rounded-xl p-1 ${className}`}>
      {children}
    </Glass>
  );
}
