"use client";

import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  FolderKanban,
  User,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { focusRing } from "@/components/shell/focus";
import { Avatar } from "@/components/ui/avatar";
import { PriorityBadge, StatusBadge } from "@/components/ui/badge";
import { reassignTaskAction, updateTaskStatusAction } from "@/lib/actions/tasks";
import { getDaysOverdue, isTaskOverdue } from "@/lib/metrics";
import type { Project, Task, TaskStatus, TeamMember } from "@/lib/types";
import { cn } from "@/lib/cn";

type TaskDrawerProps = {
  task: Task | null;
  project?: Project;
  assignee?: TeamMember | null;
  members?: TeamMember[];
  referenceDate?: string;
  onClose: () => void;
};

function TaskDrawerContent({
  task,
  project,
  assignee,
  members,
  referenceDate,
  onClose,
}: {
  task: Task;
  project?: Project;
  assignee?: TeamMember | null;
  members: TeamMember[];
  referenceDate?: string;
  onClose: () => void;
}) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const [selectedStatus, setSelectedStatus] = useState<TaskStatus>(task.status);
  const [selectedAssignee, setSelectedAssignee] = useState<string | null>(task.assigneeId);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const isOverdue = isTaskOverdue(task, referenceDate);
  const overdueDays = getDaysOverdue(task, referenceDate);

  const handleStatusChange = (newStatus: TaskStatus) => {
    setSelectedStatus(newStatus);
    setActionError(null);
    setActionMessage(null);

    startTransition(async () => {
      const result = await updateTaskStatusAction(task.id, newStatus);
      if (result.success) {
        setActionMessage(result.message || "Task status updated.");
      } else {
        setActionError(result.error || "Failed to update status.");
        setSelectedStatus(task.status);
      }
    });
  };

  const handleReassign = (newAssigneeId: string) => {
    const targetId = newAssigneeId === "unassigned" ? null : newAssigneeId;
    setSelectedAssignee(targetId);
    setActionError(null);
    setActionMessage(null);

    startTransition(async () => {
      const result = await reassignTaskAction(task.id, targetId);
      if (result.success) {
        setActionMessage(result.message || "Task reassigned successfully.");
      } else {
        setActionError(result.error || "Failed to reassign task.");
        setSelectedAssignee(task.assigneeId);
      }
    });
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/60 backdrop-blur-xs">
      <div className="fixed inset-y-0 right-0 flex max-w-full pl-10">
        <div
          ref={drawerRef}
          className="w-screen max-w-md overflow-y-auto border-l border-line bg-surface p-6 shadow-2xl"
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

          {/* Feedback Messages */}
          {actionError && (
            <div className="mt-4 flex items-start gap-2.5 rounded-[4px] border border-error/30 bg-error/10 p-3 text-[12px] text-error">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span>{actionError}</span>
            </div>
          )}
          {actionMessage && (
            <div className="mt-4 flex items-start gap-2.5 rounded-[4px] border border-success/30 bg-success/10 p-3 text-[12px] text-success">
              <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
              <span>{actionMessage}</span>
            </div>
          )}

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
            {/* Status with quick update */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-muted">Status</span>
              <div className="flex items-center gap-2">
                <StatusBadge status={selectedStatus} />
                <select
                  disabled={isPending}
                  value={selectedStatus}
                  onChange={(e) => handleStatusChange(e.target.value as TaskStatus)}
                  className={cn(
                    "h-7 rounded-[4px] border border-line bg-canvas px-2 text-[11px] text-ink",
                    focusRing,
                  )}
                  aria-label="Update task status"
                >
                  <option value="backlog">Backlog</option>
                  <option value="todo">Todo</option>
                  <option value="in_progress">In Progress</option>
                  <option value="in_review">In Review</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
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

            {/* Assignee with transactional reassignment */}
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[12px] text-muted">
                <User className="size-3.5" />
                Assignee
              </span>
              <div className="flex items-center gap-2">
                {assignee ? (
                  <div className="flex items-center gap-1.5">
                    <Avatar initials={assignee.initials} name={assignee.name} size="sm" />
                    <span className="text-[12px] text-ink">{assignee.name}</span>
                  </div>
                ) : (
                  <span className="font-mono text-[11px] text-error">Unassigned</span>
                )}
                {members.length > 0 && (
                  <select
                    disabled={isPending}
                    value={selectedAssignee || "unassigned"}
                    onChange={(e) => handleReassign(e.target.value)}
                    className={cn(
                      "h-7 rounded-[4px] border border-line bg-canvas px-2 text-[11px] text-ink",
                      focusRing,
                    )}
                    aria-label="Reassign task"
                  >
                    <option value="unassigned">Unassigned</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.initials}) {m.availability === "unavailable" ? "— Unavailable" : ""}
                      </option>
                    ))}
                  </select>
                )}
              </div>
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

export function TaskDrawer({
  task,
  project,
  assignee,
  members = [],
  referenceDate,
  onClose,
}: TaskDrawerProps) {
  if (!task) return null;

  return (
    <TaskDrawerContent
      key={task.id}
      task={task}
      project={project}
      assignee={assignee}
      members={members}
      referenceDate={referenceDate}
      onClose={onClose}
    />
  );
}
