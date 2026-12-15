import * as React from 'react';
import { Slot, Slottable } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Enterprise button component adapted from curated Uiverse interactions:
 * - Premium mauve and charcoal visual system
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-md)] text-sm font-medium transition-all duration-150 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50 disabled:active:scale-100 select-none cursor-pointer [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:transition-transform [&_svg]:duration-150',
  {
    variants: {
      variant: {
        primary:
          'bg-[var(--color-orange-action)] text-[var(--color-action-foreground)] hover:bg-[var(--color-orange-light)] active:bg-[var(--color-deep-plum)] active:text-[var(--color-soft-white)] shadow-[var(--shadow-sm)]',
        accent:
          'bg-[var(--color-orange-action)] text-[var(--color-action-foreground)] hover:bg-[var(--color-orange-light)] active:bg-[var(--color-deep-plum)] active:text-[var(--color-soft-white)] shadow-[var(--shadow-sm)]',
        secondary:
          'bg-[var(--color-surface)] text-[var(--color-text-primary)] border border-[var(--color-control-border)] hover:bg-[var(--color-surface-subtle)] hover:border-[var(--color-mauve)] shadow-[var(--shadow-xs)]',
        glass:
          'glass-control text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] hover:border-[var(--color-mauve)]',
        ghost:
          'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] active:bg-[var(--color-border-subtle)]',
        outline:
          'border border-[var(--color-control-border)] bg-transparent text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)] hover:border-[var(--color-mauve)]',
        danger:
          'bg-[var(--color-danger)] text-[var(--color-danger-foreground)] hover:brightness-95 shadow-[var(--shadow-xs)]',
        link:
          'text-[var(--color-link)] underline-offset-4 hover:underline p-0 h-auto active:scale-100',
      },
      size: {
        sm: 'h-11 px-2.5 text-xs font-medium gap-1.5 sm:h-8 [&_svg]:size-3.5',
        md: 'h-11 px-3.5 text-sm font-medium sm:h-9',
        lg: 'h-12 px-5 text-sm font-medium gap-2.5 sm:h-10',
        xl: 'h-12 px-6 text-base font-semibold gap-2.5',
        icon: 'h-11 w-11 p-0 sm:h-9 sm:w-9',
        'icon-sm': 'h-10 w-10 p-0 sm:h-8 sm:w-8 [&_svg]:size-3.5',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, isLoading, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        {...props}
      >
        {isLoading && <Loader2 className="animate-spin" aria-hidden="true" />}
        <Slottable>{children}</Slottable>
      </Comp>
    );
  },
);
Button.displayName = 'Button';
