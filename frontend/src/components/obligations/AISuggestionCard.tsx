import { Calendar, Check, Clock, Pencil, X } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { SourceClauseViewer } from './SourceClauseViewer';
import { ConfidenceMeter } from './ConfidenceMeter';
import { formatDate } from '@/lib/format';
import type { Obligation } from '@/types/api';

/** One AI-generated obligation awaiting a human decision. */
export function AISuggestionCard({
  obligation,
  onConfirm,
  onReject,
  onEdit,
  isPending,
}: {
  obligation: Obligation;
  onConfirm: () => void;
  onReject: () => void;
  onEdit: () => void;
  isPending: boolean;
}) {
  return (
    <Card
      variant="ai"
      className="transition-colors duration-150 hover:border-[var(--color-border-strong)]"
    >
      <div className="space-y-4 p-4 sm:p-5">
        <div className="space-y-2">
          <h3 className="text-base font-semibold leading-snug text-[var(--color-text-primary)] sm:text-lg">
            {obligation.title}
          </h3>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--color-orange-text)]">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-orange)]" aria-hidden="true" />
              Needs review
            </span>
            <ConfidenceMeter confidence={obligation.confidence} />
          </div>

          <p className="text-sm leading-relaxed text-[var(--color-text)]">
            {obligation.description}
          </p>
        </div>

        <SourceClauseViewer clause={obligation.sourceClause} />

        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 text-xs text-[var(--color-text-muted)] sm:grid-cols-2">
            <span className="flex min-w-0 items-start gap-2">
              <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-text-faint)]" />
              <span>
                <span className="font-medium text-[var(--color-text-primary)]">Deadline</span>
                <span className="mx-1.5 text-[var(--color-text-faint)]" aria-hidden="true">·</span>
                {obligation.deadline ? formatDate(obligation.deadline) : 'Not specified'}
              </span>
            </span>
            <span className="flex min-w-0 items-start gap-2">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--color-text-faint)]" />
              <span>
                <span className="font-medium text-[var(--color-text-primary)]">Notice period</span>
                <span className="mx-1.5 text-[var(--color-text-faint)]" aria-hidden="true">·</span>
                {obligation.noticePeriod ?? 'None'}
              </span>
            </span>
          </div>

          {(obligation.aiExplanation || obligation.conditions.length > 0) && (
            <div className="space-y-3 border-t border-[var(--color-border)] pt-3">
              {obligation.aiExplanation && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-[var(--color-text-primary)]">AI rationale</p>
                  <p className="text-sm leading-relaxed text-[var(--color-text-muted)]">{obligation.aiExplanation}</p>
                </div>
              )}

              {obligation.conditions.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-[var(--color-text-primary)]">Trigger conditions</p>
                  <ul className="space-y-1 text-sm leading-relaxed text-[var(--color-text-muted)]">
                    {obligation.conditions.map((condition, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--color-text-faint)]" aria-hidden="true" />
                        <span>{condition}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)]/50 px-4 py-3 sm:flex-row sm:justify-between sm:px-5">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="accent" onClick={onConfirm} isLoading={isPending}>
            <Check className="h-3.5 w-3.5" />
            <span className="ml-1.5">Confirm</span>
          </Button>
          <Button size="sm" variant="secondary" onClick={onEdit} disabled={isPending}>
            <Pencil className="h-3.5 w-3.5" />
            <span className="ml-1.5">Edit</span>
          </Button>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={onReject}
          disabled={isPending}
          className="border-[var(--color-danger-border)] text-[var(--color-danger)] hover:border-[var(--color-danger)] hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger)] flex-shrink-0 ml-auto sm:ml-0"
        >
          <X className="h-3.5 w-3.5" />
          <span className="ml-1.5">Reject</span>
        </Button>
      </div>
    </Card>
  );
}
