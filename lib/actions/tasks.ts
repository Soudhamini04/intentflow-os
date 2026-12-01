"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { TaskStatus } from "@/lib/types";

export type MutationResult = {
  success: boolean;
  message?: string;
  error?: string;
};

/**
 * Reassigns a task via the controlled transactional database function `reassign_task`.
 * Atomically validates caller role (Manager), locks target developer row,
 * verifies availability & capacity limits, and records the audit log in the same transaction.
 */
export async function reassignTaskAction(
  taskId: string,
  newAssigneeId: string | null,
): Promise<MutationResult> {
  const supabase = await createClient();

  if (!supabase) {
    return {
      success: false,
      error: "Database is not connected. Action cannot be executed.",
    };
  }

  try {
    const { error } = await supabase.rpc("reassign_task", {
      p_task_id: taskId,
      p_new_assignee_id: newAssigneeId,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/");
    revalidatePath("/tasks");
    revalidatePath("/team");
    revalidatePath("/audit");

    return {
      success: true,
      message: `Task reassigned successfully. Audit event recorded.`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unexpected reassignment error";
    return { success: false, error: message };
  }
}

/**
 * Updates task status and logs an audit record.
 * RLS and database triggers enforce that Members can only update permitted fields on their own tasks.
 */
export async function updateTaskStatusAction(
  taskId: string,
  newStatus: TaskStatus,
): Promise<MutationResult> {
  const supabase = await createClient();

  if (!supabase) {
    return {
      success: false,
      error: "Database is not connected. Action cannot be executed.",
    };
  }

  try {
    // Perform update (guarded by database triggers: trg_enforce_task_column_permissions,
    // trg_validate_task_mutation, and atomic audit trigger trg_audit_task_status_change)
    const { error: updateError } = await supabase
      .from("tasks")
      .update({ status: newStatus, updated_at: new Date().toISOString() })
      .eq("id", taskId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    revalidatePath("/");
    revalidatePath("/tasks");
    revalidatePath("/projects");
    revalidatePath("/audit");

    return { success: true, message: "Task status updated successfully." };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unexpected status update error";
    return { success: false, error: message };
  }
}
