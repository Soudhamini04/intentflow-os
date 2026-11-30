import type { Metadata } from "next";
import { ProjectsGrid } from "@/components/projects/projects-grid";
import { demoProjects, demoTasks, demoTeamMembers } from "@/lib/demo-data";
import { getWorkspaceMetrics } from "@/lib/metrics";

export const metadata: Metadata = {
  title: "Projects",
  description:
    "Active initiatives and intent-driven projects for the SpectoV workspace.",
};

export default function ProjectsPage() {
  const metrics = getWorkspaceMetrics(demoTasks, demoProjects, demoTeamMembers);

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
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
          <span className="rounded-[4px] border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-muted">
            {metrics.totalProjects} initiatives · Avg {metrics.averageProjectProgress}% complete
          </span>
        </div>
      </div>

      <ProjectsGrid
        projects={demoProjects}
        tasks={demoTasks}
        members={demoTeamMembers}
      />
    </div>
  );
}
