import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actions?: ReactNode;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actions,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center rounded-[var(--radius-card)] border border-dashed border-line/80 bg-surface/55 px-5 py-12 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-[var(--radius-inner)] border border-line bg-surface-2 text-ink-2">
        <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
      </div>
      <h2 className="text-balance text-[18px] font-semibold tracking-[-0.015em] text-ink">
        {title}
      </h2>
      <p className="prose-measure mt-1.5 text-[14px] leading-[1.5] text-ink-2">
        {description}
      </p>
      {actions !== undefined && (
        <div className="mt-6 flex flex-wrap justify-center gap-3">{actions}</div>
      )}
    </div>
  );
}
