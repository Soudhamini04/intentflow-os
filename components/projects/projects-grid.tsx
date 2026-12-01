import { ArrowRight, Calendar, User } from "lucide-react";
import Link from "next/link";
import { focusRing } from "@/components/shell/focus";
import { Avatar } from "@/components/ui/avatar";
import { PriorityBadge } from "@/components/ui/badge";
import { getProjectProgress } from "@/lib/metrics";
import type { Project, Task, TeamMember } from "@/lib/types";
import { cn } from "@/lib/cn";

type ProjectsGridProps = {
  projects: Project[];
  tasks: Task[];
  members: TeamMember[];
  referenceDate?: string;
};

export function ProjectsGrid({
  projects,
  tasks,
  members,
  referenceDate,
}: ProjectsGridProps) {
  const memberMap = new Map(members.map((m) => [m.id, m]));

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
      {projects.map((project) => {
        const stats = getProjectProgress(project.id, tasks, referenceDate);
        const lead = memberMap.get(project.leadId);

        return (
          <div
            key={project.id}
            className="flex flex-col justify-between rounded-[6px] border border-line bg-surface p-5 transition-colors hover:border-line"
          >
            <div>
              {/* Header */}
              <div className="flex items-center justify-between">
                <span className="rounded-[4px] border border-line bg-surface-elevated px-2 py-0.5 font-mono text-[11px] font-medium text-ink">
                  {project.key}
                </span>
                <PriorityBadge priority={project.priority} />
              </div>

              {/* Title & Description */}
              <h3 className="mt-3 text-base font-medium text-ink">
                {project.name}
              </h3>
              <p className="mt-2 text-[12px] leading-relaxed text-muted">
                {project.description}
              </p>

              {/* Progress */}
              <div className="mt-5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-ink">Progress</span>
                  <span className="font-mono text-muted">
                    {stats.completed}/{stats.total} tasks ({stats.progressPercentage}%)
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                  <div
                    className="h-full bg-accent transition-all duration-300"
                    style={{ width: `${stats.progressPercentage}%` }}
                  />
                </div>
              </div>

              {/* Task Breakdown Stats */}
              <div className="mt-4 grid grid-cols-3 gap-2 rounded-[4px] border border-line bg-surface-elevated p-2 text-center font-mono text-[11px]">
                <div>
                  <span className="block text-accent">{stats.inProgress}</span>
                  <span className="text-[10px] text-muted">Active</span>
                </div>
                <div>
                  <span className="block text-success">{stats.completed}</span>
                  <span className="text-[10px] text-muted">Done</span>
                </div>
                <div>
                  <span
                    className={cn(
                      "block",
                      stats.overdue > 0 ? "text-error" : "text-muted",
                    )}
                  >
                    {stats.overdue}
                  </span>
                  <span className="text-[10px] text-muted">Overdue</span>
                </div>
              </div>

              {/* Metadata */}
              <div className="mt-5 space-y-2 text-[12px] text-muted">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <User className="size-3.5" />
                    Lead
                  </span>
                  {lead && (
                    <div className="flex items-center gap-1.5">
                      <Avatar initials={lead.initials} name={lead.name} size="sm" />
                      <span className="text-ink">{lead.name}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="size-3.5" />
                    Target Date
                  </span>
                  <span className="font-mono text-ink">{project.targetDate}</span>
                </div>
              </div>
            </div>

            {/* Action Link */}
            <div className="mt-6 border-t border-line pt-4">
              <Link
                href={`/tasks?project=${project.id}`}
                className={cn(
                  "flex items-center justify-between rounded-[4px] border border-line bg-surface-elevated px-3 py-2 text-[12px] text-ink hover:border-accent hover:text-accent",
                  focusRing,
                )}
              >
                <span>Filter tasks for {project.key}</span>
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </div>
        );
      })}
    </div>
  );
}
