import { AlertCircle, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { focusRing } from "@/components/shell/focus";
import { Avatar } from "@/components/ui/avatar";
import { PriorityBadge } from "@/components/ui/badge";
import { getDaysOverdue, isTaskOverdue } from "@/lib/metrics";
import type { Project, Task, TeamMember } from "@/lib/types";
import { cn } from "@/lib/cn";

type OverdueTableProps = {
  tasks: Task[];
  projects: Project[];
  members: TeamMember[];
  referenceDate?: string;
};

export function OverdueTable({
  tasks,
  projects,
  members,
  referenceDate,
}: OverdueTableProps) {
  const overdueTasks = tasks
    .filter((t) => isTaskOverdue(t, referenceDate))
    .sort((a, b) => getDaysOverdue(b, referenceDate) - getDaysOverdue(a, referenceDate));

  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const memberMap = new Map(members.map((m) => [m.id, m]));

  return (
    <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 text-error" />
            <h3 className="text-[14px] font-medium text-ink">
              Overdue Tasks Requiring Action
            </h3>
          </div>
          <p className="mt-0.5 text-[12px] text-muted">
            Tasks exceeding the target delivery date in the current workspace cycle
          </p>
        </div>
        <Link
          href="/tasks"
          className={cn(
            "flex items-center gap-1 rounded-[4px] px-2 py-1 text-[12px] text-muted hover:bg-surface-elevated hover:text-ink",
            focusRing,
          )}
        >
          <span>All tasks</span>
          <ArrowUpRight className="size-3.5" />
        </Link>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-[12px]">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="pb-2 font-mono text-[11px] font-normal">ID</th>
              <th className="pb-2 font-medium">Task</th>
              <th className="pb-2 font-medium">Project</th>
              <th className="pb-2 font-medium">Priority</th>
              <th className="pb-2 font-medium">Assignee</th>
              <th className="pb-2 text-right font-medium">Overdue</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {overdueTasks.map((task) => {
              const project = projectMap.get(task.projectId);
              const assignee = task.assigneeId
                ? memberMap.get(task.assigneeId)
                : null;
              const days = getDaysOverdue(task, referenceDate);

              return (
                <tr key={task.id} className="group hover:bg-surface-elevated/50">
                  <td className="py-2.5 font-mono text-[11px] text-muted">
                    {task.identifier}
                  </td>
                  <td className="py-2.5 pr-2 font-medium text-ink">
                    <Link
                      href={`/tasks?search=${encodeURIComponent(task.identifier)}`}
                      className={cn("hover:text-accent hover:underline", focusRing)}
                    >
                      {task.title}
                    </Link>
                  </td>
                  <td className="py-2.5 pr-2">
                    <span className="rounded-[3px] border border-line bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted">
                      {project?.key ?? "—"}
                    </span>
                  </td>
                  <td className="py-2.5 pr-2">
                    <PriorityBadge priority={task.priority} />
                  </td>
                  <td className="py-2.5 pr-2">
                    {assignee ? (
                      <div className="flex items-center gap-1.5">
                        <Avatar
                          initials={assignee.initials}
                          name={assignee.name}
                          size="sm"
                        />
                        <span className="truncate text-ink">{assignee.name}</span>
                      </div>
                    ) : (
                      <span className="font-mono text-[11px] text-error">
                        Unassigned
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 text-right font-mono text-[11px] text-error">
                    +{days}d overdue
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
