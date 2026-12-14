import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import type { ObligationStats } from '@/types/api';

// Use CSS-var-resolved values for recharts (canvas-based, can't read CSS vars directly)
// These are toned-down versions of the semantic palette that fit the plum design system
const COLORS: Record<string, string> = {
  potential: '#C49A45',  // warning, toned for canvas
  confirmed: '#22A06B',  // success
  rejected:  '#C84654',  // danger
  completed: '#716773',  // muted neutral
  overdue:   '#E36D78',  // danger-light
};

const LABELS: Record<string, string> = {
  potential: 'Needs review',
  confirmed: 'Confirmed',
  rejected:  'Rejected',
  completed: 'Completed',
  overdue:   'Overdue',
};

export function ObligationDistributionChart({ stats }: { stats: ObligationStats }) {
  const data = Object.entries(stats)
    .filter(([, count]) => (count ?? 0) > 0)
    .map(([status, count]) => ({ name: LABELS[status] ?? status, status, value: count ?? 0 }));

  const total = data.reduce((sum, d) => sum + d.value, 0);

  if (total === 0) {
    return (
      <div className="flex h-48 flex-col items-center justify-center text-xs text-[var(--color-text-faint)]">
        <span>No obligations recorded yet</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center w-full">
      {/* Donut chart */}
      <div className="relative h-44 w-full max-w-[200px] flex items-center justify-center">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius={48}
              outerRadius={70}
              paddingAngle={2}
              stroke="none"
            >
              {data.map((entry) => (
                <Cell key={entry.status} fill={COLORS[entry.status] ?? '#887D89'} />
              ))}
            </Pie>
            <Tooltip
              formatter={(value, name) => [`${value}`, `${name}`]}
              contentStyle={{
                borderRadius: 8,
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--glass-floating)',
                color: 'var(--color-text-primary)',
                boxShadow: 'var(--shadow-sm)',
                backdropFilter: 'blur(14px) saturate(130%)',
                WebkitBackdropFilter: 'blur(14px) saturate(130%)',
                fontSize: 12,
                padding: '6px 10px',
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        {/* Center label */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-semibold tabular-nums leading-none text-[var(--color-text-primary)]">
            {total}
          </span>
          <span className="mt-1 text-[10px] font-medium text-[var(--color-text-faint)]">
            total
          </span>
        </div>
      </div>

      {/* Legend */}
      <ul className="mt-3 w-full grid grid-cols-2 gap-x-3 gap-y-2 pt-3 border-t border-[var(--color-border-subtle)]">
        {data.map((entry) => (
          <li key={entry.status} className="flex items-center gap-2 text-xs min-w-0">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: COLORS[entry.status] ?? '#887D89' }}
              aria-hidden="true"
            />
            <span className="truncate text-[var(--color-text-muted)] text-[11px]" title={entry.name}>
              {entry.name}
            </span>
            <span className="ml-auto font-semibold tabular-nums text-[var(--color-text-primary)] text-xs pl-1">
              {entry.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
