/**
 * Shared Apple HIG spring and duration presets so every transition in the app
 * feels immediate, critically damped, and 120Hz-smooth with zero bounce.
 */
import type { Transition } from "framer-motion";

/** Default for layout changes, sheets, dialogs, and drawer entrances (~210ms settle). */
export const springSmooth: Transition = {
  type: "spring",
  stiffness: 520,
  damping: 44,
  mass: 0.72,
};

/** Instant, crisp feedback for segmented controls, tab indicators, and button taps (~150ms). */
export const springSnappy: Transition = {
  type: "spring",
  stiffness: 640,
  damping: 48,
  mass: 0.6,
};

/** Fast Apple ease-out curve for overlays, banners, and subtle state swaps (120ms). */
export const fadeQuick: Transition = {
  duration: 0.12,
  ease: [0.22, 1, 0.36, 1],
};

/** Exact Apple iOS sheet & drawer dismiss curve (150ms, crisp deceleration). */
export const sheetDismiss: Transition = {
  duration: 0.15,
  ease: [0.32, 0.72, 0, 1],
};

/** GPU-composited route transition matching iOS push/cross-fade cadence (140ms). */
export const pageTransition: Transition = {
  duration: 0.14,
  ease: [0.22, 1, 0.36, 1],
};

/** Delay between items in staggered list entrances, in seconds. */
export const STAGGER_SECONDS = 0.025;

