import { Skeleton } from '@/components/ui/Skeleton';

export function ContractCardSkeleton() {
  return (
    <div className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 xl:grid xl:grid-cols-[minmax(0,1fr)_10rem_8rem_9rem_5rem] xl:items-center xl:gap-4 xl:rounded-none xl:border-0 xl:py-4">
      <div className="flex min-w-0 items-start gap-3">
        <Skeleton className="h-9 w-9 shrink-0 rounded-[var(--radius-md)]" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-4 w-2/5" />
          <Skeleton className="h-3 w-1/3" />
          <Skeleton className="h-3 w-1/4" />
        </div>
        <Skeleton className="h-4 w-4 shrink-0 xl:hidden" />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pl-12 xl:hidden">
        <Skeleton className="h-6 w-28 rounded-full" />
        <Skeleton className="h-4 w-36" />
      </div>

      <Skeleton className="hidden h-6 w-28 rounded-full xl:block" />
      <Skeleton className="hidden h-4 w-20 xl:block" />
      <Skeleton className="hidden h-4 w-20 xl:block" />
      <Skeleton className="hidden h-8 w-16 xl:block" />
    </div>
  );
}
