import { Check, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ObligationStatusBadge } from '@/components/shared/StatusBadge';
import { DeadlineIndicator } from '@/components/shared/DeadlineIndicator';
import { ConfidenceMeter } from './ConfidenceMeter';
import { cn } from '@/lib/utils';
import type { Obligation } from '@/types/api';

/**
 * Display for a reviewed (non-potential) obligation. Actions are contextual
 * to the backend's actual allowed transitions for the current status.
 */
export function ObligationCard({
  obligation,
  onComplete,
  onReject,
  onRestore,
  isPending,
  showContractLink,
  contractTitle,
}: {
  obligation: Obligation;
  onComplete?: () => void;
  onReject?: () => void;
  onRestore?: () => void;
  isPending: boolean;
  showContractLink?: boolean;
  contractTitle?: string;
}) {
  const canComplete = obligation.status === 'confirmed' || obligation.status === 'overdue';
  const canReject = obligation.status === 'confirmed' || obligation.status === 'overdue';
  const canRestore = obligation.status === 'rejected';
  const isCompleted = obligation.status === 'completed';
  const isOverdue = obligation.status === 'overdue';
  const isConfirmed = obligation.status === 'confirmed';

  const cardBorderClass = isOverdue
    ? 'border-l-[3px] border-l-[var(--color-danger)] border-[var(--color-border)] bg-[var(--color-surface)]'
    : isCompleted
      ? 'border-[var(--color-border)] bg-[var(--color-surface-subtle)]/50 opacity-80 hover:opacity-100 transition-opacity'
      : isConfirmed
        ? 'border-l-[3px] border-l-[var(--color-success)] border-[var(--color-border)] bg-[var(--color-surface)]'
        : 'border-[var(--color-border)] bg-[var(--color-surface)]';

  return (
    <Card
      className={cn(
        cardBorderClass,
        'shadow-[var(--shadow-xs)] transition-colors duration-150 hover:border-[var(--color-border-strong)]',
      )}
    >
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 space-y-2">
            {showContractLink && contractTitle && (
              <p className="truncate text-xs font-medium text-[var(--color-text-muted)]">
                {contractTitle}
              </p>
            )}
            <h4
              className={cn(
                'text-base font-semibold leading-snug text-[var(--color-text-primary)] sm:text-lg',
                isCompleted
                  ? 'text-[var(--color-text-muted)] line-through decoration-[var(--color-border-strong)]'
                  : '',
              )}
            >
              {obligation.title}
            </h4>
          </div>
          <div className="shrink-0 self-start">
            <ObligationStatusBadge status={obligation.status} />
          </div>
        </div>

        <p className="text-sm leading-relaxed text-[var(--color-text-muted)]">
          {obligation.description}
        </p>

        <div className="flex flex-col gap-3 border-t border-[var(--color-border)] pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-xs font-medium text-[var(--color-text-primary)]">Deadline</span>
            <DeadlineIndicator deadline={obligation.deadline} status={obligation.status} className="text-sm" />
          </div>
          {obligation.aiGenerated && <ConfidenceMeter confidence={obligation.confidence} />}
        </div>
      </div>

      {(canComplete || canReject || canRestore) && (
        <div className="flex flex-col gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)]/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            {canComplete && onComplete && (
              <Button size="sm" variant="primary" onClick={onComplete} isLoading={isPending}>
                <Check className="h-3.5 w-3.5" />
                <span className="hidden sm:inline ml-1.5">Complete</span>
              </Button>
            )}
            {canRestore && onRestore && (
              <Button size="sm" variant="secondary" onClick={onRestore} isLoading={isPending}>
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline ml-1.5">Restore</span>
              </Button>
            )}
          </div>

          {canReject && onReject && (
            <Button
              size="sm"
              variant="ghost"
              onClick={onReject}
              disabled={isPending}
              className="text-[var(--color-danger)] hover:bg-[var(--color-danger-bg)] sm:ml-auto"
            >
              <X className="h-3.5 w-3.5" />
              <span className="hidden sm:inline ml-1">Reject</span>
            </Button>
          )}

          {isCompleted && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--color-success)] ml-auto font-semibold">
              <CheckCircle2 className="h-4 w-4" />
              <span className="hidden sm:inline">Completed</span>
            </span>
          )}
        </div>
      )}
    </Card>
  );
}
