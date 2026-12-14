import { Link } from 'react-router-dom';
import { FileText, ArrowRight } from 'lucide-react';
import { ContractStatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState } from '@/components/shared/EmptyState';
import { formatRelative } from '@/lib/format';
import type { Contract } from '@/types/api';

export function RecentContractsList({ contracts }: { contracts: Contract[] }) {
  if (contracts.length === 0) {
    return (
      <EmptyState
        size="compact"
        icon={FileText}
        title="No contracts uploaded"
        description="Your recently uploaded and analyzed contracts will appear here."
      />
    );
  }

  return (
    /* Wrapper with overflow handling for horizontal scroll on small screens */
    <div className="overflow-x-auto">
      <ul className="divide-y divide-[var(--color-border-subtle)] min-w-max">
        {contracts.map((contract) => (
          <li key={contract.id}>
            <Link
              to={`/contracts/${contract.id}`}
              className="group flex items-center gap-4 rounded-[var(--radius-md)] px-2 py-3.5 -mx-2 transition-colors duration-150 hover:bg-[var(--color-surface-subtle)]"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)] border border-[var(--color-border)] group-hover:border-[var(--color-border-strong)] transition-colors">
                <FileText className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate text-sm font-medium leading-5 text-[var(--color-text-primary)] group-hover:text-[var(--color-link)] transition-colors">
                  {contract.title}
                </p>
                <p className="text-[11px] text-[var(--color-text-faint)]">
                  {formatRelative(contract.createdAt)}
                  {contract.status !== 'failed' && contract.status !== 'uploaded' && (
                    <span className="text-[var(--color-text-muted)]">
                      {' '}· {contract.obligationCount} obligation{contract.obligationCount === 1 ? '' : 's'}
                    </span>
                  )}
                </p>
              </div>
              <div className="shrink-0">
                <ContractStatusBadge status={contract.status} />
              </div>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-faint)] group-hover:text-[var(--color-text-primary)] group-hover:translate-x-0.5 transition-transform duration-150" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}