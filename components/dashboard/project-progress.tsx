import { ArrowUpRight, FolderKanban } from "lucide-react";
import Link from "next/link";
import { focusRing } from "@/components/shell/focus";
import { EmptyState } from "@/components/ui/empty-state";
import { getProjectProgress } from "@/lib/metrics";
import type { Project, Task, TeamMember } from "@/lib/types";
import { cn } from "@/lib/cn";

type ProjectProgressProps = {
  projects: Project[];
  tasks: Task[];
  members: TeamMember[];
  referenceDate?: string;
};

export function ProjectProgress({
  projects,
  tasks,
  members,
  referenceDate,
}: ProjectProgressProps) {
  return (
    <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-[14px] font-medium text-ink">Project Progress</h3>
          <p className="mt-0.5 text-[12px] text-muted">
            Active workspace initiatives and completion status
          </p>
        </div>
        <Link
          href="/projects"
          className={cn(
            "flex items-center gap-1 rounded-[4px] px-2 py-1 text-[12px] text-muted hover:bg-surface-elevated hover:text-ink",
            focusRing,
          )}
        >
          <span>View all</span>
          <ArrowUpRight className="size-3.5" />
        </Link>
      </div>

      <div className="mt-4 flex flex-col divide-y divide-line">
        {projects.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No active projects"
            description="Workspace initiatives will appear here once projects are loaded."
          />
        ) : (
          projects.map((project) => {
            const stats = getProjectProgress(project.id, tasks, referenceDate);
            const lead = members.find((m) => m.id === project.leadId);

            return (
              <div key={project.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 rounded-[4px] border border-line bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px] font-medium text-ink">
                      {project.key}
                    </span>
                    <Link
                      href={`/tasks?project=${project.id}`}
                      className={cn(
                        "truncate text-[13px] font-medium text-ink hover:text-accent hover:underline",
                        focusRing,
                      )}
                    >
                      {project.name}
                    </Link>
                  </div>
                  <span className="shrink-0 whitespace-nowrap font-mono text-[12px] text-muted">
                    {stats.completed}/{stats.total} tasks ({stats.progressPercentage}%)
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                  <div
                    className="h-full bg-accent transition-all duration-300"
                    style={{ width: `${stats.progressPercentage}%` }}
                  />
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  <span>Lead: {lead?.name ?? "Unassigned"}</span>
                  <span>Target: {project.targetDate}</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
