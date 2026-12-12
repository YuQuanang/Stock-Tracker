export type ButtonVariant =
  | "primary"
  | "secondary"
  | "tinted"
  | "ghost"
  | "danger";
export type ButtonSize = "md" | "sm" | "xs";
export type ButtonShape = "rounded" | "pill";

const BASE_CLASSES =
  "relative inline-flex cursor-pointer items-center justify-center whitespace-nowrap font-medium tracking-[-0.01em] transition-[background-color,border-color,color,transform,opacity,filter] duration-150 ease-out active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45";

/* Mobile hit expansion preserves compact visual size while keeping >= 44px touch targets. */
const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: "h-11 gap-2 px-4 text-[14px] sm:h-10",
  sm: "h-9 gap-1.5 px-3 text-[13px] after:absolute after:-inset-y-1.5 after:-inset-x-1 after:content-[''] sm:after:hidden",
  xs: "h-8 gap-1.5 px-2.5 text-[12px] after:absolute after:-inset-y-2 after:-inset-x-1.5 after:content-[''] sm:after:hidden",
};

const SHAPE_CLASSES: Record<ButtonShape, Record<ButtonSize, string>> = {
  rounded: {
    md: "rounded-[var(--radius-control)]",
    sm: "rounded-[var(--radius-control)]",
    xs: "rounded-[var(--radius-badge)]",
  },
  pill: {
    md: "rounded-[var(--radius-chip)]",
    sm: "rounded-[var(--radius-chip)]",
    xs: "rounded-[var(--radius-chip)]",
  },
};

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-accent-ink font-semibold hover:bg-accent-hover",
  secondary:
    "border border-line bg-surface-2 text-ink hover:border-ink-3/60 hover:bg-surface-hover",
  tinted:
    "border border-accent/25 bg-accent/12 text-accent hover:bg-accent/18",
  ghost:
    "bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink",
  danger:
    "bg-loss text-white font-semibold hover:brightness-110",
};

export function getButtonClasses(
  variant: ButtonVariant,
  extra: string = "",
  size: ButtonSize = "md",
  shape: ButtonShape = "rounded",
): string {
  return `${BASE_CLASSES} ${SIZE_CLASSES[size]} ${SHAPE_CLASSES[shape][size]} ${VARIANT_CLASSES[variant]} ${extra}`.trim();
}
