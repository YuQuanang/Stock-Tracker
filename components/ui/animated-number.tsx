"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { DIGIT_STAGGER_SECONDS, EASE_OUT } from "@/lib/motion";

interface AnimatedNumberProps {
  value: string;
  className?: string;
  /* Re-triggers the digit pop-in only on initial mount or large numeric jumps (>2%). */
  numericValue?: number | null;
}

export function AnimatedNumber({
  value,
  className = "",
  numericValue = null,
}: AnimatedNumberProps) {
  const prefersReduced = useReducedMotion();
  const prevNumericRef = useRef<number | null>(numericValue);
  const [popEpoch, setPopEpoch] = useState(0);

  useEffect(() => {
    const prev = prevNumericRef.current;
    prevNumericRef.current = numericValue;
    if (
      prev !== null &&
      numericValue !== null &&
      Number.isFinite(prev) &&
      Number.isFinite(numericValue)
    ) {
      const denom = Math.max(Math.abs(prev), 1);
      if (Math.abs(numericValue - prev) / denom >= 0.02) {
        setPopEpoch((epoch) => epoch + 1);
      }
    }
  }, [numericValue]);

  if (prefersReduced) {
    return <span className={`num ${className}`}>{value}</span>;
  }

  const chars = Array.from(value);
  let digitOrder = 0;

  return (
    <span className={`num inline-flex items-baseline ${className}`} aria-label={value}>
      {chars.map((char, idx) => {
        const isDigit = /\d/.test(char);
        const delay = isDigit ? digitOrder++ * DIGIT_STAGGER_SECONDS : 0;
        if (!isDigit) {
          return (
            <span key={`${idx}-${char}`} aria-hidden="true">
              {char}
            </span>
          );
        }
        return (
          <motion.span
            key={`${popEpoch}-${idx}-${char}`}
            aria-hidden="true"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.22,
              delay: Math.min(delay, 0.24),
              ease: EASE_OUT,
            }}
            className="inline-block"
          >
            {char}
          </motion.span>
        );
      })}
    </span>
  );
}
