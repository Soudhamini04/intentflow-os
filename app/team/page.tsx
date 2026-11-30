import type { Metadata } from "next";
import { TeamList } from "@/components/team/team-list";
import { demoTasks, demoTeamMembers } from "@/lib/demo-data";
import { getWorkspaceMetrics } from "@/lib/metrics";

export const metadata: Metadata = {
  title: "Team",
  description:
    "Team members, roles, availability, and capacity allocation for the SpectoV workspace.",
};

export default function TeamPage() {
  const metrics = getWorkspaceMetrics([], [], demoTeamMembers);

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col gap-1 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-ink">
            Team Directory & Workload
          </h1>
          <p className="mt-1 text-sm text-muted">
            Engineers, system leads, and product contributors for SpectoV SNH&apos;26.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-[4px] border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-muted">
            {demoTeamMembers.length} members · {metrics.overloadedMembersCount} overloaded · {metrics.unavailableMembersCount} unavailable
          </span>
        </div>
      </div>

      <TeamList members={demoTeamMembers} tasks={demoTasks} />
    </div>
  );
}
