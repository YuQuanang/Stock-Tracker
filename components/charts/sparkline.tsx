"use client";

import { memo, useMemo } from "react";

interface SparklineProps {
  values: readonly (string | number)[];
  width?: number;
  height?: number;
  tone?: "gain-loss" | "accent";
  className?: string;
}

/**
 * Crisp flat SVG sparkline for hero stats, holdings, and watchlist rows.
 * Memoized so unrelated list/search updates skip SVG coordinate recomputation.
 */
export const Sparkline = memo(function Sparkline({
  values,
  width = 88,
  height = 30,
  tone = "gain-loss",
  className = "",
}: SparklineProps) {
  const computed = useMemo(() => {
    const nums = values
      .map((v) => (typeof v === "number" ? v : Number(v)))
      .filter((n) => Number.isFinite(n));

    if (nums.length < 2) {
      return null;
    }

    const minVal = Math.min(...nums);
    const maxVal = Math.max(...nums);
    const span = maxVal - minVal;

    const padX = 2;
    const padY = 3;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const polylinePoints = nums
      .map((val, idx) => {
        const x = padX + (idx / (nums.length - 1)) * innerW;
        const y =
          span === 0
            ? height / 2
            : padY + innerH - ((val - minVal) / span) * innerH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

    const first = nums[0];
    const last = nums[nums.length - 1];
    const strokeColor =
      tone === "accent"
        ? "var(--accent)"
        : last > first
          ? "var(--gain)"
          : last < first
            ? "var(--loss)"
            : "var(--ink-2)";

    return { polylinePoints, strokeColor };
  }, [values, width, height, tone]);

  if (!computed) {
    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <line
          x1={4}
          y1={height / 2}
          x2={width - 4}
          y2={height / 2}
          stroke="var(--line)"
          strokeWidth={1.5}
          strokeDasharray="3 3"
        />
      </svg>
    );
  }

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      className={`shrink-0 overflow-visible ${className}`}
    >
      <polyline
        fill="none"
        stroke={computed.strokeColor}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={computed.polylinePoints}
      />
    </svg>
  );
});
