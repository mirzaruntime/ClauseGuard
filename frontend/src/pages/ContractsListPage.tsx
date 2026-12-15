import { Link } from 'react-router-dom';
import {
  ArrowDownAZ,
  ArrowUpRight,
  ArrowUpZA,
  FileText,
  Filter,
  Plus,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { SearchInput } from '@/components/shared/SearchInput';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from '@/components/shared/ErrorState';
import { PaginationBar } from '@/components/shared/Pagination';
import { ContractStatusBadge } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { ContractCard } from '@/components/contracts/ContractCard';
import { ContractCardSkeleton } from '@/components/contracts/ContractCardSkeleton';
import { PageTransition, PageHeaderReveal, FadeUp } from '@/components/shared/Motion';
import { useContracts } from '@/hooks/useContracts';
import { formatDate, formatFileSize } from '@/lib/format';
import type { ContractStatus, ListContractsRequest } from '@/types/api';

const STATUS_OPTIONS: { value: ContractStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'uploaded', label: 'Uploaded' },
  { value: 'processing', label: 'Processing' },
  { value: 'analyzing', label: 'Analyzing' },
  { value: 'review', label: 'Awaiting review' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
];

const SORT_OPTIONS: { value: NonNullable<ListContractsRequest['sortBy']>; label: string }[] = [
  { value: 'createdAt', label: 'Sort: Date uploaded' },
  { value: 'updatedAt', label: 'Sort: Last updated' },
  { value: 'title', label: 'Sort: Contract title' },
  { value: 'status', label: 'Sort: Status' },
];

export function ContractsListPage() {
  const {
    data,
    isLoading,
    isError,
    isEmpty,
    error,
    errorCode,
    refetch,
    setPage,
    status,
    setStatus,
    search,
    setSearch,
    sortBy,
    setSortBy,
    sortOrder,
    setSortOrder,
  } = useContracts();

  const hasActiveFilters = Boolean(status) || Boolean(search);
  const activeStatusLabel = STATUS_OPTIONS.find((option) => option.value === status)?.label;

  const clearFilters = () => {
    setStatus(undefined);
    setSearch('');
  };

  const toggleSortOrder = () => {
    setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
  };

  return (
    <PageTransition className="font-geist-sans space-y-6 sm:space-y-7">
      <PageHeaderReveal>
        <PageHeader
          title="Contracts"
          description="Find agreements, follow processing status, and open extracted contract records."
          actions={
            <Button asChild variant="accent" className="w-full sm:w-auto">
              <Link to="/contracts/upload">
                <Plus className="h-4 w-4" />
                Upload contract
              </Link>
            </Button>
          }
        />
      </PageHeaderReveal>

      <FadeUp delay={0.05}>
        <Card>
          <CardContent className="space-y-4 p-4 sm:p-5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.25rem] xl:flex xl:items-center">
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Search contract titles..."
                className="min-w-0 w-full xl:max-w-sm xl:flex-1"
              />

              <Select
                value={status ?? 'all'}
                onValueChange={(value) => setStatus(value === 'all' ? undefined : (value as ContractStatus))}
              >
                <SelectTrigger
                  className={`min-w-0 w-full xl:w-44 ${
                    status ? 'border-[var(--color-focus)] bg-[var(--color-ai-bg)]/40' : ''
                  }`}
                  aria-label="Filter by contract status"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={sortBy ?? 'createdAt'}
                onValueChange={(value) => setSortBy(value as NonNullable<ListContractsRequest['sortBy']>)}
              >
                <SelectTrigger className="min-w-0 w-full xl:w-48" aria-label="Sort contracts">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SORT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={toggleSortOrder}
                className="h-11 w-11 sm:h-9 sm:w-9"
                aria-label={`Sort ${sortOrder === 'asc' ? 'ascending' : 'descending'}`}
                aria-pressed={sortOrder === 'asc'}
                title={`Sort order: ${sortOrder === 'asc' ? 'Ascending' : 'Descending'}`}
              >
                {sortOrder === 'asc' ? (
                  <ArrowDownAZ className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ArrowUpZA className="h-4 w-4" aria-hidden="true" />
                )}
              </Button>
            </div>

            {hasActiveFilters && (
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border-subtle)] pt-3">
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  Active filters
                </span>
                {search && (
                  <Badge tone="neutral" className="max-w-full rounded-md">
                    <span className="inline-block max-w-56 truncate" title={`Title: ${search}`}>
                      Title: {search}
                    </span>
                  </Badge>
                )}
                {status && <Badge tone="warning" className="rounded-md">{activeStatusLabel}</Badge>}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearFilters}
                  className="ml-auto h-8"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear filters
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </FadeUp>

      {isError && (
        <ErrorState
          message={error ?? 'Failed to load contracts'}
          isNetworkError={errorCode === null}
          onRetry={refetch}
        />
      )}

      {!isError && (
        <FadeUp delay={0.1}>
          <section aria-labelledby="contract-repository-title" className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2
                  id="contract-repository-title"
                  className="text-base font-semibold text-[var(--color-text-primary)]"
                >
                  Contract repository
                </h2>
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Browse uploaded documents and open a record for its extracted details.
                </p>
              </div>

              {isLoading ? (
                <Skeleton className="h-10 w-28" />
              ) : data ? (
                <div
                  aria-live="polite"
                  className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
                >
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {hasActiveFilters ? 'Matches' : 'Total contracts'}
                  </span>
                  <span className="text-base font-semibold tabular-nums text-[var(--color-text-primary)]">
                    {data.pagination.total}
                  </span>
                </div>
              ) : null}
            </div>

            {isLoading && data && (
              <p role="status" className="text-xs text-[var(--color-text-muted)]">
                Updating contract results…
              </p>
            )}

            {isLoading && !data && (
              <>
                <div className="hidden overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] divide-y divide-[var(--color-border-subtle)] xl:block" role="status" aria-label="Loading contracts">
                  {Array.from({ length: 5 }, (_, index) => <ContractCardSkeleton key={index} />)}
                </div>
                <div className="space-y-3 xl:hidden" role="status" aria-label="Loading contracts">
                  {Array.from({ length: 5 }, (_, index) => <ContractCardSkeleton key={index} />)}
                </div>
              </>
            )}

            {!isLoading && isEmpty && (
              <Card>
                <CardContent className="p-4 sm:p-6">
                  <EmptyState
                    size="default"
                    icon={FileText}
                    title={hasActiveFilters ? 'No contracts match these filters' : 'No contracts uploaded yet'}
                    description={
                      hasActiveFilters
                        ? 'Try another title or status, or clear the filters to see all contracts.'
                        : 'Upload a PDF to add it to your repository and begin contract processing.'
                    }
                    className="rounded-[var(--radius-lg)] border-solid border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/35"
                    action={
                      hasActiveFilters ? (
                        <Button variant="secondary" onClick={clearFilters}>
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          Clear all filters
                        </Button>
                      ) : (
                        <Button asChild variant="accent">
                          <Link to="/contracts/upload">
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            Upload contract
                          </Link>
                        </Button>
                      )
                    }
                  />
                </CardContent>
              </Card>
            )}

            {data && data.contracts.length > 0 && (
              <>
                <div className="hidden lg:block">
                  <Table>
                    <colgroup>
                      <col className="w-[38%]" />
                      <col className="w-[16%]" />
                      <col className="w-[16%]" />
                      <col className="w-[16%]" />
                      <col className="w-[14%]" />
                    </colgroup>
                    <TableHeader className="bg-[var(--color-surface-subtle)]">
                      <TableRow>
                        <TableHead className="min-w-0">Contract</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Obligations</TableHead>
                        <TableHead>Uploaded</TableHead>
                        <TableHead className="text-right">Open</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.contracts.map((contract) => (
                        <TableRow key={contract.id} className="group">
                          <TableCell className="py-4">
                            <div className="flex min-w-0 items-start gap-3">
                              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                                <FileText className="h-4 w-4" aria-hidden="true" />
                              </span>
                              <div className="min-w-0">
                                <Link
                                  to={`/contracts/${contract.id}`}
                                  className="block truncate text-sm font-semibold text-[var(--color-text-primary)] transition-colors hover:text-[var(--color-link)] focus-visible:rounded-sm"
                                  title={contract.title}
                                >
                                  {contract.title}
                                </Link>
                                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--color-text-muted)]">
                                  <span className="max-w-full truncate font-mono" title={contract.originalFileName}>
                                    {contract.originalFileName}
                                  </span>
                                  <span>{formatFileSize(contract.fileSize)}</span>
                                  {contract.pageCount !== undefined && <span>{contract.pageCount} pages</span>}
                                </p>
                                {contract.parties.length > 0 && (
                                  <p
                                    className="mt-1 max-w-[28rem] truncate text-xs text-[var(--color-text-faint)]"
                                    title={contract.parties.join(', ')}
                                  >
                                    {contract.parties.join(', ')}
                                  </p>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <ContractStatusBadge status={contract.status} />
                          </TableCell>
                          <TableCell>
                            <span className="font-medium tabular-nums text-[var(--color-text-primary)]">
                              {contract.obligationCount}
                            </span>
                            <span className="ml-1 text-xs text-[var(--color-text-muted)]">
                              {contract.obligationCount === 1 ? 'obligation' : 'obligations'}
                            </span>
                          </TableCell>
                          <TableCell className="text-xs text-[var(--color-text-muted)]">
                            <time dateTime={contract.createdAt}>{formatDate(contract.createdAt)}</time>
                          </TableCell>
                          <TableCell className="text-right">
                            <Link
                              to={`/contracts/${contract.id}`}
                              className="inline-flex h-8 items-center justify-center gap-1 rounded-[var(--radius-md)] px-2 text-xs font-medium text-[var(--color-link)] transition-colors hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text-primary)] focus-visible:rounded-[var(--radius-md)]"
                              aria-label={`Open ${contract.title}`}
                            >
                              Open
                              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Link>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div className="space-y-3 lg:hidden">
                  {data.contracts.map((contract) => (
                    <ContractCard key={contract.id} contract={contract} />
                  ))}
                </div>
              </>
            )}
          </section>
        </FadeUp>
      )}

      {!isError && !isLoading && data && data.contracts.length > 0 && (
        <PaginationBar pagination={data.pagination} onPageChange={setPage} />
      )}
    </PageTransition>
  );
}
