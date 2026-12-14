import { useCallback, useRef, useState, type DragEvent } from 'react';
import { UploadCloud, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';

export function FileDropzone({
  onFileSelected,
  disabled,
}: {
  onFileSelected: (file: File) => void;
  disabled?: boolean;
}) {
  const [isDragActive, setIsDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      const file = files?.[0];
      if (!file) return;
      onFileSelected(file);
    },
    [onFileSelected],
  );

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragActive(false);
    if (disabled) return;
    handleFiles(event.dataTransfer.files);
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setIsDragActive(true);
      }}
      onDragLeave={() => setIsDragActive(false)}
      onDrop={handleDrop}
      className={cn(
        'group relative flex cursor-pointer flex-col items-center justify-center gap-4 rounded-[var(--radius-xl)] border border-dashed px-5 py-10 text-center transition-colors duration-150 sm:py-12',
        'focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]/25',
        isDragActive
          ? 'border-[var(--color-focus)] bg-[var(--color-ai-bg)]/55'
          : 'border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)]/45 hover:border-[var(--color-focus)] hover:bg-[var(--color-surface-subtle)]',
        disabled && 'cursor-not-allowed opacity-60 hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-subtle)]',
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => handleFiles(e.target.files)}
        aria-label="Choose a PDF contract to upload"
      />
      <span className="flex h-12 w-12 items-center justify-center rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]">
        {isDragActive ? (
          <FileText className="h-5 w-5 text-[var(--color-link)]" />
        ) : (
          <UploadCloud className="h-5 w-5" />
        )}
      </span>
      <div className="space-y-1">
        <p className="text-sm font-semibold text-[var(--color-text-primary)]">
          {isDragActive ? 'Drop your PDF here' : 'Drag and drop a PDF contract'}
        </p>
        <p className="text-xs text-[var(--color-text-muted)]">
          PDF only · Up to 10 MB
        </p>
      </div>
      <span className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--color-control-border)] bg-[var(--color-surface)] px-3 text-xs font-medium text-[var(--color-text-primary)] transition-colors group-hover:border-[var(--color-focus)]">
        Browse files
      </span>
    </div>
  );
}
