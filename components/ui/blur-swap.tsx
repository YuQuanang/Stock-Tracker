"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { blurSwapEnter, blurSwapExit } from "@/lib/motion";

interface BlurSwapProps {
  swapKey: string | number | boolean;
  children: ReactNode;
  className?: string;
}

export function BlurSwap({
  swapKey,
  children,
  className = "inline-flex items-center gap-1.5",
}: BlurSwapProps) {
  const prefersReduced = useReducedMotion();

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={String(swapKey)}
        initial={
          prefersReduced
            ? { opacity: 0 }
            : { opacity: 0, filter: "blur(5px)", scale: 0.96 }
        }
        animate={
          prefersReduced
            ? { opacity: 1, transition: { duration: 0.14 } }
            : { opacity: 1, filter: "blur(0px)", scale: 1, transition: blurSwapEnter }
        }
        exit={
          prefersReduced
            ? { opacity: 0, transition: { duration: 0.1 } }
            : { opacity: 0, filter: "blur(5px)", scale: 0.96, transition: blurSwapExit }
        }
        className={className}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}
