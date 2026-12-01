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

export type WorkflowStatus =
  | "pending"
  | "planning"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export type WorkflowStepStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "skipped";

export type Profile = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  teamMemberId: string | null;
  createdAt: string;
  updatedAt: string;
};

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
  currentWorkload: number; // Derived from all non-completed tasks (status != 'completed')
  isAssignable?: boolean; // Whether member can be assigned technical developer tasks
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

export type AuditLogEntry = {
  id: string;
  timestamp: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  actionType: string;
  targetType: string;
  targetId: string | null;
  payloadDiff: Record<string, unknown>;
  outcomeStatus: string;
};

export type WorkflowRun = {
  id: string;
  runNumber: number;
  objective: string;
  status: WorkflowStatus;
  initiatedBy: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
};

export type WorkflowStep = {
  id: string;
  runId: string;
  stepOrder: number;
  actionName: string;
  status: WorkflowStepStatus;
  inputPayload: Record<string, unknown>;
  outputPayload: Record<string, unknown> | null;
  errorMessage: string | null;
  executedAt: string | null;
};

export type WorkspaceMetrics = {
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  inReviewTasks: number;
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
