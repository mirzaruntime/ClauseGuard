import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const TONE_ICON: Record<string, string> = {
  neutral: 'text-[var(--color-text-muted)] bg-[var(--color-surface-subtle)] border-[var(--color-border)]',
  warning: 'text-[var(--color-warning)] bg-[var(--color-warning-bg)] border-[var(--color-warning-border)]',
  danger:  'text-[var(--color-danger)]  bg-[var(--color-danger-bg)]  border-[var(--color-danger-border)]',
  success: 'text-[var(--color-success)] bg-[var(--color-success-bg)] border-[var(--color-success-border)]',
};

const TONE_VALUE: Record<string, string> = {
  neutral: 'text-[var(--color-text-primary)]',
  warning: 'text-[var(--color-warning)]',
  danger:  'text-[var(--color-danger)]',
  success: 'text-[var(--color-success)]',
};

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = 'neutral',
  hint,
}: {
  label: string;
  value: ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'neutral' | 'warning' | 'danger' | 'success';
  hint?: string;
}) {
  return (
    <div className={cn(
      'glass-panel glass-metric interactive-card relative flex h-full min-h-[120px] sm:min-h-[148px] flex-col gap-4 overflow-hidden',
      'rounded-[var(--radius-xl)] border border-[var(--glass-border)] p-4 sm:p-5',
    )}>
      {/* Label + Icon row */}
      <div className="flex min-h-7 items-center justify-between gap-2">
        <p className="min-w-0 text-xs font-medium leading-4 break-words text-[var(--color-text-muted)] sm:truncate">
          {label}
        </p>
        <span className={cn(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border',
          TONE_ICON[tone],
        )}>
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>

      {/* Value + hint */}
      <div>
        <p className={cn(
          'text-[1.5rem] sm:text-[2rem] font-semibold leading-8 tabular-nums',
          TONE_VALUE[tone],
        )}>
          {value}
        </p>
        <p
          aria-hidden={!hint}
          className="mt-2 min-h-4 text-[10px] sm:text-[11px] leading-4 break-words text-[var(--color-text-faint)] sm:truncate"
          title={hint}
        >
          {hint}
        </p>
      </div>
    </div>
  );
}
