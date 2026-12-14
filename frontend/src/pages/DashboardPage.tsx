import { Link } from 'react-router-dom';
import {
  FileText, ListChecks, FileSearch, AlarmClock,
  ArrowRight, BellRing, ChevronRight,
} from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { ErrorState } from '@/components/shared/ErrorState';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { StatCard } from '@/components/dashboard/StatCard';
import { StatCardSkeleton } from '@/components/dashboard/StatCardSkeleton';
import { ObligationDistributionChart } from '@/components/dashboard/ObligationDistributionChart';
import { RecentContractsList } from '@/components/dashboard/RecentContractsList';
import { PendingReviewList } from '@/components/dashboard/PendingReviewList';
import { UpcomingRemindersList } from '@/components/dashboard/UpcomingRemindersList';
import { DeadlineIndicator } from '@/components/shared/DeadlineIndicator';
import { EmptyState } from '@/components/shared/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { PageTransition, PageHeaderReveal, FadeUp, StaggerContainer, StaggerItem } from '@/components/shared/Motion';
import { useDashboardData } from '@/hooks/useDashboardData';
import { useAuthStore } from '@/store/auth.store';

export function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const { data, isLoading, isError, error, errorCode, refetch } = useDashboardData();

  const firstName = user?.name.split(' ')[0] ?? '';
  const pendingCount = data?.stats.potential ?? 0;

  return (
    <PageTransition className="space-y-6 sm:space-y-7">
      {/* A. Page header */}
      <PageHeaderReveal>
        <PageHeader
          title={`Welcome back${firstName ? `, ${firstName}` : ''}`}
          description="Contract intelligence — obligations, review backlog, and approaching deadlines."
        />
      </PageHeaderReveal>

      {isError && (
        <ErrorState
          message={error ?? 'Failed to load dashboard data'}
          isNetworkError={errorCode === null}
          onRetry={refetch}
        />
      )}

      {!isError && (
        <>
          {/* B. Human review alert */}
          {data && pendingCount > 0 && (
            <FadeUp delay={0.06}>
              <div className="relative overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-mauve)]/30 bg-[var(--color-ai-bg)] px-5 py-4 shadow-[var(--shadow-xs)]">
                {/* Left accent rule */}
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-[3px] rounded-l-[var(--radius-lg)] bg-[var(--color-mauve)]"
                />
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-orange-subtle)] text-[var(--color-orange-text)] border border-[var(--color-orange)]/15">
                      <FileSearch className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                        {pendingCount} obligation{pendingCount === 1 ? '' : 's'} awaiting human review
                      </h3>
                      <p className="text-xs text-[var(--color-text-muted)] mt-0.5 leading-5">
                        Verify AI extractions before they become binding tracked milestones.
                      </p>
                    </div>
                  </div>
                  <Button asChild size="sm" variant="secondary" className="shrink-0 self-start sm:self-center">
                    <Link to="/obligations?status=potential">
                      Open review queue
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>
              </div>
            </FadeUp>
          )}

          {/* C. KPI cards */}
          <StaggerContainer
            staggerDelay={0.05}
            delayChildren={0.08}
            className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
          >
            {isLoading || !data ? (
              <>
                <StaggerItem><StatCardSkeleton /></StaggerItem>
                <StaggerItem><StatCardSkeleton /></StaggerItem>
                <StaggerItem><StatCardSkeleton /></StaggerItem>
                <StaggerItem><StatCardSkeleton /></StaggerItem>
              </>
            ) : (
              <>
                <StaggerItem>
                  <StatCard label="Contracts" value={data.contractsTotal} icon={FileText} />
                </StaggerItem>
                <StaggerItem>
                  <StatCard
                    label="Pending review"
                    value={data.stats.potential ?? 0}
                    icon={FileSearch}
                    tone="warning"
                    hint="AI suggestions awaiting decision"
                  />
                </StaggerItem>
                <StaggerItem>
                  <StatCard
                    label="Active obligations"
                    value={data.stats.confirmed ?? 0}
                    icon={ListChecks}
                    tone="success"
                    hint="Binding confirmed commitments"
                  />
                </StaggerItem>
                <StaggerItem>
                  <StatCard
                    label="Overdue deadlines"
                    value={data.stats.overdue ?? 0}
                    icon={AlarmClock}
                    tone={data.stats.overdue ? 'danger' : 'neutral'}
                    hint={data.stats.overdue ? 'Immediate attention needed' : 'All obligations on schedule'}
                  />
                </StaggerItem>
              </>
            )}
          </StaggerContainer>

          {/* D + E. Main layout: 2-col left workspaces, 1-col right panel (lg+) */}
          <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-3">

            {/* Left: Review queue + Recent contracts */}
            <div className="lg:col-span-2 space-y-5 sm:space-y-6">

              {/* D. Review queue — primary dashboard focus */}
              <FadeUp delay={0.14}>
                <Card variant="glass" className="glass-deep">
                  <CardHeader className="flex flex-row items-start justify-between pb-4">
                    <div className="space-y-0.5">
                      <CardTitle className="text-sm font-semibold text-[var(--color-text-primary)]">
                        Review queue
                      </CardTitle>
                      <p className="text-xs leading-5 text-[var(--color-text-muted)]">
                        AI-identified clauses requiring a human decision
                      </p>
                    </div>
                    <Link
                      to="/obligations?status=potential"
                      className="flex items-center gap-1 text-xs font-medium text-[var(--color-link)] hover:text-[var(--color-text-primary)] transition-colors shrink-0"
                    >
                      <span className="hidden sm:inline">View all</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </CardHeader>
                  <CardContent className="px-5 pb-5 pt-0">
                    {isLoading || !data ? (
                      <div className="space-y-3">
                        <Skeleton className="h-12 w-full rounded-[var(--radius-md)]" />
                        <Skeleton className="h-12 w-full rounded-[var(--radius-md)]" />
                        <Skeleton className="h-12 w-full rounded-[var(--radius-md)]" />
                      </div>
                    ) : (
                      <PendingReviewList obligations={data.pendingReview} />
                    )}
                  </CardContent>
                </Card>
              </FadeUp>

              {/* E. Recent contracts */}
              <FadeUp delay={0.20}>
                <Card variant="glass" className="glass-deep">
                  <CardHeader className="flex flex-row items-start justify-between pb-4">
                    <div className="space-y-0.5">
                      <CardTitle className="text-sm font-semibold text-[var(--color-text-primary)]">
                        Recent contracts
                      </CardTitle>
                      <p className="text-xs leading-5 text-[var(--color-text-muted)]">
                        Latest documents added to the repository
                      </p>
                    </div>
                    <Link
                      to="/contracts"
                      className="flex items-center gap-1 text-xs font-medium text-[var(--color-link)] hover:text-[var(--color-text-primary)] transition-colors shrink-0"
                    >
                      <span className="hidden sm:inline">All contracts</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </CardHeader>
                  <CardContent className="px-5 pb-5 pt-0">
                    {isLoading || !data ? (
                      <div className="space-y-3">
                        <Skeleton className="h-12 w-full rounded-[var(--radius-md)]" />
                        <Skeleton className="h-12 w-full rounded-[var(--radius-md)]" />
                        <Skeleton className="h-12 w-full rounded-[var(--radius-md)]" />
                      </div>
                    ) : (
                      <RecentContractsList contracts={data.recentContracts} />
                    )}
                  </CardContent>
                </Card>
              </FadeUp>
            </div>

            {/* Right: Deadlines, Obligation health, Reminders (visible on lg+) */}
            <div className="space-y-5 sm:space-y-6 lg:block hidden">

              {/* E. Approaching deadlines */}
              <FadeUp delay={0.16}>
                <Card variant="glass" className="glass-secondary">
                  <CardHeader className="flex flex-row items-center justify-between pb-4">
                    <CardTitle className="text-sm font-semibold text-[var(--color-text-primary)]">
                      Approaching deadlines
                    </CardTitle>
                    <Link
                      to="/obligations"
                      className="flex items-center gap-1 text-xs font-medium text-[var(--color-link)] hover:text-[var(--color-text-primary)] transition-colors"
                    >
                      All
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </CardHeader>
                  <CardContent className="px-5 pb-5 pt-0">
                    {isLoading || !data ? (
                      <div className="space-y-3">
                        <Skeleton className="h-11 w-full rounded-[var(--radius-md)]" />
                        <Skeleton className="h-11 w-full rounded-[var(--radius-md)]" />
                        <Skeleton className="h-11 w-full rounded-[var(--radius-md)]" />
                      </div>
                    ) : data.upcomingDeadlines.length === 0 ? (
                      <EmptyState
                        size="compact"
                        icon={AlarmClock}
                        title="No approaching deadlines"
                        description="All active obligations have comfortable lead times."
                        className="rounded-[var(--radius-md)] border-solid border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/40"
                      />
                    ) : (
                      <ul className="divide-y divide-[var(--color-border-subtle)]">
                        {data.upcomingDeadlines.map((obligation) => (
                          <li key={obligation.id} className="flex flex-col gap-1.5 py-3">
                            <span
                              className="truncate text-sm font-medium leading-5 text-[var(--color-text-primary)]"
                              title={obligation.title}
                            >
                              {obligation.title}
                            </span>
                            <DeadlineIndicator deadline={obligation.deadline} status={obligation.status} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </FadeUp>

              {/* E. Obligation health */}
              <FadeUp delay={0.22}>
                <Card variant="glass" className="glass-deep">
                  <CardHeader className="flex flex-row items-center justify-between pb-4">
                    <CardTitle className="text-sm font-semibold text-[var(--color-text-primary)]">
                      Obligation health
                    </CardTitle>
                    <Link
                      to="/obligations"
                      className="flex items-center gap-1 text-xs font-medium text-[var(--color-link)] hover:text-[var(--color-text-primary)] transition-colors"
                    >
                      Details
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </CardHeader>
                  <CardContent className="px-5 pb-5 pt-0">
                    {isLoading || !data ? (
                      <Skeleton className="h-44 w-full rounded-[var(--radius-md)]" />
                    ) : (
                      <ObligationDistributionChart stats={data.stats} />
                    )}
                  </CardContent>
                </Card>
              </FadeUp>

              {/* E. Upcoming reminders */}
              <FadeUp delay={0.26}>
                <Card variant="glass" className="glass-secondary">
                  <CardHeader className="flex flex-row items-center justify-between pb-4">
                    <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text-primary)]">
                      <BellRing className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                      Upcoming reminders
                    </CardTitle>
                    <Link
                      to="/reminders"
                      className="flex items-center gap-1 text-xs font-medium text-[var(--color-link)] hover:text-[var(--color-text-primary)] transition-colors"
                    >
                      Manage
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </CardHeader>
                  <CardContent className="px-5 pb-5 pt-0">
                    {isLoading || !data ? (
                      <div className="space-y-3">
                        <Skeleton className="h-11 w-full rounded-[var(--radius-md)]" />
                        <Skeleton className="h-11 w-full rounded-[var(--radius-md)]" />
                      </div>
                    ) : (
                      <UpcomingRemindersList reminders={data.upcomingReminders} />
                    )}
                  </CardContent>
                </Card>
              </FadeUp>
            </div>
          </div>
        </>
      )}
    </PageTransition>
  );
}
