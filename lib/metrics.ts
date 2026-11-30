import { DEMO_REFERENCE_DATE } from "@/lib/demo-data";
import type {
  Project,
  Task,
  TeamMember,
  WorkspaceMetrics,
} from "@/lib/types";

/**
 * Returns whether a task is overdue relative to the deterministic reference date.
 * Completed tasks are never considered overdue.
 */
export function isTaskOverdue(
  task: Task,
  referenceDate = DEMO_REFERENCE_DATE,
): boolean {
  if (task.status === "completed") {
    return false;
  }
  return task.dueDate < referenceDate;
}

/**
 * Calculates how many days a task is overdue relative to the reference date.
 * Returns 0 if not overdue.
 */
export function getDaysOverdue(
  task: Task,
  referenceDate = DEMO_REFERENCE_DATE,
): number {
  if (!isTaskOverdue(task, referenceDate)) {
    return 0;
  }
  const refTime = new Date(referenceDate).getTime();
  const dueTime = new Date(task.dueDate).getTime();
  const diffDays = Math.ceil((refTime - dueTime) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

/**
 * Calculates metrics for a specific project.
 */
export function getProjectProgress(
  projectId: string,
  tasks: Task[],
): {
  total: number;
  completed: number;
  inProgress: number;
  todo: number;
  backlog: number;
  overdue: number;
  progressPercentage: number;
} {
  const projectTasks = tasks.filter((t) => t.projectId === projectId);
  const total = projectTasks.length;
  if (total === 0) {
    return {
      total: 0,
      completed: 0,
      inProgress: 0,
      todo: 0,
      backlog: 0,
      overdue: 0,
      progressPercentage: 0,
    };
  }

  const completed = projectTasks.filter((t) => t.status === "completed").length;
  const inProgress = projectTasks.filter((t) => t.status === "in_progress" || t.status === "in_review").length;
  const todo = projectTasks.filter((t) => t.status === "todo").length;
  const backlog = projectTasks.filter((t) => t.status === "backlog").length;
  const overdue = projectTasks.filter((t) => isTaskOverdue(t)).length;
  const progressPercentage = Math.round((completed / total) * 100);

  return {
    total,
    completed,
    inProgress,
    todo,
    backlog,
    overdue,
    progressPercentage,
  };
}

/**
 * Computes live workload for a team member based on tasks assigned.
 */
export function getMemberWorkload(
  member: TeamMember,
  tasks: Task[],
): {
  assignedCount: number;
  activeCount: number;
  completedCount: number;
  overdueCount: number;
  capacityUtilization: number; // percentage of maxCapacity
  isOverloaded: boolean;
} {
  const memberTasks = tasks.filter((t) => t.assigneeId === member.id);
  const completedCount = memberTasks.filter((t) => t.status === "completed").length;
  const activeCount = memberTasks.filter(
    (t) => t.status === "in_progress" || t.status === "in_review" || t.status === "todo",
  ).length;
  const overdueCount = memberTasks.filter((t) => isTaskOverdue(t)).length;

  const capacityUtilization =
    member.maxCapacity > 0
      ? Math.round((activeCount / member.maxCapacity) * 100)
      : 0;

  const isOverloaded = activeCount > member.maxCapacity;

  return {
    assignedCount: memberTasks.length,
    activeCount,
    completedCount,
    overdueCount,
    capacityUtilization,
    isOverloaded,
  };
}

/**
 * Computes high-level workspace summary metrics.
 */
export function getWorkspaceMetrics(
  tasks: Task[],
  projects: Project[],
  members: TeamMember[],
): WorkspaceMetrics {
  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.status === "completed").length;
  const inProgressTasks = tasks.filter(
    (t) => t.status === "in_progress" || t.status === "in_review",
  ).length;
  const todoTasks = tasks.filter((t) => t.status === "todo").length;
  const backlogTasks = tasks.filter((t) => t.status === "backlog").length;
  const overdueTasksCount = tasks.filter((t) => isTaskOverdue(t)).length;
  const unassignedTasksCount = tasks.filter((t) => !t.assigneeId).length;

  const completionRate =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const totalProjects = projects.length;
  const activeProjects = projects.filter(
    (p) => p.status === "in_progress" || p.status === "planning",
  ).length;

  let totalProgress = 0;
  for (const project of projects) {
    const { progressPercentage } = getProjectProgress(project.id, tasks);
    totalProgress += progressPercentage;
  }
  const averageProjectProgress =
    totalProjects > 0 ? Math.round(totalProgress / totalProjects) : 0;

  let overloadedMembersCount = 0;
  let unavailableMembersCount = 0;

  for (const member of members) {
    if (member.availability === "unavailable") {
      unavailableMembersCount++;
    }
    const { isOverloaded } = getMemberWorkload(member, tasks);
    if (isOverloaded || member.currentWorkload > member.maxCapacity) {
      overloadedMembersCount++;
    }
  }

  return {
    totalTasks,
    completedTasks,
    inProgressTasks,
    todoTasks,
    backlogTasks,
    overdueTasksCount,
    unassignedTasksCount,
    completionRate,
    totalProjects,
    activeProjects,
    averageProjectProgress,
    overloadedMembersCount,
    unavailableMembersCount,
  };
}
