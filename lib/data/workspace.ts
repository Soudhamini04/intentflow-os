import { createClient } from "@/lib/supabase/server";
import type {
  AuditLogEntry,
  Project,
  Task,
  TeamMember,
} from "@/lib/types";

export type WorkspaceDataResult = {
  projects: Project[];
  tasks: Task[];
  members: TeamMember[];
  isPersisted: boolean;
  error?: string | null;
};

export async function getWorkspaceData(): Promise<WorkspaceDataResult> {
  const supabase = await createClient();

  // Do not silently fall back to mock data when Supabase configuration is missing
  if (!supabase) {
    return {
      projects: [],
      tasks: [],
      members: [],
      isPersisted: false,
      error:
        "Supabase configuration is missing or incomplete. Please ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are configured.",
    };
  }

  try {
    // 1. Fetch projects
    const { data: dbProjects, error: projectsError } = await supabase
      .from("projects")
      .select("*")
      .order("created_at", { ascending: true });

    if (projectsError) {
      return {
        projects: [],
        tasks: [],
        members: [],
        isPersisted: true,
        error: `Failed to load projects: ${projectsError.message}`,
      };
    }

    // 2. Fetch team members with dynamically derived workload from incomplete tasks
    const { data: dbMembers, error: membersError } = await supabase
      .from("team_members_with_workload")
      .select("*")
      .order("created_at", { ascending: true });

    if (membersError) {
      return {
        projects: [],
        tasks: [],
        members: [],
        isPersisted: true,
        error: `Failed to load team members: ${membersError.message}`,
      };
    }

    // 3. Fetch tasks
    const { data: dbTasks, error: tasksError } = await supabase
      .from("tasks")
      .select("*")
      .order("due_date", { ascending: true });

    if (tasksError) {
      return {
        projects: [],
        tasks: [],
        members: [],
        isPersisted: true,
        error: `Failed to load tasks: ${tasksError.message}`,
      };
    }

    // If tables exist but are empty (migration executed without seed), return empty dataset
    const projects: Project[] = (dbProjects || []).map((p) => ({
      id: p.id,
      key: p.key,
      name: p.name,
      description: p.description,
      leadId: p.lead_id,
      status: p.status,
      priority: p.priority,
      startDate: p.start_date,
      targetDate: p.target_date,
    }));

    const members: TeamMember[] = (dbMembers || []).map((m) => ({
      id: m.id,
      name: m.name,
      role: "member", // Role is separated into profiles
      title: m.title,
      email: m.email,
      initials: m.initials,
      timezone: m.timezone,
      department: m.department,
      availability: m.availability,
      maxCapacity: m.max_capacity,
      currentWorkload: m.current_workload ?? 0,
      isAssignable: m.is_assignable ?? true,
    }));

    const tasks: Task[] = (dbTasks || []).map((t) => ({
      id: t.id,
      identifier: t.identifier,
      title: t.title,
      description: t.description,
      projectId: t.project_id,
      assigneeId: t.assignee_id,
      priority: t.priority,
      status: t.status,
      dueDate: t.due_date,
      estimatedHours: t.estimated_hours,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
    }));

    return {
      projects,
      tasks,
      members,
      isPersisted: true,
      error: null,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown database connection error";
    // Never silently fall back on database query failure
    return {
      projects: [],
      tasks: [],
      members: [],
      isPersisted: true,
      error: `Database connection error: ${message}`,
    };
  }
}

export async function getLiveAuditLogs(): Promise<{
  logs: AuditLogEntry[];
  error?: string | null;
}> {
  const supabase = await createClient();

  if (!supabase) {
    return {
      logs: [],
      error:
        "Supabase configuration is missing or incomplete. Please ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY are configured.",
    };
  }

  try {
    const { data, error } = await supabase
      .from("audit_logs")
      .select("*")
      .order("timestamp", { ascending: false })
      .limit(50);

    if (error) {
      return { logs: [], error: error.message };
    }

    const logs: AuditLogEntry[] = (data || []).map((l) => ({
      id: l.id,
      timestamp: l.timestamp,
      actorId: l.actor_id,
      actorEmail: l.actor_email,
      actorRole: l.actor_role,
      actionType: l.action_type,
      targetType: l.target_type,
      targetId: l.target_id,
      payloadDiff: (l.payload_diff as Record<string, unknown>) || {},
      outcomeStatus: l.outcome_status,
    }));

    return { logs, error: null };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load audit logs";
    return { logs: [], error: message };
  }
}
