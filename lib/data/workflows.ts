import { createClient } from "@/lib/supabase/server";
import {
  checkMutationGateStatus,
  type MutationGateStatus,
} from "@/lib/intent/executor";
import type { WorkflowRun, WorkflowStep } from "@/lib/types";

export type WorkflowRunWithSteps = WorkflowRun & {
  planSummary?: Record<string, unknown>;
  planDigest?: string | null;
  approvedBy?: string | null;
  verificationReport?: Record<string, unknown> | null;
  snapshotDigest?: string | null;
  requiresConfirmation?: boolean;
  confirmedAt?: string | null;
  steps: Array<
    WorkflowStep & {
      actionId?: string | null;
      expectedPostcondition?: string | null;
      verificationResult?: Record<string, unknown> | null;
      cost?: number;
    }
  >;
};

export async function getWorkflowHistoryData(): Promise<{
  runs: WorkflowRunWithSteps[];
  gateStatus: MutationGateStatus;
  error: string | null;
}> {
  const supabase = await createClient();
  const gateStatus = await checkMutationGateStatus(supabase);

  if (!supabase) {
    return {
      runs: [],
      gateStatus,
      error:
        "Supabase configuration is missing or incomplete. Workflow history requires a live database connection.",
    };
  }

  try {
    const { data: runRows, error: runsError } = await supabase
      .from("workflow_runs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(20);

    if (runsError) {
      return {
        runs: [],
        gateStatus,
        error: `Failed to load workflow runs: ${runsError.message}`,
      };
    }

    const runIds = (runRows ?? []).map((r) => r.id);
    const stepsByRunId = new Map<string, WorkflowRunWithSteps["steps"]>();

    if (runIds.length > 0) {
      const { data: stepRows, error: stepsError } = await supabase
        .from("workflow_steps")
        .select("*")
        .in("run_id", runIds)
        .order("step_order", { ascending: true });

      if (stepsError) {
        return {
          runs: [],
          gateStatus,
          error: `Failed to load workflow steps: ${stepsError.message}`,
        };
      }

      for (const s of stepRows ?? []) {
        const list = stepsByRunId.get(s.run_id) ?? [];
        list.push({
          id: s.id,
          runId: s.run_id,
          stepOrder: s.step_order,
          actionName: s.action_name,
          actionId: (s as { action_id?: string | null }).action_id ?? null,
          status: s.status,
          inputPayload: (s.input_payload as Record<string, unknown>) ?? {},
          outputPayload:
            (s.output_payload as Record<string, unknown> | null) ?? null,
          errorMessage: s.error_message,
          executedAt: s.executed_at,
          expectedPostcondition:
            (s as { expected_postcondition?: string | null })
              .expected_postcondition ?? null,
          verificationResult:
            (s as { verification_result?: Record<string, unknown> | null })
              .verification_result ?? null,
          cost: (s as { cost?: number }).cost ?? 1,
        });
        stepsByRunId.set(s.run_id, list);
      }
    }

    const runs: WorkflowRunWithSteps[] = (runRows ?? []).map((r) => ({
      id: r.id,
      runNumber: r.run_number,
      objective: r.objective,
      status: r.status,
      initiatedBy: r.initiated_by,
      errorMessage: r.error_message,
      createdAt: r.created_at,
      completedAt: r.completed_at,
      planSummary:
        (r as { plan_summary?: Record<string, unknown> }).plan_summary ?? {},
      planDigest: (r as { plan_digest?: string | null }).plan_digest ?? null,
      approvedBy: (r as { approved_by?: string | null }).approved_by ?? null,
      verificationReport:
        (r as { verification_report?: Record<string, unknown> | null })
          .verification_report ?? null,
      snapshotDigest:
        (r as { snapshot_digest?: string | null }).snapshot_digest ?? null,
      requiresConfirmation:
        (r as { requires_confirmation?: boolean }).requires_confirmation ??
        false,
      confirmedAt:
        (r as { confirmed_at?: string | null }).confirmed_at ?? null,
      steps: stepsByRunId.get(r.id) ?? [],
    }));

    return {
      runs,
      gateStatus,
      error: null,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to load workflow history.";
    return {
      runs: [],
      gateStatus,
      error: message,
    };
  }
}
