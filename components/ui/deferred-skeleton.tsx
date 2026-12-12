"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { blurSwapEnter, blurSwapExit } from "@/lib/motion";

interface DeferredSkeletonProps {
  isLoading: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  /* Skip skeleton if data lands within 300ms; once shown, hold >= 400ms to prevent flicker. */
  delayMs?: number;
  minVisibleMs?: number;
  className?: string;
}

export function DeferredSkeleton({
  isLoading,
  skeleton,
  children,
  delayMs = 300,
  minVisibleMs = 400,
  className = "",
}: DeferredSkeletonProps) {
  const prefersReduced = useReducedMotion();
  const [showSkeleton, setShowSkeleton] = useState(false);
  const shownAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (isLoading) {
      const timer = window.setTimeout(() => {
        shownAtRef.current = Date.now();
        setShowSkeleton(true);
      }, delayMs);
      return () => window.clearTimeout(timer);
    }

    if (shownAtRef.current === null) {
      setShowSkeleton(false);
      return;
    }

    const elapsed = Date.now() - shownAtRef.current;
    const remaining = Math.max(0, minVisibleMs - elapsed);
    const timer = window.setTimeout(() => {
      shownAtRef.current = null;
      setShowSkeleton(false);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [isLoading, delayMs, minVisibleMs]);

  return (
    <div className={className}>
      <AnimatePresence mode="wait" initial={false}>
        {showSkeleton ? (
          <motion.div
            key="skeleton"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.16 } }}
            exit={
              prefersReduced
                ? { opacity: 0, transition: { duration: 0.1 } }
                : { opacity: 0, filter: "blur(4px)", transition: blurSwapExit }
            }
          >
            {skeleton}
          </motion.div>
        ) : (
          <motion.div
            key="content"
            initial={
              prefersReduced
                ? { opacity: 0 }
                : { opacity: 0, filter: "blur(4px)" }
            }
            animate={
              prefersReduced
                ? { opacity: 1, transition: { duration: 0.14 } }
                : { opacity: 1, filter: "blur(0px)", transition: blurSwapEnter }
            }
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
