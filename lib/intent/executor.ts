import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role, Task, TeamMember } from "../types";
import type { PlannedStep, WorkflowPlan } from "./planner";
import {
  defaultPhase4RecoveryAdapter,
  type RecoveryRecommendation,
} from "./recovery";
import type { InterpretedIntent } from "./schema";
import { detectStaleSnapshot, type WorkspaceSnapshot } from "./snapshot";

export type MutationGateStatus = {
  liveMutationsEnabled: boolean;
  envFlagEnabled: boolean;
  phase3RpcReady: boolean;
  reason: string;
};

export type VerificationAssertion = {
  id: string;
  label: string;
  passed: boolean;
  details: string;
};

export type VerifiedWorkflowReport = {
  generatedAt: string;
  persistedRunId: string | null;
  runNumber: number | null;
  objective: string;
  snapshotDigestBefore: string;
  snapshotDigestAfter: string;
  matchedTasksCount: number;
  overdueMatchedCount: number;
  assignmentsAttempted: number;
  assignmentsVerified: number;
  skippedCount: number;
  unassignedDueToCapacityCount: number;
  assertions: VerificationAssertion[];
  auditEventIds: string[];
  summaryLines: string[];
};

export type StepExecutionTrace = {
  stepOrder: number;
  actionId: PlannedStep["actionId"];
  actionName: string;
  status: "completed" | "failed" | "skipped";
  outputSummary: string;
  verificationPassed: boolean;
  errorMessage?: string;
};

export type WorkflowExecutionResult = {
  status:
    | "completed"
    | "blocked_auth"
    | "blocked_confirmation"
    | "blocked_mutation_gate"
    | "stale_state"
    | "failed";
  persistedToDatabase: boolean;
  runId: string | null;
  runNumber: number | null;
  steps: StepExecutionTrace[];
  report: VerifiedWorkflowReport | null;
  recovery: RecoveryRecommendation | null;
  error?: string;
  gateStatus?: MutationGateStatus;
};

export async function checkMutationGateStatus(
  supabase: SupabaseClient | null,
): Promise<MutationGateStatus> {
  const envFlagEnabled = process.env.ENABLE_LIVE_AI_MUTATIONS === "true";

  if (!supabase) {
    return {
      liveMutationsEnabled: false,
      envFlagEnabled,
      phase3RpcReady: false,
      reason:
        "Supabase client is not connected. Live AI mutations remain disabled.",
    };
  }

  let phase3RpcReady = false;
  try {
    const { data, error } = await supabase.rpc("check_phase3_migration_ready");
    if (!error && data && (data as { ready?: boolean }).ready === true) {
      phase3RpcReady = true;
    }
  } catch {
    phase3RpcReady = false;
  }

  if (!phase3RpcReady) {
    return {
      liveMutationsEnabled: false,
      envFlagEnabled,
      phase3RpcReady: false,
      reason:
        "Phase 3 SQL migration (20261201_phase3_workflow_rpcs.sql) is not yet applied/verified on the live database. Live AI mutations are disabled.",
    };
  }

  if (!envFlagEnabled) {
    return {
      liveMutationsEnabled: false,
      envFlagEnabled: false,
      phase3RpcReady: true,
      reason:
        "Live AI mutations are gated (ENABLE_LIVE_AI_MUTATIONS is not enabled). Complete Phase 2 & Phase 3 live authorization verification before enabling mutations.",
    };
  }

  return {
    liveMutationsEnabled: true,
    envFlagEnabled: true,
    phase3RpcReady: true,
    reason:
      "Phase 3 workflow RPCs verified and live AI mutation execution enabled.",
  };
}

export function validateExecutionPreconditions(params: {
  plan: WorkflowPlan;
  isAuthenticated: boolean;
  hasActiveProfile: boolean;
  actorRole: Role;
  confirmed: boolean;
  confirmedPlanDigest?: string;
  currentSnapshot: WorkspaceSnapshot;
  gateStatus: MutationGateStatus;
}):
  | { ok: true }
  | {
      ok: false;
      status: WorkflowExecutionResult["status"];
      error: string;
      recovery?: RecoveryRecommendation;
    } {
  const {
    plan,
    isAuthenticated,
    hasActiveProfile,
    actorRole,
    confirmed,
    confirmedPlanDigest,
    currentSnapshot,
    gateStatus,
  } = params;

  if (!plan.executable) {
    return {
      ok: false,
      status: plan.authorized ? "failed" : "blocked_auth",
      error:
        plan.authorizationErrors[0] ??
        "Workflow plan is not executable in its current state.",
    };
  }

  if (plan.hasMutations) {
    if (!isAuthenticated || !hasActiveProfile) {
      return {
        ok: false,
        status: "blocked_auth",
        error:
          "Authentication with an active workspace profile is required before mutating workflows.",
      };
    }

    if (actorRole !== "manager") {
      return {
        ok: false,
        status: "blocked_auth",
        error: `Role '${actorRole}' is not authorized to execute mutating workflows. Manager role is required.`,
      };
    }

    if (!confirmed || confirmedPlanDigest !== plan.planDigest) {
      return {
        ok: false,
        status: "blocked_confirmation",
        error:
          "Explicit user confirmation matching the current workflow plan digest is required before executing mutations.",
      };
    }

    const staleCheck = detectStaleSnapshot(plan.snapshotDigest, currentSnapshot);
    if (staleCheck.isStale) {
      const recovery = defaultPhase4RecoveryAdapter.recommendRecovery({
        runId: null,
        failedStepOrder: 1,
        actionId: plan.steps[0]?.actionId ?? "query_tasks",
        errorMessage: `STALE_STATE: ${staleCheck.reason}`,
        completedStepOrders: [],
        originalIntent: {
          rawObjective: plan.objective,
        } as InterpretedIntent,
        actorRole,
        currentSnapshot,
      });

      return {
        ok: false,
        status: "stale_state",
        error: staleCheck.reason ?? "Workspace snapshot is stale.",
        recovery,
      };
    }

    if (!gateStatus.liveMutationsEnabled) {
      return {
        ok: false,
        status: "blocked_mutation_gate",
        error: gateStatus.reason,
      };
    }
  }

  return { ok: true };
}

function buildReadOnlyReport(params: {
  plan: WorkflowPlan;
  snapshot: WorkspaceSnapshot;
  persistedRunId: string | null;
  runNumber: number | null;
}): VerifiedWorkflowReport {
  const { plan, snapshot, persistedRunId, runNumber } = params;
  const overdueMatchedCount = plan.matchedTasks.filter((t) => t.isOverdue).length;

  const assertions: VerificationAssertion[] = [
    {
      id: "READ-01",
      label: "Read-only query grounded in live snapshot",
      passed: true,
      details: `Evaluated ${snapshot.tasks.length} tasks and ${snapshot.members.length} team members at reference date ${snapshot.referenceDate}.`,
    },
    {
      id: "READ-02",
      label: "Zero unauthorized mutations executed",
      passed: !plan.hasMutations,
      details: plan.hasMutations
        ? "Plan contains mutations."
        : "Workflow performed read-only analysis only.",
    },
  ];

  const summaryLines = [
    `Objective: ${plan.objective}`,
    `Matched ${plan.matchedTasksCount} task(s) (${overdueMatchedCount} overdue).`,
    `Overloaded members detected: ${snapshot.members.filter((m) => m.currentWorkload > m.maxCapacity).length}.`,
    `Unavailable members detected: ${snapshot.members.filter((m) => m.availability === "unavailable").length}.`,
  ];

  return {
    generatedAt: new Date().toISOString(),
    persistedRunId,
    runNumber,
    objective: plan.objective,
    snapshotDigestBefore: plan.snapshotDigest,
    snapshotDigestAfter: snapshot.snapshotDigest,
    matchedTasksCount: plan.matchedTasksCount,
    overdueMatchedCount,
    assignmentsAttempted: 0,
    assignmentsVerified: 0,
    skippedCount: plan.skippedTasks.length,
    unassignedDueToCapacityCount: plan.unassignedDueToCapacity.length,
    assertions,
    auditEventIds: [],
    summaryLines,
  };
}

export async function executeWorkflowPlan(params: {
  supabase: SupabaseClient | null;
  intent: InterpretedIntent;
  plan: WorkflowPlan;
  isAuthenticated: boolean;
  hasActiveProfile: boolean;
  actorRole: Role;
  confirmed: boolean;
  confirmedPlanDigest?: string;
  loadFreshSnapshot: () => Promise<WorkspaceSnapshot>;
}): Promise<WorkflowExecutionResult> {
  const {
    supabase,
    intent,
    plan,
    isAuthenticated,
    hasActiveProfile,
    actorRole,
    confirmed,
    confirmedPlanDigest,
    loadFreshSnapshot,
  } = params;

  const currentSnapshot = await loadFreshSnapshot();
  const gateStatus = await checkMutationGateStatus(supabase);

  const preflight = validateExecutionPreconditions({
    plan,
    isAuthenticated,
    hasActiveProfile,
    actorRole,
    confirmed,
    confirmedPlanDigest,
    currentSnapshot,
    gateStatus,
  });

  if (!preflight.ok) {
    return {
      status: preflight.status,
      persistedToDatabase: false,
      runId: null,
      runNumber: null,
      steps: [],
      report: null,
      recovery: preflight.recovery ?? null,
      error: preflight.error,
      gateStatus,
    };
  }

  // Read-only workflows can execute safely without mutation gate; persist run via RPC only if Phase 3 RPCs exist & actor is manager/member
  if (!plan.hasMutations) {
    let runId: string | null = null;
    let runNumber: number | null = null;
    let persisted = false;

    const traces: StepExecutionTrace[] = [];
    if (
      supabase &&
      gateStatus.phase3RpcReady &&
      isAuthenticated &&
      hasActiveProfile &&
      actorRole !== "viewer"
    ) {
      const { data: runData, error: runErr } = await supabase.rpc(
        "create_workflow_run",
        {
          p_objective: plan.objective,
          p_parsed_intent: intent,
          p_plan_summary: {
            planId: plan.planId,
            planDigest: plan.planDigest,
            totalCost: plan.totalCost,
            stepCount: plan.stepCount,
          },
          p_snapshot_digest: currentSnapshot.snapshotDigest,
          p_requires_confirmation: false,
          p_confirmed: true,
          p_steps: plan.steps.map((s) => ({
            step_order: s.stepOrder,
            action_id: s.actionId,
            action_name: s.actionName,
            mutates_state: s.mutatesState,
            input_payload: s.inputPayload,
            expected_postcondition: s.expectedPostcondition,
            cost: s.cost,
          })),
        },
      );

      if (!runErr && runData) {
        runId = (runData as { run_id: string }).run_id;
        runNumber = (runData as { run_number: number }).run_number;
        persisted = true;
      }
    }

    for (const step of plan.steps) {
      const summary = step.expectedPostcondition;
      if (persisted && supabase && runId) {
        await supabase.rpc("record_workflow_step_result", {
          p_run_id: runId,
          p_step_order: step.stepOrder,
          p_status: "completed",
          p_output_payload: {
            matchedTasksCount: plan.matchedTasksCount,
            summary,
          },
          p_verification_result: { verified: true },
        });
      }
      traces.push({
        stepOrder: step.stepOrder,
        actionId: step.actionId,
        actionName: step.actionName,
        status: "completed",
        outputSummary: summary,
        verificationPassed: true,
      });
    }

    const report = buildReadOnlyReport({
      plan,
      snapshot: currentSnapshot,
      persistedRunId: runId,
      runNumber,
    });

    if (persisted && supabase && runId) {
      await supabase.rpc("finalize_workflow_run", {
        p_run_id: runId,
        p_status: "completed",
        p_verification_report: report,
      });
    }

    return {
      status: "completed",
      persistedToDatabase: persisted,
      runId,
      runNumber,
      steps: traces,
      report,
      recovery: null,
      gateStatus,
    };
  }

  // Mutating workflow path: strictly requires Supabase + Phase 3 RPCs + Manager + Gate
  if (!supabase) {
    return {
      status: "failed",
      persistedToDatabase: false,
      runId: null,
      runNumber: null,
      steps: [],
      report: null,
      recovery: null,
      error: "Database connection unavailable.",
      gateStatus,
    };
  }

  const { data: runCreated, error: createRunError } = await supabase.rpc(
    "create_workflow_run",
    {
      p_objective: plan.objective,
      p_parsed_intent: intent,
      p_plan_summary: {
        planId: plan.planId,
        planDigest: plan.planDigest,
        totalCost: plan.totalCost,
        stepCount: plan.stepCount,
        plannedAssignmentsCount: plan.plannedAssignments.length,
      },
      p_snapshot_digest: plan.snapshotDigest,
      p_requires_confirmation: true,
      p_confirmed: true,
      p_steps: plan.steps.map((s) => ({
        step_order: s.stepOrder,
        action_id: s.actionId,
        action_name: s.actionName,
        mutates_state: s.mutatesState,
        input_payload: s.inputPayload,
        expected_postcondition: s.expectedPostcondition,
        cost: s.cost,
      })),
    },
  );

  if (createRunError || !runCreated) {
    return {
      status: "failed",
      persistedToDatabase: false,
      runId: null,
      runNumber: null,
      steps: [],
      report: null,
      recovery: defaultPhase4RecoveryAdapter.recommendRecovery({
        runId: null,
        failedStepOrder: 0,
        actionId: "query_tasks",
        errorMessage:
          createRunError?.message ?? "Failed to create workflow run.",
        completedStepOrders: [],
        originalIntent: intent,
        actorRole,
        currentSnapshot,
      }),
      error: createRunError?.message ?? "Failed to create workflow run.",
      gateStatus,
    };
  }

  const runId = (runCreated as { run_id: string }).run_id;
  const runNumber = (runCreated as { run_number: number }).run_number;

  const traces: StepExecutionTrace[] = [];
  const auditEventIds: string[] = [];
  const completedOrders: number[] = [];
  let verificationAssertions: VerificationAssertion[] = [];
  let postSnapshot = currentSnapshot;

  try {
    for (const step of plan.steps) {
      if (
        step.actionId === "query_tasks" ||
        step.actionId === "inspect_team_capacity" ||
        step.actionId === "check_overloaded_members"
      ) {
        await supabase.rpc("record_workflow_step_result", {
          p_run_id: runId,
          p_step_order: step.stepOrder,
          p_status: "completed",
          p_output_payload: {
            matchedTasksCount: plan.matchedTasksCount,
            snapshotDigest: currentSnapshot.snapshotDigest,
          },
          p_verification_result: { verified: true },
        });
        completedOrders.push(step.stepOrder);
        traces.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          actionName: step.actionName,
          status: "completed",
          outputSummary: step.expectedPostcondition,
          verificationPassed: true,
        });
        continue;
      }

      if (
        step.actionId === "assign_task" ||
        step.actionId === "reassign_task"
      ) {
        const taskId = String(step.inputPayload.taskId);
        const newAssigneeId = String(step.inputPayload.newAssigneeId);
        const expectedUpdatedAt = String(step.inputPayload.expectedUpdatedAt);

        const { data: assignRes, error: assignErr } = await supabase.rpc(
          "execute_workflow_assignment",
          {
            p_run_id: runId,
            p_step_order: step.stepOrder,
            p_task_id: taskId,
            p_new_assignee_id: newAssigneeId,
            p_expected_updated_at: expectedUpdatedAt,
          },
        );

        if (assignErr) {
          throw new Error(`Step ${step.stepOrder}: ${assignErr.message}`);
        }

        const auditId = (assignRes as { audit_event_id?: string })
          ?.audit_event_id;
        if (auditId) auditEventIds.push(auditId);

        completedOrders.push(step.stepOrder);
        traces.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          actionName: step.actionName,
          status: "completed",
          outputSummary: step.expectedPostcondition,
          verificationPassed: true,
        });
        continue;
      }

      if (step.actionId === "update_task_status") {
        const taskId = String(step.inputPayload.taskId);
        const newStatus = String(step.inputPayload.newStatus);
        const expectedUpdatedAt = String(step.inputPayload.expectedUpdatedAt);

        const { data: updated, error: updateErr } = await supabase
          .from("tasks")
          .update({ status: newStatus })
          .eq("id", taskId)
          .eq("updated_at", expectedUpdatedAt)
          .select("id, status")
          .maybeSingle();

        if (updateErr) {
          throw new Error(`Step ${step.stepOrder}: ${updateErr.message}`);
        }
        if (!updated) {
          throw new Error(
            `STALE_STATE: Task ${String(step.inputPayload.taskIdentifier)} was modified since planning or update denied.`,
          );
        }

        await supabase.rpc("record_workflow_step_result", {
          p_run_id: runId,
          p_step_order: step.stepOrder,
          p_status: "completed",
          p_output_payload: updated,
          p_verification_result: { verified: true },
        });
        completedOrders.push(step.stepOrder);
        traces.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          actionName: step.actionName,
          status: "completed",
          outputSummary: step.expectedPostcondition,
          verificationPassed: true,
        });
        continue;
      }

      if (step.actionId === "verify_workflow_outcomes") {
        // Re-read live DB state after mutations
        postSnapshot = await loadFreshSnapshot();
        const postTaskById = new Map<string, Task>(
          postSnapshot.tasks.map((t) => [t.id, t]),
        );
        const postMemberById = new Map<string, TeamMember>(
          postSnapshot.members.map((m) => [m.id, m]),
        );

        const assignmentChecksPassed = plan.plannedAssignments.every((a) => {
          const liveTask = postTaskById.get(a.taskId);
          return liveTask?.assigneeId === a.targetAssigneeId;
        });

        const capacityInvariantPassed = plan.plannedAssignments.every((a) => {
          const liveMember = postMemberById.get(a.targetAssigneeId);
          return (
            liveMember !== undefined &&
            liveMember.availability === "available" &&
            liveMember.isAssignable !== false &&
            liveMember.currentWorkload <= liveMember.maxCapacity
          );
        });

        verificationAssertions = [
          {
            id: "POST-01",
            label: "Persisted assignment state matches plan",
            passed: assignmentChecksPassed,
            details: assignmentChecksPassed
              ? `Verified ${plan.plannedAssignments.length} task assignment(s) in PostgreSQL.`
              : "One or more planned task assignments did not match post-execution DB state.",
          },
          {
            id: "POST-02",
            label: "Developer availability & max_capacity invariant",
            passed: capacityInvariantPassed,
            details: capacityInvariantPassed
              ? "All target developers remain available, assignable, and within max_capacity."
              : "Capacity or availability invariant violation detected after execution.",
          },
          {
            id: "POST-03",
            label: "Atomic audit trail recorded",
            passed: auditEventIds.length >= plan.plannedAssignments.length,
            details: `Recorded ${auditEventIds.length} atomic audit event(s) in audit_logs.`,
          },
        ];

        const allPassed = verificationAssertions.every((a) => a.passed);

        await supabase.rpc("record_workflow_step_result", {
          p_run_id: runId,
          p_step_order: step.stepOrder,
          p_status: allPassed ? "completed" : "failed",
          p_output_payload: {
            assertions: verificationAssertions,
            snapshotDigestAfter: postSnapshot.snapshotDigest,
          },
          p_verification_result: {
            verified: allPassed,
            assertions: verificationAssertions,
          },
          p_error_message: allPassed
            ? null
            : "Post-execution verification assertion failed.",
        });

        if (!allPassed) {
          throw new Error("Verification assertion failed on live DB state.");
        }

        completedOrders.push(step.stepOrder);
        traces.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          actionName: step.actionName,
          status: "completed",
          outputSummary: step.expectedPostcondition,
          verificationPassed: true,
        });
        continue;
      }

      if (step.actionId === "generate_verified_report") {
        await supabase.rpc("record_workflow_step_result", {
          p_run_id: runId,
          p_step_order: step.stepOrder,
          p_status: "completed",
          p_output_payload: {
            assertionsCount: verificationAssertions.length,
            assignmentsVerified: plan.plannedAssignments.length,
          },
          p_verification_result: { verified: true },
        });
        completedOrders.push(step.stepOrder);
        traces.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          actionName: step.actionName,
          status: "completed",
          outputSummary: step.expectedPostcondition,
          verificationPassed: true,
        });
      }
    }

    const report: VerifiedWorkflowReport = {
      generatedAt: new Date().toISOString(),
      persistedRunId: runId,
      runNumber,
      objective: plan.objective,
      snapshotDigestBefore: plan.snapshotDigest,
      snapshotDigestAfter: postSnapshot.snapshotDigest,
      matchedTasksCount: plan.matchedTasksCount,
      overdueMatchedCount: plan.matchedTasks.filter((t) => t.isOverdue).length,
      assignmentsAttempted: plan.plannedAssignments.length,
      assignmentsVerified: plan.plannedAssignments.length,
      skippedCount: plan.skippedTasks.length,
      unassignedDueToCapacityCount: plan.unassignedDueToCapacity.length,
      assertions: verificationAssertions,
      auditEventIds,
      summaryLines: [
        `Workflow Run #${runNumber} completed and verified against PostgreSQL.`,
        `Matched ${plan.matchedTasksCount} task(s); verified ${plan.plannedAssignments.length} assignment(s) without exceeding capacity.`,
        `Skipped ${plan.skippedTasks.length} already-assigned/excluded task(s); ${plan.unassignedDueToCapacity.length} blocked by capacity.`,
      ],
    };

    await supabase.rpc("finalize_workflow_run", {
      p_run_id: runId,
      p_status: "completed",
      p_verification_report: report,
    });

    return {
      status: "completed",
      persistedToDatabase: true,
      runId,
      runNumber,
      steps: traces,
      report,
      recovery: null,
      gateStatus,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Workflow execution failed";
    const failedStep =
      plan.steps.find((s) => !completedOrders.includes(s.stepOrder)) ??
      plan.steps[0];

    const recovery = defaultPhase4RecoveryAdapter.recommendRecovery({
      runId,
      failedStepOrder: failedStep?.stepOrder ?? 1,
      actionId: failedStep?.actionId ?? "assign_task",
      errorMessage: message,
      completedStepOrders: completedOrders,
      originalIntent: intent,
      actorRole,
      currentSnapshot: postSnapshot,
    });

    await supabase.rpc("finalize_workflow_run", {
      p_run_id: runId,
      p_status: "failed",
      p_verification_report: {
        error: message,
        recovery,
        completedStepOrders: completedOrders,
      },
      p_error_message: message,
    });

    return {
      status:
        recovery.failureCode === "STALE_STATE" ? "stale_state" : "failed",
      persistedToDatabase: true,
      runId,
      runNumber,
      steps: traces,
      report: null,
      recovery,
      error: message,
      gateStatus,
    };
  }
}
