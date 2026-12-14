export function SourceClauseViewer({ clause }: { clause: string | null }) {
  if (!clause) {
    return <p className="text-sm leading-relaxed text-[var(--color-text-muted)]">No source clause captured from document text.</p>;
  }

  return (
    <section className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/70 p-4 sm:p-5">
      <h4 className="mb-2 text-xs font-medium text-[var(--color-text-muted)]">Source clause</h4>
      <blockquote className="max-w-prose whitespace-pre-wrap break-words border-l-2 border-[var(--color-orange)] pl-3 text-sm leading-relaxed text-[var(--color-text-primary)]">
        {clause}
      </blockquote>
    </section>
  );
}
