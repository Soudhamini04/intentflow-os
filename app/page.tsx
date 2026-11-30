import type { Metadata } from "next";
import { CommandCenter } from "@/components/dashboard/command-center";
import { MetricsGrid } from "@/components/dashboard/metrics-grid";
import { OverdueTable } from "@/components/dashboard/overdue-table";
import { ProjectProgress } from "@/components/dashboard/project-progress";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { TeamWorkload } from "@/components/dashboard/team-workload";
import {
  demoActivityFeed,
  demoProjects,
  demoTasks,
  demoTeamMembers,
} from "@/lib/demo-data";
import { getWorkspaceMetrics } from "@/lib/metrics";

export const metadata: Metadata = {
  title: "Overview",
  description:
    "Intent-native project management overview for the SpectoV SNH'26 workspace.",
};

export default function OverviewPage() {
  const metrics = getWorkspaceMetrics(
    demoTasks,
    demoProjects,
    demoTeamMembers,
  );

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Workspace Header */}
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
          <div className="flex items-center gap-2 rounded-[4px] border border-line bg-surface px-3 py-1.5 text-[12px] text-muted">
            <span className="size-2 rounded-full bg-accent animate-pulse" />
            <span className="font-mono text-[11px]">Synthetic Demo Dataset Active</span>
          </div>
        </div>
      </div>

      {/* Central Intent Command Input */}
      <CommandCenter />

      {/* KPI Metrics */}
      <MetricsGrid metrics={metrics} />

      {/* Main Grid: Overdue & Projects on Left, Workload & Activity on Right */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-7">
          <OverdueTable
            tasks={demoTasks}
            projects={demoProjects}
            members={demoTeamMembers}
          />
          <ProjectProgress
            projects={demoProjects}
            tasks={demoTasks}
            members={demoTeamMembers}
          />
        </div>
        <div className="flex flex-col gap-6 lg:col-span-5">
          <TeamWorkload members={demoTeamMembers} tasks={demoTasks} />
          <RecentActivity feed={demoActivityFeed} members={demoTeamMembers} />
        </div>
      </div>
    </div>
  );
}
