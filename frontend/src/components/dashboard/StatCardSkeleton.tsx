import { Skeleton } from '@/components/ui/Skeleton';

export function StatCardSkeleton() {
  return (
    <div className="glass-panel glass-metric flex h-full min-h-[120px] sm:min-h-[148px] flex-col gap-4 rounded-[var(--radius-xl)] border border-[var(--glass-border)] p-4 sm:p-5">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-7 w-7 rounded-[var(--radius-sm)]" />
      </div>
      <div>
        <Skeleton className="h-6 w-12" />
        <Skeleton className="mt-2 h-3 w-24" />
      </div>
    </div>
  );
}
