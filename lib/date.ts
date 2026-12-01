import type { Task } from "@/lib/types";

/**
 * Returns today's date formatted as ISO date string (YYYY-MM-DD).
 * Deterministic when a specific Date or timestamp is passed.
 */
export function getTodayDateString(d?: Date | number | string): string {
  const date = d ? new Date(d) : new Date();
  return date.toISOString().split("T")[0];
}

/**
 * Returns whether a task is overdue relative to a reference date (YYYY-MM-DD).
 * Completed tasks are never considered overdue.
 * If referenceDate is omitted or empty, returns false during static evaluation.
 */
export function isTaskOverdue(task: Task, referenceDate?: string): boolean {
  if (task.status === "completed") {
    return false;
  }
  if (!referenceDate) {
    return false;
  }
  return task.dueDate < referenceDate;
}

/**
 * Calculates how many days a task is overdue relative to the reference date.
 * Returns 0 if not overdue or if referenceDate is missing.
 */
export function getDaysOverdue(task: Task, referenceDate?: string): number {
  if (!referenceDate || !isTaskOverdue(task, referenceDate)) {
    return 0;
  }
  const refTime = new Date(referenceDate).getTime();
  const dueTime = new Date(task.dueDate).getTime();
  const diffDays = Math.ceil((refTime - dueTime) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

/**
 * Formats a given ISO timestamp relative to a stable reference timestamp.
 * Returns human-readable relative time (e.g., "Just now", "2h ago", "3d ago").
 */
export function formatRelativeTime(
  isoString: string,
  currentTimestamp?: number,
): string {
  if (!currentTimestamp) {
    return isoString.slice(0, 10);
  }
  const eventTime = new Date(isoString).getTime();
  const diffMs = currentTimestamp - eventTime;
  if (diffMs < 0) {
    return "Just now";
  }
  const minutes = Math.floor(diffMs / (1000 * 60));
  if (minutes < 1) {
    return "Just now";
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 1) {
    return `${minutes}m ago`;
  }
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
