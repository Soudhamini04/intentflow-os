import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { TeamList } from "@/components/team/team-list";
import { getWorkspaceData } from "@/lib/data/workspace";
import { getWorkspaceMetrics } from "@/lib/metrics";
import { getRequestTimeContext } from "@/lib/server-date";

export const metadata: Metadata = {
  title: "Team",
  description:
    "Team members, roles, availability, and capacity allocation for the SpectoV workspace.",
};

async function TeamHeaderMetrics() {
  const { referenceDate } = await getRequestTimeContext();
  const { members, tasks } = await getWorkspaceData();
  const metrics = getWorkspaceMetrics(tasks, [], members, referenceDate);

  return (
    <span className="rounded-[4px] border border-line bg-surface px-2.5 py-1 text-[11px] text-muted">
      {members.length} members · {metrics.overloadedMembersCount} overloaded · {metrics.unavailableMembersCount} unavailable
    </span>
  );
}

function TeamSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 animate-pulse">
      {[1, 2, 3, 4, 5, 6].map((i) => (
        <div key={i} className="h-48 rounded-[6px] border border-line bg-surface p-5" />
      ))}
    </div>
  );
}

async function TeamContent() {
  const { referenceDate } = await getRequestTimeContext();
  const { members, tasks, error } = await getWorkspaceData();

  return (
    <>
      {error && (
        <div className="flex items-start gap-3 rounded-[6px] border border-error/30 bg-error/10 p-4 text-[13px] text-error">
          <AlertCircle className="size-5 shrink-0 mt-0.5" />
          <div>
            <strong className="block font-medium">Database Query Error</strong>
            <p className="mt-0.5 text-[12px] text-error/90">{error}</p>
          </div>
        </div>
      )}

      <TeamList
        members={members}
        tasks={tasks}
        referenceDate={referenceDate}
      />
    </>
  );
}

export default function TeamPage() {
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Header - Static Shell */}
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
          <Suspense
            fallback={
              <span className="rounded-[4px] border border-line bg-surface px-2.5 py-1 text-[11px] text-muted">
                Loading...
              </span>
            }
          >
            <TeamHeaderMetrics />
          </Suspense>
        </div>
      </div>

      <Suspense fallback={<TeamSkeleton />}>
        <TeamContent />
      </Suspense>
    </div>
  );
}
