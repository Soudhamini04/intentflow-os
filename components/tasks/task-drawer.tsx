"use client";

import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  FolderKanban,
  Loader2,
  Lock,
  Save,
  User,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { focusRing } from "@/components/shell/focus";
import { Avatar } from "@/components/ui/avatar";
import { PriorityBadge, StatusBadge } from "@/components/ui/badge";
import {
  reassignTaskAction,
  updateTaskAction,
  updateTaskStatusAction,
} from "@/lib/actions/tasks";
import { getDaysOverdue, isTaskOverdue } from "@/lib/metrics";
import type {
  Priority,
  Project,
  Role,
  Task,
  TaskStatus,
  TeamMember,
} from "@/lib/types";
import { cn } from "@/lib/cn";

type TaskDrawerProps = {
  task: Task | null;
  project?: Project;
  assignee?: TeamMember | null;
  members?: TeamMember[];
  referenceDate?: string;
  userRole?: Role;
  currentMemberId?: string | null;
  isAuthenticated?: boolean;
  onClose: () => void;
};

type FeedbackState = {
  taskId: string;
  message?: string;
  error?: string;
} | null;

function TaskDrawerContent({
  task,
  project,
  assignee,
  members,
  referenceDate,
  userRole,
  currentMemberId,
  isAuthenticated,
  feedback,
  onFeedback,
  onClose,
}: {
  task: Task;
  project?: Project;
  assignee?: TeamMember | null;
  members: TeamMember[];
  referenceDate?: string;
  userRole: Role;
  currentMemberId: string | null;
  isAuthenticated: boolean;
  feedback: FeedbackState;
  onFeedback: (next: FeedbackState) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [dueDate, setDueDate] = useState(task.dueDate);
  const [estimatedHours, setEstimatedHours] = useState(String(task.estimatedHours));
  const [selectedStatus, setSelectedStatus] = useState<TaskStatus>(task.status);
  const [selectedAssignee, setSelectedAssignee] = useState<string | null>(
    task.assigneeId,
  );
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

  const isManager = isAuthenticated && userRole === "manager";
  const isOwnTaskMember =
    isAuthenticated &&
    userRole === "member" &&
    Boolean(currentMemberId) &&
    task.assigneeId === currentMemberId;
  const canEditPermittedFields = isManager || isOwnTaskMember;
  const canReassign = isManager;

  const isOverdue = isTaskOverdue(task, referenceDate);
  const overdueDays = getDaysOverdue(task, referenceDate);

  const parsedEstimatedHours = Number(estimatedHours);
  const hasDetailChanges =
    (isManager &&
      (title.trim() !== task.title ||
        priority !== task.priority ||
        dueDate !== task.dueDate)) ||
    (canEditPermittedFields &&
      (description.trim() !== task.description ||
        parsedEstimatedHours !== task.estimatedHours));

  const visibleFeedback = feedback?.taskId === task.id ? feedback : null;

  const permissionSummary = isManager
    ? "Manager · Full task edit & reassignment"
    : isOwnTaskMember
      ? "Member · Status, description & estimate"
      : userRole === "member"
        ? "Member · Read-only (not assigned to you)"
        : "Viewer · Read-only access";

  const handleStatusChange = (newStatus: TaskStatus) => {
    if (!canEditPermittedFields) return;
    setSelectedStatus(newStatus);
    onFeedback(null);

    startTransition(async () => {
      const result = await updateTaskStatusAction(task.id, newStatus);
      if (result.success) {
        onFeedback({
          taskId: task.id,
          message: result.message || "Task status updated.",
        });
        router.refresh();
      } else {
        onFeedback({
          taskId: task.id,
          error: result.error || "Failed to update status.",
        });
        setSelectedStatus(task.status);
      }
    });
  };

  const handleReassign = (newAssigneeId: string) => {
    if (!canReassign) return;
    const targetId = newAssigneeId === "unassigned" ? null : newAssigneeId;
    setSelectedAssignee(targetId);
    onFeedback(null);

    startTransition(async () => {
      const result = await reassignTaskAction(task.id, targetId);
      if (result.success) {
        onFeedback({
          taskId: task.id,
          message: result.message || "Task reassigned successfully.",
        });
        router.refresh();
      } else {
        onFeedback({
          taskId: task.id,
          error: result.error || "Failed to reassign task.",
        });
        setSelectedAssignee(task.assigneeId);
      }
    });
  };

  const handleSaveDetails = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canEditPermittedFields || !hasDetailChanges) return;

    if (
      !Number.isInteger(parsedEstimatedHours) ||
      parsedEstimatedHours < 0 ||
      parsedEstimatedHours > 1000
    ) {
      onFeedback({
        taskId: task.id,
        error: "Estimated hours must be a whole number between 0 and 1000.",
      });
      return;
    }

    onFeedback(null);

    startTransition(async () => {
      const payload = isManager
        ? {
            taskId: task.id,
            ...(title.trim() !== task.title ? { title: title.trim() } : {}),
            ...(description.trim() !== task.description
              ? { description: description.trim() }
              : {}),
            ...(priority !== task.priority ? { priority } : {}),
            ...(dueDate !== task.dueDate ? { dueDate } : {}),
            ...(parsedEstimatedHours !== task.estimatedHours
              ? { estimatedHours: parsedEstimatedHours }
              : {}),
          }
        : {
            taskId: task.id,
            ...(description.trim() !== task.description
              ? { description: description.trim() }
              : {}),
            ...(parsedEstimatedHours !== task.estimatedHours
              ? { estimatedHours: parsedEstimatedHours }
              : {}),
          };

      const result = await updateTaskAction(payload);
      if (result.success) {
        onFeedback({
          taskId: task.id,
          message: result.message || "Task changes saved.",
        });
        router.refresh();
      } else {
        onFeedback({
          taskId: task.id,
          error: result.error || "Failed to save task changes.",
        });
      }
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden bg-black/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="pointer-events-none fixed inset-y-0 right-0 flex max-w-full pl-10">
        <div
          className="pointer-events-auto w-screen max-w-md overflow-y-auto border-l border-line bg-surface p-6 shadow-2xl"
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
              {isPending && (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-accent">
                  <Loader2 className="size-3 animate-spin" />
                  Syncing
                </span>
              )}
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

          {/* Role Permission Strip */}
          <div className="mt-3 flex items-center justify-between rounded-[4px] border border-line bg-surface-elevated px-3 py-1.5 text-[11px] text-muted">
            <span className="flex items-center gap-1.5">
              {!canEditPermittedFields && <Lock className="size-3 text-muted" />}
              {permissionSummary}
            </span>
          </div>

          {/* Feedback Messages */}
          {visibleFeedback?.error && (
            <div className="mt-4 flex items-start gap-2.5 rounded-[4px] border border-error/30 bg-error/10 p-3 text-[12px] text-error">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span>{visibleFeedback.error}</span>
            </div>
          )}
          {visibleFeedback?.message && (
            <div className="mt-4 flex items-start gap-2.5 rounded-[4px] border border-success/30 bg-success/10 p-3 text-[12px] text-success">
              <CheckCircle2 className="size-4 shrink-0 mt-0.5" />
              <span>{visibleFeedback.message}</span>
            </div>
          )}

          {/* Form for Editable Task Details */}
          <form onSubmit={handleSaveDetails} className="mt-4 space-y-5">
            {/* Title & Description */}
            <div>
              {isManager ? (
                <div>
                  <label
                    htmlFor="task-title-input"
                    className="block font-mono text-[10px] uppercase tracking-wider text-muted"
                  >
                    Title
                  </label>
                  <input
                    id="task-title-input"
                    type="text"
                    disabled={isPending}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className={cn(
                      "mt-1.5 w-full rounded-[4px] border border-line bg-canvas px-3 py-2 text-[14px] font-medium text-ink",
                      focusRing,
                    )}
                  />
                </div>
              ) : (
                <h2
                  id="task-drawer-title"
                  className="text-base font-medium text-ink"
                >
                  {task.title}
                </h2>
              )}
              {isManager && (
                <h2 id="task-drawer-title" className="sr-only">
                  {task.title}
                </h2>
              )}

              <div className="mt-3">
                {canEditPermittedFields ? (
                  <>
                    <label
                      htmlFor="task-description-input"
                      className="block font-mono text-[10px] uppercase tracking-wider text-muted"
                    >
                      Description
                    </label>
                    <textarea
                      id="task-description-input"
                      rows={4}
                      disabled={isPending}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className={cn(
                        "mt-1.5 w-full rounded-[4px] border border-line bg-canvas p-3 text-[13px] leading-relaxed text-ink",
                        focusRing,
                      )}
                    />
                  </>
                ) : (
                  <p className="text-[13px] leading-relaxed text-muted whitespace-pre-wrap">
                    {task.description}
                  </p>
                )}
              </div>
            </div>

            {/* Metadata Grid */}
            <div className="space-y-4 rounded-[6px] border border-line bg-surface-elevated p-4">
              {/* Status with quick update */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] text-muted">Status</span>
                <div className="flex items-center gap-2">
                  <StatusBadge status={selectedStatus} />
                  {canEditPermittedFields && (
                    <select
                      disabled={isPending}
                      value={selectedStatus}
                      onChange={(e) =>
                        handleStatusChange(e.target.value as TaskStatus)
                      }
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
                  )}
                </div>
              </div>

              {/* Priority */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] text-muted">Priority</span>
                <div className="flex items-center gap-2">
                  <PriorityBadge priority={priority} />
                  {isManager && (
                    <select
                      disabled={isPending}
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as Priority)}
                      className={cn(
                        "h-7 rounded-[4px] border border-line bg-canvas px-2 text-[11px] text-ink",
                        focusRing,
                      )}
                      aria-label="Update task priority"
                    >
                      <option value="urgent">Urgent</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                  )}
                </div>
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
                      <Avatar
                        initials={assignee.initials}
                        name={assignee.name}
                        size="sm"
                      />
                      <span className="text-[12px] text-ink">
                        {assignee.name}
                      </span>
                    </div>
                  ) : (
                    <span className="font-mono text-[11px] text-error">
                      Unassigned
                    </span>
                  )}
                  {canReassign && members.length > 0 && (
                    <select
                      disabled={isPending}
                      value={selectedAssignee || "unassigned"}
                      onChange={(e) => handleReassign(e.target.value)}
                      className={cn(
                        "h-7 max-w-[165px] rounded-[4px] border border-line bg-canvas px-2 text-[11px] text-ink",
                        focusRing,
                      )}
                      aria-label="Reassign task"
                    >
                      <option value="unassigned">Unassigned</option>
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.initials})
                          {m.availability !== "available"
                            ? ` — ${m.availability}`
                            : m.isAssignable === false
                              ? " — non-assignable"
                              : ` (${m.currentWorkload}/${m.maxCapacity})`}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {/* Due Date */}
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[12px] text-muted">
                  <Calendar className="size-3.5" />
                  Due Date
                </span>
                <div className="flex items-center gap-2 text-right">
                  {isManager ? (
                    <input
                      type="date"
                      disabled={isPending}
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      aria-label="Update due date"
                      className={cn(
                        "h-7 rounded-[4px] border border-line bg-canvas px-2 font-mono text-[11px] text-ink",
                        focusRing,
                      )}
                    />
                  ) : (
                    <span className="font-mono text-[12px] text-ink">
                      {task.dueDate}
                    </span>
                  )}
                  {isOverdue && (
                    <span className="font-mono text-[11px] text-error">
                      ({overdueDays}d overdue)
                    </span>
                  )}
                </div>
              </div>

              {/* Estimate */}
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[12px] text-muted">
                  <Clock className="size-3.5" />
                  Estimate
                </span>
                {canEditPermittedFields ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      disabled={isPending}
                      value={estimatedHours}
                      onChange={(e) => setEstimatedHours(e.target.value)}
                      aria-label="Estimated hours"
                      className={cn(
                        "h-7 w-20 rounded-[4px] border border-line bg-canvas px-2 text-right font-mono text-[12px] text-ink",
                        focusRing,
                      )}
                    />
                    <span className="font-mono text-[11px] text-muted">hrs</span>
                  </div>
                ) : (
                  <span className="font-mono text-[12px] text-ink">
                    {task.estimatedHours} hours
                  </span>
                )}
              </div>
            </div>

            {canEditPermittedFields && (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="submit"
                  disabled={isPending || !hasDetailChanges}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-accent px-3 text-[12px] font-medium text-canvas transition-opacity disabled:cursor-not-allowed disabled:opacity-40",
                    focusRing,
                  )}
                >
                  {isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  <span>{isPending ? "Saving..." : "Save Details"}</span>
                </button>
              </div>
            )}
          </form>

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
  userRole = "viewer",
  currentMemberId = null,
  isAuthenticated = false,
  onClose,
}: TaskDrawerProps) {
  const [feedback, setFeedback] = useState<FeedbackState>(null);

  if (!task) return null;

  return (
    <TaskDrawerContent
      key={`${task.id}:${task.updatedAt}`}
      task={task}
      project={project}
      assignee={assignee}
      members={members}
      referenceDate={referenceDate}
      userRole={userRole}
      currentMemberId={currentMemberId}
      isAuthenticated={isAuthenticated}
      feedback={feedback}
      onFeedback={setFeedback}
      onClose={() => {
        setFeedback(null);
        onClose();
      }}
    />
  );
}
