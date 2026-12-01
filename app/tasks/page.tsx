import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { TasksView } from "@/components/tasks/tasks-view";
import { getCurrentUserContext } from "@/lib/data/auth";
import { getWorkspaceData } from "@/lib/data/workspace";
import { getRequestTimeContext } from "@/lib/server-date";

export const metadata: Metadata = {
  title: "Tasks",
  description:
    "Task tracking, prioritization, and assignment table for the SpectoV workspace.",
};

async function TasksCountBadge() {
  const { tasks, isPersisted } = await getWorkspaceData();

  return (
    <span className="rounded-[4px] border border-line bg-surface px-2.5 py-1 text-[11px] text-muted">
      {tasks.length} {isPersisted ? "persisted tasks" : "demo tasks"}
    </span>
  );
}

function TasksSkeleton() {
  return (
    <div className="flex flex-col gap-5 animate-pulse">
      {/* Search & Filter Toolbar Skeleton */}
      <div className="h-20 rounded-[6px] border border-line bg-surface" />
      {/* Table Skeleton */}
      <div className="h-96 rounded-[6px] border border-line bg-surface" />
    </div>
  );
}

async function TasksContent() {
  // Safe request-time execution guarded by connection()
  const [{ referenceDate }, { tasks, projects, members, error }, userContext] =
    await Promise.all([
      getRequestTimeContext(),
      getWorkspaceData(),
      getCurrentUserContext(),
    ]);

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

      <TasksView
        tasks={tasks}
        projects={projects}
        members={members}
        referenceDate={referenceDate}
        userRole={userContext.role}
        currentMemberId={userContext.profile?.teamMemberId ?? null}
        isAuthenticated={userContext.isAuthenticated}
      />
    </>
  );
}

export default function TasksPage() {
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Page Header - Static Shell */}
      <div className="flex flex-col gap-1 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-ink">
            Workspace Tasks
          </h1>
          <p className="mt-1 text-sm text-muted">
            Track, filter, and inspect project deliverables, priorities, and deadlines.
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
            <TasksCountBadge />
          </Suspense>
        </div>
      </div>

      {/* Dynamic Request-Time Content streamed within Suspense */}
      <Suspense fallback={<TasksSkeleton />}>
        <TasksContent />
      </Suspense>
    </div>
  );
}
