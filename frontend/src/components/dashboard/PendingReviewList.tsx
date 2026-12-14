import { Link } from 'react-router-dom';
import { FileSearch, ArrowRight, Sparkles } from 'lucide-react';
import { EmptyState } from '@/components/shared/EmptyState';
import type { Obligation } from '@/types/api';

function ConfidenceBar({ value }: { value: number | null }) {
  if (value === null) return null;
  const pct = Math.round(value * 100);
  return (
    <span className="flex items-center gap-1.5" aria-label={`${pct}% confidence`}>
      <span className="inline-flex h-1 w-16 rounded-full bg-[var(--color-border)] overflow-hidden">
        <span
          className="h-full rounded-full bg-[var(--color-ai)] transition-[width]"
          style={{ width: `${pct}%` }}
        />
      </span>
      <span className="text-[11px] tabular-nums font-medium text-[var(--color-text-muted)]">
        {pct}%
      </span>
    </span>
  );
}

export function PendingReviewList({ obligations }: { obligations: Obligation[] }) {
  if (obligations.length === 0) {
    return (
      <EmptyState
        size="compact"
        icon={FileSearch}
        title="Review queue is clear"
        description="All extracted clauses have been reviewed. New AI suggestions will appear here after contract upload."
        className="rounded-[var(--radius-md)] border-solid border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/40"
      />
    );
  }

  return (
    /* Wrapper with overflow handling for horizontal scroll on small screens */
    <div className="overflow-x-auto">
      <ul className="space-y-0 divide-y divide-[var(--color-border-subtle)] min-w-max">
        {obligations.map((obligation) => (
          <li key={obligation.id}>
            <Link
              to={`/obligations?highlight=${obligation.id}`}
              className="group flex items-center gap-4 rounded-[var(--radius-md)] px-2 py-3.5 -mx-2 transition-colors duration-150 hover:bg-[var(--color-surface-subtle)]"
            >
              {/* AI source rule */}
              <span
                aria-hidden="true"
                className="hidden sm:block w-0.5 self-stretch rounded-full bg-[var(--color-mauve)]/40 shrink-0"
              />

              {/* Icon */}
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-orange-subtle)] text-[var(--color-orange-text)] border border-[var(--color-orange)]/15">
                <FileSearch className="h-3.5 w-3.5" />
              </span>

              {/* Text */}
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate text-sm font-medium leading-5 text-[var(--color-text-primary)] group-hover:text-[var(--color-link)] transition-colors">
                  {obligation.title}
                </p>
                <div className="flex items-center gap-3 flex-wrap">
                  <ConfidenceBar value={obligation.confidence} />
                  {obligation.deadline && (
                    <span className="text-[11px] text-[var(--color-text-faint)]">
                      Due {new Date(obligation.deadline).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  )}
                </div>
              </div>

              {/* AI badge */}
              {obligation.aiGenerated && (
                <span className="hidden sm:flex items-center gap-1 shrink-0 text-[10px] font-medium text-[var(--color-ai)] bg-[var(--color-ai-bg)] border border-[var(--color-ai-border)] rounded-[var(--radius-xs)] px-1.5 py-0.5">
                  <Sparkles className="h-2.5 w-2.5" />
                  AI
                </span>
              )}

              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-faint)] group-hover:text-[var(--color-text-primary)] group-hover:translate-x-0.5 transition-transform duration-150" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
