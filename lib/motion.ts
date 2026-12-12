import type { Transition } from "framer-motion";

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const EASE_IN = [0.4, 0, 1, 1] as const;
export const EASE_IOS = [0.32, 0.72, 0, 1] as const;

/* Interruptible spring with subtle overshoot for sheets, drawers, and layout morphs (~240ms). */
export const springSmooth: Transition = {
  type: "spring",
  stiffness: 460,
  damping: 36,
  mass: 0.75,
};

/* Crisp interruptible spring for segmented indicators, tab pills, and toggles (~170ms). */
export const springSnappy: Transition = {
  type: "spring",
  stiffness: 580,
  damping: 40,
  mass: 0.62,
};

/* Origin-aware menus and popovers (180ms enter, 125ms exit). */
export const menuEnter: Transition = {
  duration: 0.18,
  ease: EASE_OUT,
};

export const menuExit: Transition = {
  duration: 0.125,
  ease: EASE_IN,
};

/* Blur crossfades for state swaps (200ms enter, 140ms exit). */
export const blurSwapEnter: Transition = {
  duration: 0.2,
  ease: EASE_OUT,
};

export const blurSwapExit: Transition = {
  duration: 0.14,
  ease: EASE_IN,
};

/* Toasts: 250ms ease-out entrance, 170ms ease-in exit (~32% faster). */
export const toastEnter: Transition = {
  duration: 0.25,
  ease: EASE_OUT,
};

export const toastExit: Transition = {
  duration: 0.17,
  ease: EASE_IN,
};

export const fadeQuick: Transition = {
  duration: 0.15,
  ease: EASE_OUT,
};

export const fadeExitQuick: Transition = {
  duration: 0.11,
  ease: EASE_IN,
};

/* Sheet and drawer exits (~30% faster than entrance). */
export const sheetDismiss: Transition = {
  duration: 0.17,
  ease: EASE_IN,
};

export const pageTransition: Transition = {
  duration: 0.22,
  ease: EASE_OUT,
};

/* Stagger cadence: 35ms per list item, 30ms per digit pop-in. */
export const STAGGER_SECONDS = 0.035;
export const DIGIT_STAGGER_SECONDS = 0.03;
