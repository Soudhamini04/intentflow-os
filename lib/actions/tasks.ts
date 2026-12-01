"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUserContext } from "@/lib/data/auth";
import { createClient } from "@/lib/supabase/server";
import type { Priority, TaskStatus } from "@/lib/types";

export type MutationResult = {
  success: boolean;
  message?: string;
  error?: string;
};

const ReassignTaskSchema = z.object({
  taskId: z.string().uuid("Invalid task ID."),
  newAssigneeId: z.string().uuid("Invalid assignee ID.").nullable(),
});

const TaskStatusSchema = z.enum([
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "completed",
]);

const TaskPrioritySchema = z.enum(["urgent", "high", "medium", "low"]);

const UpdateTaskStatusSchema = z.object({
  taskId: z.string().uuid("Invalid task ID."),
  newStatus: TaskStatusSchema,
});

const UpdateTaskSchema = z.object({
  taskId: z.string().uuid("Invalid task ID."),
  title: z
    .string()
    .trim()
    .min(1, "Task title cannot be empty.")
    .max(200, "Task title cannot exceed 200 characters.")
    .optional(),
  description: z
    .string()
    .trim()
    .max(4000, "Description cannot exceed 4000 characters.")
    .optional(),
  priority: TaskPrioritySchema.optional(),
  status: TaskStatusSchema.optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Due date must use YYYY-MM-DD format.")
    .optional(),
  estimatedHours: z
    .number()
    .int("Estimated hours must be a whole number.")
    .min(0, "Estimated hours cannot be negative.")
    .max(1000, "Estimated hours cannot exceed 1000.")
    .optional(),
});

export type UpdateTaskInput = {
  taskId: string;
  title?: string;
  description?: string;
  priority?: Priority;
  status?: TaskStatus;
  dueDate?: string;
  estimatedHours?: number;
};

function revalidateWorkspaceRoutes() {
  revalidatePath("/");
  revalidatePath("/tasks");
  revalidatePath("/projects");
  revalidatePath("/team");
  revalidatePath("/audit");
}

/**
 * Reassigns a task via the controlled transactional database function `reassign_task`.
 * Atomically validates caller role (Manager), locks target developer row,
 * verifies availability & capacity limits, and records the audit log in the same transaction.
 */
export async function reassignTaskAction(
  taskId: string,
  newAssigneeId: string | null,
): Promise<MutationResult> {
  const parsed = ReassignTaskSchema.safeParse({ taskId, newAssigneeId });
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid reassignment request.",
    };
  }

  const userContext = await getCurrentUserContext();
  if (!userContext.isAuthenticated || !userContext.profile) {
    return {
      success: false,
      error: "Authentication with an active workspace profile is required.",
    };
  }

  if (userContext.role !== "manager") {
    return {
      success: false,
      error: "Only workspace Managers can reassign tasks.",
    };
  }

  const supabase = await createClient();
  if (!supabase) {
    return {
      success: false,
      error: "Database is not connected. Action cannot be executed.",
    };
  }

  try {
    const { error } = await supabase.rpc("reassign_task", {
      p_task_id: parsed.data.taskId,
      p_new_assignee_id: parsed.data.newAssigneeId,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateWorkspaceRoutes();

    return {
      success: true,
      message: "Task reassigned successfully. Audit event recorded.",
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Unexpected reassignment error";
    return { success: false, error: message };
  }
}

/**
 * Updates task status and relies on RLS, column-permission triggers, and atomic audit triggers.
 */
export async function updateTaskStatusAction(
  taskId: string,
  newStatus: TaskStatus,
): Promise<MutationResult> {
  const parsed = UpdateTaskStatusSchema.safeParse({ taskId, newStatus });
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid status update request.",
    };
  }

  const userContext = await getCurrentUserContext();
  if (!userContext.isAuthenticated || !userContext.profile) {
    return {
      success: false,
      error: "Authentication with an active workspace profile is required.",
    };
  }

  if (userContext.role === "viewer") {
    return {
      success: false,
      error: "Viewers have read-only access and cannot modify tasks.",
    };
  }

  const supabase = await createClient();
  if (!supabase) {
    return {
      success: false,
      error: "Database is not connected. Action cannot be executed.",
    };
  }

  try {
    // Guarded by RLS policy tasks_update_authenticated, trg_enforce_task_column_permissions,
    // trg_validate_task_mutation, and atomic audit trigger.
    const { data, error: updateError } = await supabase
      .from("tasks")
      .update({
        status: parsed.data.newStatus,
      })
      .eq("id", parsed.data.taskId)
      .select("id")
      .maybeSingle();

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    if (!data) {
      return {
        success: false,
        error:
          "Status update was denied by workspace permissions or the task was not found.",
      };
    }

    revalidateWorkspaceRoutes();

    return {
      success: true,
      message: "Task status updated successfully. Audit event recorded.",
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Unexpected status update error";
    return { success: false, error: message };
  }
}

/**
 * Updates permitted task fields (excluding assignee_id, which must use reassignTaskAction).
 * Manager: title, description, priority, status, dueDate, estimatedHours.
 * Member: status, description, estimatedHours on own assigned tasks only.
 * Viewer: rejected fail-closed.
 */
export async function updateTaskAction(
  input: UpdateTaskInput,
): Promise<MutationResult> {
  const parsed = UpdateTaskSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid task update payload.",
    };
  }

  const userContext = await getCurrentUserContext();
  if (!userContext.isAuthenticated || !userContext.profile) {
    return {
      success: false,
      error: "Authentication with an active workspace profile is required.",
    };
  }

  if (userContext.role === "viewer") {
    return {
      success: false,
      error: "Viewers have read-only access and cannot modify tasks.",
    };
  }

  const { taskId, title, description, priority, status, dueDate, estimatedHours } =
    parsed.data;

  if (userContext.role === "member") {
    if (
      title !== undefined ||
      priority !== undefined ||
      dueDate !== undefined
    ) {
      return {
        success: false,
        error:
          "Members may only update status, description, and estimated hours on their own assigned tasks.",
      };
    }
    if (!userContext.profile.teamMemberId) {
      return {
        success: false,
        error: "Your account is not linked to a workspace team member.",
      };
    }
  }

  const dbPatch: Record<string, unknown> = {};
  if (userContext.role === "manager") {
    if (title !== undefined) dbPatch.title = title;
    if (priority !== undefined) dbPatch.priority = priority;
    if (dueDate !== undefined) dbPatch.due_date = dueDate;
  }
  if (description !== undefined) dbPatch.description = description;
  if (status !== undefined) dbPatch.status = status;
  if (estimatedHours !== undefined) dbPatch.estimated_hours = estimatedHours;

  if (Object.keys(dbPatch).length === 0) {
    return {
      success: false,
      error: "No permitted field changes were provided.",
    };
  }

  const supabase = await createClient();
  if (!supabase) {
    return {
      success: false,
      error: "Database is not connected. Action cannot be executed.",
    };
  }

  try {
    const { data, error: updateError } = await supabase
      .from("tasks")
      .update(dbPatch)
      .eq("id", taskId)
      .select("id")
      .maybeSingle();

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    if (!data) {
      return {
        success: false,
        error:
          "Task update was denied by workspace permissions or the task was not found.",
      };
    }

    revalidateWorkspaceRoutes();

    return {
      success: true,
      message: "Task changes saved and verified in database.",
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Unexpected task update error";
    return { success: false, error: message };
  }
}
