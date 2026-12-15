import { Link } from 'react-router-dom';
import { ArrowUpRight, CalendarDays, FileText, ListChecks } from 'lucide-react';
import { ContractStatusBadge } from '@/components/shared/StatusBadge';
import { Card } from '@/components/ui/Card';
import { formatDate, formatFileSize } from '@/lib/format';
import type { Contract } from '@/types/api';

export function ContractCard({ contract }: { contract: Contract }) {
  const needsReview = contract.status === 'review';

  return (
    <Card
      className={`p-0 ${
        needsReview ? 'border-l-[3px] border-l-[var(--color-mauve)]' : ''
      }`}
    >
      <Link
        to={`/contracts/${contract.id}`}
        className="group flex flex-col gap-4 rounded-[var(--radius-lg)] p-4 transition-colors duration-150 hover:bg-[var(--color-surface-subtle)]"
      >
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
            <FileText className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 break-words text-sm font-semibold text-[var(--color-text-primary)] transition-colors group-hover:text-[var(--color-link)]">
              {contract.title}
            </p>
            <p className="mt-1 break-all line-clamp-2 text-xs text-[var(--color-text-muted)]" title={contract.originalFileName}>
              {contract.originalFileName}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--color-text-faint)]">
              <span>{formatFileSize(contract.fileSize)}</span>
              {contract.pageCount !== undefined && <span>{contract.pageCount} pages</span>}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--color-link)]">
            <span className="hidden sm:inline">Open contract</span>
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>

        {contract.parties.length > 0 && (
          <p className="line-clamp-2 break-words text-xs text-[var(--color-text-muted)]" title={contract.parties.join(', ')}>
            <span className="font-medium text-[var(--color-text-faint)]">Parties</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            {contract.parties.join(', ')}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border-subtle)] pt-3">
          <ContractStatusBadge status={contract.status} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[var(--color-text-primary)]">
              <ListChecks className="h-3.5 w-3.5 text-[var(--color-text-faint)]" aria-hidden="true" />
              <span className="font-medium tabular-nums">{contract.obligationCount}</span>
              <span className="text-[var(--color-text-muted)]">
                {contract.obligationCount === 1 ? 'obligation' : 'obligations'}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[var(--color-text-muted)]">
              <CalendarDays className="h-3.5 w-3.5 text-[var(--color-text-faint)]" aria-hidden="true" />
              <time dateTime={contract.createdAt}>{formatDate(contract.createdAt)}</time>
            </span>
          </div>
        </div>
      </Link>
    </Card>
  );
}
