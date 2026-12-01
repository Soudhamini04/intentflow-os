import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { CommandCenter } from "@/components/dashboard/command-center";
import { MetricsGrid } from "@/components/dashboard/metrics-grid";
import { OverdueTable } from "@/components/dashboard/overdue-table";
import { ProjectProgress } from "@/components/dashboard/project-progress";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { TeamWorkload } from "@/components/dashboard/team-workload";
import { demoActivityFeed } from "@/lib/demo-data";
import { getWorkspaceData } from "@/lib/data/workspace";
import { getWorkspaceMetrics } from "@/lib/metrics";
import { getRequestTimeContext } from "@/lib/server-date";

export const metadata: Metadata = {
  title: "Overview",
  description:
    "Intent-native project management overview for the SpectoV SNH'26 workspace.",
};

async function WorkspaceStatusBadge() {
  const { isPersisted } = await getWorkspaceData();

  return (
    <div className="flex items-center gap-2 rounded-[4px] border border-line bg-surface px-3 py-1.5 text-[12px] text-muted">
      <span
        className={`size-2 rounded-full ${
          isPersisted ? "bg-success" : "bg-accent animate-pulse"
        }`}
      />
      <span className="text-[11px]">
        {isPersisted
          ? "Persisted Database Active"
          : "SpectoV Workspace · Demo Mode"}
      </span>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-6 animate-pulse">
      {/* Central Intent Command Input Skeleton */}
      <div className="h-12 rounded-[6px] border border-line bg-surface" />

      {/* KPI Metrics Skeleton */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-24 rounded-[6px] border border-line bg-surface p-4"
          />
        ))}
      </div>

      {/* Main Grid Skeleton */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-7">
          <div className="h-64 rounded-[6px] border border-line bg-surface" />
          <div className="h-64 rounded-[6px] border border-line bg-surface" />
        </div>
        <div className="flex flex-col gap-6 lg:col-span-5">
          <div className="h-64 rounded-[6px] border border-line bg-surface" />
          <div className="h-64 rounded-[6px] border border-line bg-surface" />
        </div>
      </div>
    </div>
  );
}

async function OverviewContent() {
  // Safe request-time execution guarded by connection()
  const { referenceDate, nowTimestamp } = await getRequestTimeContext();
  const { projects, tasks, members, error } = await getWorkspaceData();

  const metrics = getWorkspaceMetrics(tasks, projects, members, referenceDate);

  return (
    <div className="flex flex-col gap-6">
      {/* Prominent Database Error State if Query Failed */}
      {error && (
        <div className="flex items-start gap-3 rounded-[6px] border border-error/30 bg-error/10 p-4 text-[13px] text-error">
          <AlertCircle className="size-5 shrink-0 mt-0.5" />
          <div>
            <strong className="block font-medium">Database Query Error</strong>
            <p className="mt-0.5 text-[12px] text-error/90">{error}</p>
          </div>
        </div>
      )}

      {/* Central Intent Command Input */}
      <CommandCenter />

      {/* KPI Metrics */}
      <MetricsGrid metrics={metrics} />

      {/* Main Grid: Overdue & Projects on Left, Workload & Activity on Right */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-7">
          <OverdueTable
            tasks={tasks}
            projects={projects}
            members={members}
            referenceDate={referenceDate}
          />
          <ProjectProgress
            projects={projects}
            tasks={tasks}
            members={members}
            referenceDate={referenceDate}
          />
        </div>
        <div className="flex flex-col gap-6 lg:col-span-5">
          <TeamWorkload
            members={members}
            tasks={tasks}
            referenceDate={referenceDate}
          />
          <RecentActivity
            feed={demoActivityFeed}
            members={members}
            nowTimestamp={nowTimestamp}
          />
        </div>
      </div>
    </div>
  );
}

export default function OverviewPage() {
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Workspace Header - Static Shell */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-medium tracking-tight text-ink">
              SpectoV Workspace Overview
            </h1>
            <span className="rounded-[4px] border border-line bg-surface-elevated px-2 py-0.5 font-mono text-[11px] text-muted">
              SNH&apos;26 Edition
            </span>
          </div>
          <p className="mt-1 text-sm text-muted">
            IntentFlow OS · Centralized operations, intent navigation, and task verification
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Suspense
            fallback={
              <div className="flex items-center gap-2 rounded-[4px] border border-line bg-surface px-3 py-1.5 text-[12px] text-muted">
                <span className="size-2 rounded-full bg-accent animate-pulse" />
                <span className="text-[11px]">Connecting...</span>
              </div>
            }
          >
            <WorkspaceStatusBadge />
          </Suspense>
        </div>
      </div>

      {/* Dynamic Request-Time Content streamed within Suspense */}
      <Suspense fallback={<OverviewSkeleton />}>
        <OverviewContent />
      </Suspense>
    </div>
  );
}
