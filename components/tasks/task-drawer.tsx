"use client";

import { Calendar, Clock, FolderKanban, User, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { focusRing } from "@/components/shell/focus";
import { Avatar } from "@/components/ui/avatar";
import { PriorityBadge, StatusBadge } from "@/components/ui/badge";
import { getDaysOverdue, isTaskOverdue } from "@/lib/metrics";
import type { Project, Task, TeamMember } from "@/lib/types";
import { cn } from "@/lib/cn";

type TaskDrawerProps = {
  task: Task | null;
  project?: Project;
  assignee?: TeamMember | null;
  onClose: () => void;
};

export function TaskDrawer({
  task,
  project,
  assignee,
  onClose,
}: TaskDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!task) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [task, onClose]);

  if (!task) return null;

  const isOverdue = isTaskOverdue(task);
  const overdueDays = getDaysOverdue(task);

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/60 backdrop-blur-xs">
      <div className="fixed inset-y-0 right-0 flex max-w-full pl-10">
        <div
          ref={drawerRef}
          className="w-screen max-w-md border-l border-line bg-surface p-6 shadow-2xl"
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-drawer-title"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-line pb-4">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[12px] font-medium text-muted">
                {task.identifier}
              </span>
              <span className="rounded bg-surface-elevated px-2 py-0.5 font-mono text-[11px] text-muted">
                {project?.key ?? "PRJ"}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className={cn(
                "grid size-8 place-items-center rounded-[4px] text-muted hover:bg-surface-elevated hover:text-ink",
                focusRing,
              )}
              aria-label="Close task details"
            >
              <X className="size-4" />
            </button>
          </div>

          {/* Title & Description */}
          <div className="mt-4">
            <h2 id="task-drawer-title" className="text-base font-medium text-ink">
              {task.title}
            </h2>
            <p className="mt-3 text-[13px] leading-relaxed text-muted whitespace-pre-wrap">
              {task.description}
            </p>
          </div>

          {/* Metadata Grid */}
          <div className="mt-6 space-y-4 rounded-[6px] border border-line bg-surface-elevated p-4">
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">Status</span>
              <StatusBadge status={task.status} />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[12px] text-muted">Priority</span>
              <PriorityBadge priority={task.priority} />
            </div>

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] text-muted">
                <FolderKanban className="size-3.5" />
                Project
              </span>
              <span className="text-[12px] font-medium text-ink">
                {project?.name ?? "Unknown"}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] text-muted">
                <User className="size-3.5" />
                Assignee
              </span>
              {assignee ? (
                <div className="flex items-center gap-1.5">
                  <Avatar initials={assignee.initials} name={assignee.name} size="sm" />
                  <span className="text-[12px] text-ink">{assignee.name}</span>
                </div>
              ) : (
                <span className="font-mono text-[11px] text-error">Unassigned</span>
              )}
            </div>

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] text-muted">
                <Calendar className="size-3.5" />
                Due Date
              </span>
              <div className="text-right">
                <span className="font-mono text-[12px] text-ink">{task.dueDate}</span>
                {isOverdue && (
                  <span className="ml-2 font-mono text-[11px] text-error">
                    ({overdueDays}d overdue)
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[12px] text-muted">
                <Clock className="size-3.5" />
                Estimate
              </span>
              <span className="font-mono text-[12px] text-ink">
                {task.estimatedHours} hours
              </span>
            </div>
          </div>

          <div className="mt-6 border-t border-line pt-4">
            <p className="font-mono text-[11px] text-muted">
              Created: {task.createdAt.slice(0, 10)} · Updated:{" "}
              {task.updatedAt.slice(0, 10)}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
