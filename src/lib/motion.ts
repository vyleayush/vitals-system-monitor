import type { Transition } from "motion/react";

export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

/** Responsive controls (toggles, segmented indicators, hover pills) */
export const SPRING_CONTROL: Transition = {
  type: "spring",
  stiffness: 450,
  damping: 32,
  mass: 0.7,
};

/** Standard layout transformations (sidebar indicator, workspace resizing, drawers) */
export const SPRING_LAYOUT: Transition = {
  type: "spring",
  stiffness: 320,
  damping: 30,
  mass: 1,
};

/** Large panel / shared-element transformations (overview -> workspace, fullscreen chart) */
export const SPRING_PANEL: Transition = {
  type: "spring",
  stiffness: 240,
  damping: 28,
  mass: 1.1,
};

export const POPOVER_TRANSITION: Transition = {
  duration: 0.2,
  ease: EASE_OUT,
};

export const PAGE_TRANSITION: Transition = {
  duration: 0.28,
  ease: EASE_OUT,
};
