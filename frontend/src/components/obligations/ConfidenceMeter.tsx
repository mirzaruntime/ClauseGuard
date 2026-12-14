import { cn } from '@/lib/utils';
import { formatConfidence } from '@/lib/format';

export function ConfidenceMeter({ confidence }: { confidence: number | null }) {
  if (confidence === null) return null;
  const percent = Math.round(confidence * 100);

  return (
    <div
      className="flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 select-none"
      title={`AI Confidence Score: ${percent}%`}
    >
      <span className="shrink-0 text-base font-bold tabular-nums leading-none text-[var(--color-ai)]">
        {formatConfidence(confidence)}
      </span>
      <div className="h-1 w-12 shrink-0 overflow-hidden rounded-full bg-[var(--color-surface-subtle)]">
        <div
          className={cn('h-full rounded-full bg-[var(--color-ai)] transition-[width] duration-300')}
          style={{ width: `${percent}%` }}
        />
      </div>
      <span className="min-w-0 text-[10px] leading-tight text-[var(--color-text-muted)]">AI confidence</span>
    </div>
  );
}
