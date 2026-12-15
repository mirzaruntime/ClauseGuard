import { NavLink, Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { Logo } from './Logo';
import { NAV_ITEMS } from './navItems';
import { cn } from '@/lib/utils';

export function Sidebar() {
  return (
    <aside className="sidebar-surface hidden w-[4.5rem] shrink-0 flex-col border-r border-[var(--color-border)] md:flex xl:w-64 select-none z-20">
      {/* Logo */}
      <div className="flex h-14 items-center justify-center px-2 border-b border-[var(--color-border)] xl:justify-start xl:px-5">
        <Link to="/dashboard" className="transition-opacity hover:opacity-80 xl:hidden">
          <Logo iconOnly />
        </Link>
        <Link to="/dashboard" className="hidden transition-opacity hover:opacity-80 xl:block">
          <Logo />
        </Link>
      </div>

      {/* Navigation */}
      <div className="hidden px-3 pt-4 pb-1 xl:block">
        <p className="px-3 text-[11px] font-medium tracking-wide text-[var(--color-text-faint)]">
          Workspace
        </p>
      </div>
      <nav className="flex-1 space-y-0.5 px-3 pb-2" aria-label="Primary">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            aria-label={label}
            className={({ isActive }) =>
              cn(
                'group relative flex items-center justify-center gap-3 rounded-[var(--radius-md)] border border-transparent px-3 py-2 text-sm font-medium transition-colors duration-150 xl:justify-start',
                isActive
                  ? 'border-[var(--color-nav-active-border)] bg-[var(--color-nav-active)] text-[var(--color-text-primary)]'
                  : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text-primary)]',
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0 transition-colors',
                    isActive ? 'text-[var(--color-mauve)]' : 'text-[var(--color-text-faint)] group-hover:text-[var(--color-text-muted)]',
                  )}
                />
                <span className="hidden truncate xl:inline">{label}</span>
                {isActive && (
                  <span className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-[var(--color-mauve)]" />
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Legal notice */}
      <div className="hidden border-t border-[var(--color-border)] p-3 xl:block">
        <div className="rounded-[var(--radius-md)] bg-[var(--color-surface-subtle)] p-2.5 border border-[var(--color-border)]">
          <div className="flex items-start gap-2">
            <ShieldAlert className="h-3.5 w-3.5 text-[var(--color-text-faint)] shrink-0 mt-px" />
            <p className="text-[11px] leading-relaxed text-[var(--color-text-muted)]">
              <span className="font-semibold text-[var(--color-text-primary)]">Legal notice:</span>{' '}
              AI assistance supports review; human approval is required for binding obligations.
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
