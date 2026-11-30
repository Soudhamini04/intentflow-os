export type Role = "manager" | "member" | "viewer";

export type Availability = "available" | "busy" | "unavailable";

export type Priority = "urgent" | "high" | "medium" | "low";

export type TaskStatus =
  | "backlog"
  | "todo"
  | "in_progress"
  | "in_review"
  | "completed";

export type ProjectStatus = "planning" | "in_progress" | "completed";

export type TeamMember = {
  id: string;
  name: string;
  role: Role;
  title: string;
  email: string;
  initials: string;
  timezone: string;
  department: string;
  availability: Availability;
  maxCapacity: number; // Maximum concurrent active tasks
  currentWorkload: number; // Current active tasks assigned
};

export type Project = {
  id: string;
  key: string;
  name: string;
  description: string;
  leadId: string;
  status: ProjectStatus;
  priority: Priority;
  targetDate: string;
  startDate: string;
};

export type Task = {
  id: string;
  identifier: string;
  title: string;
  description: string;
  projectId: string;
  assigneeId: string | null; // null for unassigned tasks
  priority: Priority;
  status: TaskStatus;
  dueDate: string; // ISO YYYY-MM-DD
  estimatedHours: number;
  createdAt: string;
  updatedAt: string;
};

export type ActivityEvent = {
  id: string;
  actorId: string;
  taskId?: string;
  projectId?: string;
  type: "created" | "status_changed" | "reassigned" | "priority_changed";
  summary: string;
  timestamp: string;
};

export type WorkspaceMetrics = {
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  todoTasks: number;
  backlogTasks: number;
  overdueTasksCount: number;
  unassignedTasksCount: number;
  completionRate: number; // percentage 0-100
  totalProjects: number;
  activeProjects: number;
  averageProjectProgress: number;
  overloadedMembersCount: number;
  unavailableMembersCount: number;
};
