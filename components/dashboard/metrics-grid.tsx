import {
  AlertTriangle,
  CheckCircle2,
  FolderKanban,
  ListTodo,
} from "lucide-react";
import type { WorkspaceMetrics } from "@/lib/types";

type MetricsGridProps = {
  metrics: WorkspaceMetrics;
};

export function MetricsGrid({ metrics }: MetricsGridProps) {
  const cards = [
    {
      title: "Total Workspace Tasks",
      value: metrics.totalTasks,
      subtext: `${metrics.completedTasks} completed (${metrics.completionRate}%)`,
      icon: ListTodo,
      accent: "text-ink",
    },
    {
      title: "In-Progress Tasks",
      value: metrics.inProgressTasks,
      subtext: `${metrics.inReviewTasks} in review · ${metrics.todoTasks} in queue · ${metrics.backlogTasks} backlog`,
      icon: CheckCircle2,
      accent: "text-accent",
    },
    {
      title: "Overdue Tasks",
      value: metrics.overdueTasksCount,
      subtext: `${metrics.unassignedTasksCount} unassigned tasks need review`,
      icon: AlertTriangle,
      accent: metrics.overdueTasksCount > 0 ? "text-error" : "text-muted",
      isAlert: metrics.overdueTasksCount > 0,
    },
    {
      title: "Active Projects",
      value: metrics.activeProjects,
      subtext: `Avg project progress: ${metrics.averageProjectProgress}%`,
      icon: FolderKanban,
      accent: "text-ink",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.title}
            className="flex flex-col justify-between rounded-[6px] border border-line bg-surface p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-muted">
                {card.title}
              </span>
              <Icon className={`size-4 ${card.accent}`} strokeWidth={1.75} />
            </div>
            <div className="mt-3">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-medium tracking-tight text-ink">
                  {card.value}
                </span>
                {card.isAlert && (
                  <span className="rounded bg-error/10 px-1.5 py-0.5 text-[10px] font-medium text-error">
                    Attention Required
                  </span>
                )}
              </div>
              <p className="mt-1 truncate text-[11px] text-muted">
                {card.subtext}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
