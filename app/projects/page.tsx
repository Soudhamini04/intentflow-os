import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { ProjectsGrid } from "@/components/projects/projects-grid";
import { getWorkspaceData } from "@/lib/data/workspace";
import { getWorkspaceMetrics } from "@/lib/metrics";
import { getRequestTimeContext } from "@/lib/server-date";

export const metadata: Metadata = {
  title: "Projects",
  description:
    "Active initiatives and intent-driven projects for the SpectoV workspace.",
};

async function ProjectsHeaderMetrics() {
  const { referenceDate } = await getRequestTimeContext();
  const { projects, tasks, members } = await getWorkspaceData();
  const metrics = getWorkspaceMetrics(tasks, projects, members, referenceDate);

  return (
    <span className="rounded-[4px] border border-line bg-surface px-2.5 py-1 text-[11px] text-muted">
      {metrics.totalProjects} initiatives · Avg {metrics.averageProjectProgress}% progress
    </span>
  );
}

function ProjectsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 animate-pulse">
      {[1, 2, 3].map((i) => (
        <div key={i} className="h-64 rounded-[6px] border border-line bg-surface p-5" />
      ))}
    </div>
  );
}

async function ProjectsContent() {
  const { referenceDate } = await getRequestTimeContext();
  const { projects, tasks, members, error } = await getWorkspaceData();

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

      <ProjectsGrid
        projects={projects}
        tasks={tasks}
        members={members}
        referenceDate={referenceDate}
      />
    </>
  );
}

export default function ProjectsPage() {
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Header - Static Shell */}
      <div className="flex flex-col gap-1 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight text-ink">
            Workspace Projects
          </h1>
          <p className="mt-1 text-sm text-muted">
            Strategic initiatives tracking autonomous navigation, protocol tooling, and deterministic verification.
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
            <ProjectsHeaderMetrics />
          </Suspense>
        </div>
      </div>

      <Suspense fallback={<ProjectsSkeleton />}>
        <ProjectsContent />
      </Suspense>
    </div>
  );
}
