"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { EASE_OUT } from "@/lib/motion";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  const prefersReduced = useReducedMotion();

  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <motion.h1
          initial={prefersReduced ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: EASE_OUT }}
          className="text-balance text-[20px] font-semibold leading-tight tracking-[-0.015em] text-ink sm:text-[22px]"
        >
          {title}
        </motion.h1>
        {subtitle !== undefined && (
          <motion.p
            initial={prefersReduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: 0.045, ease: EASE_OUT }}
            className="prose-measure mt-1 text-[14px] leading-[1.5] text-ink-2"
          >
            {subtitle}
          </motion.p>
        )}
      </div>
      {actions}
    </header>
  );
}
