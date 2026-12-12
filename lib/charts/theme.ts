"use client";

import { useEffect, useState } from "react";

export interface ChartThemePalette {
  bg: string;
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  grid: string;
  accent: string;
  gain: string;
  loss: string;
  warning: string;
  surface: string;
  surface2: string;
}

const DARK_FALLBACK_PALETTE: ChartThemePalette = {
  bg: "#0E1117",
  ink: "#E8ECF1",
  ink2: "#9AA4B2",
  ink3: "#808B9B",
  line: "#262D38",
  grid: "#1F2630",
  accent: "#5B8DEF",
  gain: "#22C55E",
  loss: "#EF4444",
  warning: "#F59E0B",
  surface: "#161B22",
  surface2: "#1C222B",
};

export const BENCH_RANGE_OPTIONS: readonly AnalyticsChartRange[] = [
  "3M",
  "6M",
  "YTD",
  "1Y",
  "3Y",
  "5Y",
  "MAX",
];

export const SERIES_PALETTE = [
  "#5B8DEF",
  "#A78BFA",
  "#F59E0B",
  "#38BDF8",
  "#2DD4BF",
  "#FB7185",
  "#818CF8",
  "#94A3B8",
  "#808B9B",
] as const;

let colorProbeCtx: CanvasRenderingContext2D | null | undefined;

/* Lightweight Charts v5 canvas series do not accept oklch() strings directly. */
function oklchToRgbComponents(
  cssColor: string,
): [number, number, number] | null {
  const match = cssColor.match(
    /^oklch\(\s*([\d.]+)%?\s+([\d.]+)\s+([\d.]+)(?:deg)?(?:\s*\/\s*[\d.%]+)?\s*\)$/i,
  );
  if (!match) {
    return null;
  }
  const rawL = Number(match[1]);
  const L = cssColor.includes("%") && rawL > 1 ? rawL / 100 : rawL;
  const C = Number(match[2]);
  const hRad = (Number(match[3]) * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const toSrgb = (c: number) => {
    const clamped = Math.max(0, Math.min(1, c));
    const encoded =
      clamped <= 0.0031308
        ? 12.92 * clamped
        : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(encoded * 255);
  };

  return [toSrgb(lr), toSrgb(lg), toSrgb(lb)];
}

export function resolveCanvasColor(cssColor: string, fallback: string): string {
  const trimmed = cssColor.trim();
  if (!trimmed) {
    return fallback;
  }
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed) || /^rgba?\(/i.test(trimmed)) {
    return trimmed;
  }

  const oklchRgb = oklchToRgbComponents(trimmed);
  if (oklchRgb) {
    return `rgb(${oklchRgb[0]}, ${oklchRgb[1]}, ${oklchRgb[2]})`;
  }

  if (typeof document !== "undefined") {
    if (colorProbeCtx === undefined) {
      try {
        colorProbeCtx = document.createElement("canvas").getContext("2d");
      } catch {
        colorProbeCtx = null;
      }
    }
    if (colorProbeCtx) {
      colorProbeCtx.fillStyle = "#000000";
      colorProbeCtx.fillStyle = trimmed;
      const resolved = colorProbeCtx.fillStyle;
      if (
        typeof resolved === "string" &&
        (/^#/.test(resolved) || /^rgba?\(/i.test(resolved))
      ) {
        return resolved;
      }
    }
  }

  return fallback;
}

export function readChartThemePalette(): ChartThemePalette {
  if (typeof window === "undefined") {
    return DARK_FALLBACK_PALETTE;
  }
  const styles = window.getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) =>
    resolveCanvasColor(styles.getPropertyValue(name), fallback);

  return {
    bg: read("--bg", DARK_FALLBACK_PALETTE.bg),
    ink: read("--ink", DARK_FALLBACK_PALETTE.ink),
    ink2: read("--ink-2", DARK_FALLBACK_PALETTE.ink2),
    ink3: read("--ink-3", DARK_FALLBACK_PALETTE.ink3),
    line: read("--line", DARK_FALLBACK_PALETTE.line),
    grid: read("--grid", DARK_FALLBACK_PALETTE.grid),
    accent: read("--accent", DARK_FALLBACK_PALETTE.accent),
    gain: read("--gain", DARK_FALLBACK_PALETTE.gain),
    loss: read("--loss", DARK_FALLBACK_PALETTE.loss),
    warning: read("--warning", DARK_FALLBACK_PALETTE.warning),
    surface: read("--surface", DARK_FALLBACK_PALETTE.surface),
    surface2: read("--surface-2", DARK_FALLBACK_PALETTE.surface2),
  };
}

/* Starts from DARK_FALLBACK_PALETTE on SSR and first render to avoid hydration mismatches. */
export function useChartThemePalette(): {
  palette: ChartThemePalette;
  themeTick: number;
} {
  const [palette, setPalette] = useState<ChartThemePalette>(
    DARK_FALLBACK_PALETTE,
  );
  const [themeTick, setThemeTick] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const sync = () => {
      setPalette(readChartThemePalette());
      setThemeTick((t) => t + 1);
    };

    sync();

    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-gain-scheme"],
    });

    const mql = window.matchMedia?.("(prefers-color-scheme: dark)");
    mql?.addEventListener?.("change", sync);

    return () => {
      observer.disconnect();
      mql?.removeEventListener?.("change", sync);
    };
  }, []);

  return { palette, themeTick };
}

export function colorWithAlpha(cssColor: string, alpha: number): string {
  const resolved = resolveCanvasColor(cssColor, DARK_FALLBACK_PALETTE.accent);
  if (/^#[0-9a-f]{6}$/i.test(resolved)) {
    const r = Number.parseInt(resolved.slice(1, 3), 16);
    const g = Number.parseInt(resolved.slice(3, 5), 16);
    const b = Number.parseInt(resolved.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgbMatch = resolved.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }
  return `rgba(91, 141, 239, ${alpha})`;
}

export type AnalyticsChartRange =
  | "1M"
  | "3M"
  | "6M"
  | "YTD"
  | "1Y"
  | "3Y"
  | "5Y"
  | "MAX";

export const ANALYTICS_RANGE_OPTIONS: readonly AnalyticsChartRange[] = [
  "1M",
  "3M",
  "6M",
  "YTD",
  "1Y",
  "3Y",
  "5Y",
  "MAX",
];

export function filterPointsByAnalyticsRange<T extends { date: string }>(
  points: readonly T[],
  range: AnalyticsChartRange,
): T[] {
  if (points.length === 0 || range === "MAX") {
    return [...points];
  }
  const latestDate = points[points.length - 1].date;
  const [y, m, d] = latestDate.split("-").map(Number);
  let cutoff = latestDate;

  switch (range) {
    case "1M":
      cutoff = new Date(Date.UTC(y, m - 2, d)).toISOString().slice(0, 10);
      break;
    case "3M":
      cutoff = new Date(Date.UTC(y, m - 4, d)).toISOString().slice(0, 10);
      break;
    case "6M":
      cutoff = new Date(Date.UTC(y, m - 7, d)).toISOString().slice(0, 10);
      break;
    case "YTD":
      cutoff = `${String(y).padStart(4, "0")}-01-01`;
      break;
    case "1Y":
      cutoff = new Date(Date.UTC(y - 1, m - 1, d)).toISOString().slice(0, 10);
      break;
    case "3Y":
      cutoff = new Date(Date.UTC(y - 3, m - 1, d)).toISOString().slice(0, 10);
      break;
    case "5Y":
      cutoff = new Date(Date.UTC(y - 5, m - 1, d)).toISOString().slice(0, 10);
      break;
  }

  const sliced = points.filter((p) => p.date >= cutoff);
  return sliced.length >= 2 ? sliced : [...points];
}
