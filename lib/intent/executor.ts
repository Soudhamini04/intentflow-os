import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role, Task, TeamMember } from "../types";
import { createWorkflowApproval } from "./approval";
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
  statusUpdatesAttempted?: number;
  statusUpdatesVerified?: number;
  skippedCount: number;
  unassignedDueToCapacityCount: number;
  verificationScope?:
    | "db_verified_mutations"
    | "snapshot_grounded_read_only";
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
  verificationScope?:
    | "db_verified"
    | "snapshot_grounded"
    | "caller_reported"
    | "failed"
    | "skipped";
  errorMessage?: string;
};

export type CommittedMutationRecord = {
  stepOrder: number;
  actionId: PlannedStep["actionId"];
  taskId: string;
  taskIdentifier: string;
  outcomeSummary: string;
  auditEventId: string | null;
};

export type PartialExecutionSummary = {
  hasPartialMutations: boolean;
  committedMutationsCount: number;
  committedMutations: CommittedMutationRecord[];
  failedStepOrder: number | null;
  failedActionId: PlannedStep["actionId"] | null;
  finalizationSucceeded: boolean;
  finalizationError?: string;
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
  partialExecution?: PartialExecutionSummary;
  error?: string;
  gateStatus?: MutationGateStatus;
};

async function checkedWorkflowRpc<T = Record<string, unknown>>(
  supabase: SupabaseClient,
  functionName: string,
  args: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await supabase.rpc(functionName, args);

  if (error) {
    throw new Error(`${functionName}: ${error.message}`);
  }

  if (data === null || data === undefined) {
    throw new Error(`${functionName}: Database returned an empty response.`);
  }

  return data as T;
}

export async function checkMutationGateStatus(
  supabase: SupabaseClient | null,
): Promise<MutationGateStatus> {
  const envFlagEnabled = process.env.ENABLE_LIVE_AI_MUTATIONS === "true";

  const secretConfigured =
    (process.env.WORKFLOW_APPROVAL_SECRET?.length ?? 0) >= 32;

  let phase3RpcReady = false;

  const blocked = (reason: string): MutationGateStatus => ({
    liveMutationsEnabled: false,
    envFlagEnabled,
    phase3RpcReady,
    reason,
  });

  if (!supabase) {
    return blocked("Supabase client is not connected.");
  }

  try {
    const { data, error } = await supabase.rpc("check_phase3_migration_ready");

    if (error || !data) {
      return blocked("Phase 3 database readiness check failed.");
    }

    const readyPayload = data as {
      ready?: boolean;
      version?: string;
      workflow_rpcs?: boolean;
      pgcrypto_ready?: boolean;
      db_mutations_enabled?: boolean;
      require_server_approval_signature?: boolean;
      approval_secret_configured?: boolean;
    };

    phase3RpcReady =
      readyPayload.ready === true &&
      readyPayload.version === "20261201_phase3_workflow_rpcs_v2" &&
      readyPayload.workflow_rpcs === true &&
      readyPayload.pgcrypto_ready !== false;

    if (!phase3RpcReady) {
      return blocked("Hardened Phase 3 migration is not verified.");
    }

    if (!envFlagEnabled) {
      return blocked("Application mutation gate is disabled.");
    }

    if (readyPayload.db_mutations_enabled !== true) {
      return blocked("Database mutation gate is disabled.");
    }

    if (readyPayload.require_server_approval_signature !== true) {
      return blocked("Database signature enforcement is disabled.");
    }

    if (
      readyPayload.approval_secret_configured !== true ||
      !secretConfigured
    ) {
      return blocked("Workflow approval secret is not configured.");
    }

    return {
      liveMutationsEnabled: true,
      envFlagEnabled,
      phase3RpcReady,
      reason: "All mutation readiness conditions are satisfied.",
    };
  } catch {
    return blocked("Database readiness verification failed.");
  }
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

    const hasAssignmentMutation = plan.steps.some(
      (s) => s.actionId === "assign_task" || s.actionId === "reassign_task",
    );

    if (hasAssignmentMutation && actorRole !== "manager") {
      return {
        ok: false,
        status: "blocked_auth",
        error: `Role '${actorRole}' is not authorized to execute task assignment workflows. Manager role is required.`,
      };
    }

    if (actorRole !== "manager" && actorRole !== "member") {
      return {
        ok: false,
        status: "blocked_auth",
        error: `Role '${actorRole}' is not authorized to execute mutating workflows.`,
      };
    }

    // Fail closed if any mutating step lacks expectedUpdatedAt or ordering guarantees
    let lastMutationOrder = 0;
    let verifyOrder = 0;
    for (const step of plan.steps) {
      if (
        step.actionId === "assign_task" ||
        step.actionId === "reassign_task" ||
        step.actionId === "update_task_status"
      ) {
        const expectedTs = step.inputPayload.expectedUpdatedAt;
        if (typeof expectedTs !== "string" || expectedTs.trim().length === 0) {
          return {
            ok: false,
            status: "stale_state",
            error: `STALE_STATE: Step ${step.stepOrder} (${step.actionId}) is missing expectedUpdatedAt.`,
          };
        }
        lastMutationOrder = Math.max(lastMutationOrder, step.stepOrder);
      } else if (step.actionId === "verify_workflow_outcomes") {
        verifyOrder = step.stepOrder;
      }
    }

    if (verifyOrder === 0 || verifyOrder <= lastMutationOrder) {
      return {
        ok: false,
        status: "failed",
        error:
          "Mutating workflow plan must include verify_workflow_outcomes after all mutation steps.",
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
    statusUpdatesAttempted: 0,
    statusUpdatesVerified: 0,
    skippedCount: plan.skippedTasks.length,
    unassignedDueToCapacityCount: plan.unassignedDueToCapacity.length,
    verificationScope: "snapshot_grounded_read_only",
    assertions,
    auditEventIds: [],
    summaryLines,
  };
}

function appendSkippedRemainingSteps(
  traces: StepExecutionTrace[],
  planSteps: PlannedStep[],
  completedOrders: number[],
  failedStepOrder: number | null,
) {
  for (const step of planSteps) {
    if (
      completedOrders.includes(step.stepOrder) ||
      step.stepOrder === failedStepOrder
    ) {
      continue;
    }
    if (traces.some((t) => t.stepOrder === step.stepOrder)) {
      continue;
    }
    traces.push({
      stepOrder: step.stepOrder,
      actionId: step.actionId,
      actionName: step.actionName,
      status: "skipped",
      outputSummary: "Halted prior to execution due to earlier step failure.",
      verificationPassed: false,
      verificationScope: "skipped",
    });
  }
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

  let currentSnapshot: WorkspaceSnapshot;
  try {
    currentSnapshot = await loadFreshSnapshot();
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : "Unable to load fresh workspace snapshot.";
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
        errorMessage: message,
        completedStepOrders: [],
        originalIntent: intent,
        actorRole,
      }),
      error: message,
    };
  }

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

  // Read-only workflows can execute without mutation gate; persist via RPC when Phase 3 RPCs exist & actor is manager/member
  if (!plan.hasMutations) {
    const shouldPersistReadOnly = Boolean(
      supabase &&
        gateStatus.phase3RpcReady &&
        isAuthenticated &&
        hasActiveProfile &&
        actorRole !== "viewer",
    );

    let runId: string | null = null;
    let runNumber: number | null = null;
    const traces: StepExecutionTrace[] = [];
    const completedOrders: number[] = [];
    let finalizationAttempted = false;

    if (shouldPersistReadOnly && supabase) {
      try {
        const runData = await checkedWorkflowRpc<{
          run_id?: string;
          run_number?: number;
        }>(supabase, "create_workflow_run", {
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
        });

        if (!runData.run_id || typeof runData.run_number !== "number") {
          throw new Error(
            "create_workflow_run: Missing run_id or run_number in response.",
          );
        }

        runId = runData.run_id;
        runNumber = runData.run_number;

        for (const step of plan.steps) {
          const stepRes = await checkedWorkflowRpc<{
            success?: boolean;
            verification?: { verified?: boolean; trusted_source?: string };
          }>(supabase, "record_workflow_step_result", {
            p_run_id: runId,
            p_step_order: step.stepOrder,
            p_status: "completed",
            p_output_payload: {
              matchedTasksCount: plan.matchedTasksCount,
              snapshotDigest: currentSnapshot.snapshotDigest,
              summary: step.expectedPostcondition,
            },
            p_verification_result: null,
          });

          if (stepRes.success !== true) {
            throw new Error(
              `record_workflow_step_result: Step ${step.stepOrder} failed to persist.`,
            );
          }

          const isSqlVerifier =
            step.actionId === "verify_workflow_outcomes" &&
            stepRes.verification?.trusted_source === "db_sql_verifier" &&
            stepRes.verification?.verified === true;

          completedOrders.push(step.stepOrder);
          traces.push({
            stepOrder: step.stepOrder,
            actionId: step.actionId,
            actionName: step.actionName,
            status: "completed",
            outputSummary:
              step.actionId === "query_tasks"
                ? `Matched ${plan.matchedTasksCount} task(s) in live snapshot ${currentSnapshot.snapshotDigest.slice(0, 8)}.`
                : step.expectedPostcondition,
            verificationPassed: true,
            verificationScope: isSqlVerifier
              ? "db_verified"
              : "snapshot_grounded",
          });
        }

        const report = buildReadOnlyReport({
          plan,
          snapshot: currentSnapshot,
          persistedRunId: runId,
          runNumber,
        });

        finalizationAttempted = true;
        const finalizeRes = await checkedWorkflowRpc<{
          success?: boolean;
          status?: string;
        }>(supabase, "finalize_workflow_run", {
          p_run_id: runId,
          p_status: "completed",
          p_verification_report: report,
        });

        if (finalizeRes.success !== true || finalizeRes.status !== "completed") {
          throw new Error(
            "finalize_workflow_run: Run finalization did not confirm completed status.",
          );
        }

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
          err instanceof Error
            ? err.message
            : "Read-only workflow execution failed.";
        const failedStep = finalizationAttempted
          ? null
          : plan.steps.find((s) => !completedOrders.includes(s.stepOrder)) ??
            plan.steps[0] ??
            null;

        if (!finalizationAttempted && failedStep) {
          traces.push({
            stepOrder: failedStep.stepOrder,
            actionId: failedStep.actionId,
            actionName: failedStep.actionName,
            status: "failed",
            outputSummary: message,
            verificationPassed: false,
            verificationScope: "failed",
            errorMessage: message,
          });
          appendSkippedRemainingSteps(
            traces,
            plan.steps,
            completedOrders,
            failedStep.stepOrder,
          );
        }

        let finalizationSucceeded = false;
        let finalizationError: string | undefined;
        if (runId) {
          if (!finalizationAttempted && failedStep) {
            try {
              await checkedWorkflowRpc(supabase, "record_workflow_step_result", {
                p_run_id: runId,
                p_step_order: failedStep.stepOrder,
                p_status: "failed",
                p_output_payload: { error: message },
                p_verification_result: null,
                p_error_message: message,
              });
            } catch {
              // Best-effort step failure recording
            }
          }
          try {
            await checkedWorkflowRpc(supabase, "finalize_workflow_run", {
              p_run_id: runId,
              p_status: "failed",
              p_verification_report: {
                error: message,
                completedStepOrders: completedOrders,
              },
              p_error_message: message,
            });
            finalizationSucceeded = true;
          } catch (finalizeErr: unknown) {
            finalizationError =
              finalizeErr instanceof Error
                ? finalizeErr.message
                : "Failed to finalize failed read-only workflow run.";
          }
        }

        const recovery = defaultPhase4RecoveryAdapter.recommendRecovery({
          runId,
          failedStepOrder: failedStep?.stepOrder ?? null,
          actionId: failedStep?.actionId ?? "query_tasks",
          errorMessage: message,
          completedStepOrders: completedOrders,
          finalizationFailed: finalizationAttempted,
          originalIntent: intent,
          actorRole,
          currentSnapshot,
        });

        return {
          status: "failed",
          persistedToDatabase: Boolean(runId),
          runId,
          runNumber,
          steps: traces,
          report: null,
          recovery,
          partialExecution: {
            hasPartialMutations: false,
            committedMutationsCount: 0,
            committedMutations: [],
            failedStepOrder: failedStep?.stepOrder ?? null,
            failedActionId: failedStep?.actionId ?? null,
            finalizationSucceeded,
            finalizationError,
          },
          error: finalizationError
            ? `${message} (Finalization error: ${finalizationError})`
            : message,
          gateStatus,
        };
      }
    }

    // In-memory read-only path (viewer or Phase 3 RPCs not yet applied)
    for (const step of plan.steps) {
      traces.push({
        stepOrder: step.stepOrder,
        actionId: step.actionId,
        actionName: step.actionName,
        status: "completed",
        outputSummary:
          step.actionId === "query_tasks"
            ? `Matched ${plan.matchedTasksCount} task(s) in live snapshot ${currentSnapshot.snapshotDigest.slice(0, 8)}.`
            : step.expectedPostcondition,
        verificationPassed: true,
        verificationScope: "snapshot_grounded",
      });
    }

    const report = buildReadOnlyReport({
      plan,
      snapshot: currentSnapshot,
      persistedRunId: null,
      runNumber: null,
    });

    return {
      status: "completed",
      persistedToDatabase: false,
      runId: null,
      runNumber: null,
      steps: traces,
      report,
      recovery: null,
      gateStatus,
    };
  }

  // Mutating workflow path: strictly requires Supabase + Phase 3 RPCs + Approval Secret + Gate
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

  const { data: authData, error: authError } = await supabase.auth.getUser();

  if (authError || !authData.user) {
    return {
      status: "blocked_auth",
      persistedToDatabase: false,
      runId: null,
      runNumber: null,
      steps: [],
      report: null,
      recovery: null,
      error: "Authenticated user required for workflow approval.",
      gateStatus,
    };
  }

  let approval: ReturnType<typeof createWorkflowApproval>;
  try {
    approval = createWorkflowApproval(
      authData.user.id,
      plan.snapshotDigest,
      plan.steps.map((s) => ({
        step_order: s.stepOrder,
        action_id: s.actionId,
        input_payload: s.inputPayload,
      })),
    );
  } catch (signErr: unknown) {
    const signMessage =
      signErr instanceof Error
        ? signErr.message
        : "Failed to generate server-signed workflow approval.";
    return {
      status: "blocked_mutation_gate",
      persistedToDatabase: false,
      runId: null,
      runNumber: null,
      steps: [],
      report: null,
      recovery: defaultPhase4RecoveryAdapter.recommendRecovery({
        runId: null,
        failedStepOrder: 0,
        actionId: "query_tasks",
        errorMessage: signMessage,
        completedStepOrders: [],
        originalIntent: intent,
        actorRole,
        currentSnapshot,
      }),
      error: signMessage,
      gateStatus,
    };
  }

  let runId: string;
  let runNumber: number;
  try {
    const runCreated = await checkedWorkflowRpc<{
      run_id?: string;
      run_number?: number;
    }>(supabase, "create_workflow_run", {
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
      ...approval,
      p_steps: plan.steps.map((s) => ({
        step_order: s.stepOrder,
        action_id: s.actionId,
        action_name: s.actionName,
        mutates_state: s.mutatesState,
        input_payload: s.inputPayload,
        expected_postcondition: s.expectedPostcondition,
        cost: s.cost,
      })),
    });

    if (!runCreated.run_id || typeof runCreated.run_number !== "number") {
      throw new Error(
        "create_workflow_run: Missing run_id or run_number in response.",
      );
    }

    runId = runCreated.run_id;
    runNumber = runCreated.run_number;
  } catch (createErr: unknown) {
    const message =
      createErr instanceof Error
        ? createErr.message
        : "Failed to create workflow run.";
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
        errorMessage: message,
        completedStepOrders: [],
        originalIntent: intent,
        actorRole,
        currentSnapshot,
      }),
      error: message,
      gateStatus,
    };
  }

  const traces: StepExecutionTrace[] = [];
  const auditEventIds: string[] = [];
  const completedOrders: number[] = [];
  const committedMutations: CommittedMutationRecord[] = [];
  const plannedStatusUpdates = plan.steps.filter(
    (s) => s.actionId === "update_task_status",
  );
  let verificationAssertions: VerificationAssertion[] = [];
  let actualVerifiedAssignments = 0;
  let actualVerifiedStatusUpdates = 0;
  let postSnapshot = currentSnapshot;
  let currentFailedStepOrder: number | null = null;
  let stepAlreadyRecordedAsFailed = false;
  let finalizationAttempted = false;

  try {
    for (const step of plan.steps) {
      if (
        step.actionId === "query_tasks" ||
        step.actionId === "inspect_team_capacity" ||
        step.actionId === "check_overloaded_members"
      ) {
        await checkedWorkflowRpc(supabase, "record_workflow_step_result", {
          p_run_id: runId,
          p_step_order: step.stepOrder,
          p_status: "completed",
          p_output_payload: {
            matchedTasksCount: plan.matchedTasksCount,
            snapshotDigest: currentSnapshot.snapshotDigest,
          },
          p_verification_result: null,
        });
        completedOrders.push(step.stepOrder);
        traces.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          actionName: step.actionName,
          status: "completed",
          outputSummary:
            step.actionId === "query_tasks"
              ? `Evaluated ${plan.matchedTasksCount} task(s) from snapshot ${currentSnapshot.snapshotDigest.slice(0, 8)}.`
              : step.expectedPostcondition,
          verificationPassed: true,
          verificationScope: "snapshot_grounded",
        });
        continue;
      }

      if (
        step.actionId === "assign_task" ||
        step.actionId === "reassign_task"
      ) {
        const taskId = String(step.inputPayload.taskId ?? "");
        const taskIdentifier = String(
          step.inputPayload.taskIdentifier ?? taskId,
        );
        const newAssigneeId = String(step.inputPayload.newAssigneeId ?? "");
        const expectedUpdatedAt = String(
          step.inputPayload.expectedUpdatedAt ?? "",
        );

        if (!taskId || !newAssigneeId || !expectedUpdatedAt) {
          throw new Error(
            `STALE_STATE: Step ${step.stepOrder} lacks taskId, newAssigneeId, or expectedUpdatedAt.`,
          );
        }

        // Single execution attempt: never automatically retry a mutation RPC
        const assignRes = await checkedWorkflowRpc<{
          success?: boolean;
          task_id?: string;
          identifier?: string;
          new_assignee_id?: string;
          audit_event_id?: string;
          verification?: {
            trusted_source?: string;
            verified?: boolean;
            persisted_assignee_id?: string;
          };
        }>(supabase, "execute_workflow_assignment", {
          p_run_id: runId,
          p_step_order: step.stepOrder,
          p_task_id: taskId,
          p_new_assignee_id: newAssigneeId,
          p_expected_updated_at: expectedUpdatedAt,
        });

        if (
          assignRes.success !== true ||
          assignRes.task_id !== taskId ||
          assignRes.new_assignee_id !== newAssigneeId ||
          assignRes.verification?.verified !== true ||
          assignRes.verification?.trusted_source !== "db_post_mutation_query" ||
          typeof assignRes.audit_event_id !== "string" ||
          assignRes.audit_event_id.length === 0
        ) {
          throw new Error(
            `VERIFICATION_FAILED: Step ${step.stepOrder} assignment RPC did not return verified DB confirmation.`,
          );
        }

        // Independently verify persisted assignment via fresh DB read-back
        const verifiedSnapshot = await loadFreshSnapshot();
        postSnapshot = verifiedSnapshot;
        const verifiedTask = verifiedSnapshot.tasks.find(
          (t) => t.id === taskId,
        );
        const verifiedMember = verifiedSnapshot.members.find(
          (m) => m.id === newAssigneeId,
        );

        if (!verifiedTask || verifiedTask.assigneeId !== newAssigneeId) {
          throw new Error(
            `VERIFICATION_FAILED: Independent read-back for ${taskIdentifier} did not confirm assignee ${newAssigneeId}.`,
          );
        }

        if (
          verifiedMember &&
          (verifiedMember.availability !== "available" ||
            verifiedMember.isAssignable === false ||
            verifiedMember.currentWorkload > verifiedMember.maxCapacity)
        ) {
          throw new Error(
            `VERIFICATION_FAILED: Independent read-back detected capacity/availability invariant breach for ${verifiedMember.name}.`,
          );
        }

        auditEventIds.push(assignRes.audit_event_id);
        const outcomeSummary = verifiedMember
          ? `Verified ${verifiedTask.identifier} assigned to ${verifiedMember.name} (${verifiedMember.currentWorkload}/${verifiedMember.maxCapacity} active tasks) in PostgreSQL.`
          : `Verified ${verifiedTask.identifier} assigned to ${newAssigneeId} in PostgreSQL.`;

        committedMutations.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          taskId,
          taskIdentifier: verifiedTask.identifier,
          outcomeSummary,
          auditEventId: assignRes.audit_event_id,
        });

        completedOrders.push(step.stepOrder);
        traces.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          actionName: step.actionName,
          status: "completed",
          outputSummary: outcomeSummary,
          verificationPassed: true,
          verificationScope: "db_verified",
        });
        continue;
      }

      if (step.actionId === "update_task_status") {
        const taskId = String(step.inputPayload.taskId ?? "");
        const taskIdentifier = String(
          step.inputPayload.taskIdentifier ?? taskId,
        );
        const newStatus = String(step.inputPayload.newStatus ?? "");
        const expectedUpdatedAt = String(
          step.inputPayload.expectedUpdatedAt ?? "",
        );

        if (!taskId || !newStatus || !expectedUpdatedAt) {
          throw new Error(
            `STALE_STATE: Step ${step.stepOrder} lacks taskId, newStatus, or expectedUpdatedAt.`,
          );
        }

        // Single execution attempt: never automatically retry a mutation RPC
        const updated = await checkedWorkflowRpc<{
          success?: boolean;
          task_id?: string;
          identifier?: string;
          status?: string;
          audit_event_id?: string;
          verification?: {
            trusted_source?: string;
            verified?: boolean;
            persisted_status?: string;
          };
        }>(supabase, "execute_workflow_status_update", {
          p_run_id: runId,
          p_step_order: step.stepOrder,
          p_task_id: taskId,
          p_new_status: newStatus,
          p_expected_updated_at: expectedUpdatedAt,
        });

        if (
          updated.success !== true ||
          updated.task_id !== taskId ||
          updated.status !== newStatus ||
          updated.verification?.verified !== true ||
          updated.verification?.trusted_source !== "db_post_mutation_query"
        ) {
          throw new Error(
            `VERIFICATION_FAILED: Step ${step.stepOrder} status update RPC did not return verified DB confirmation.`,
          );
        }

        const verifiedSnapshot = await loadFreshSnapshot();
        postSnapshot = verifiedSnapshot;
        const verifiedTask = verifiedSnapshot.tasks.find(
          (task) => task.id === taskId,
        );

        if (!verifiedTask || verifiedTask.status !== newStatus) {
          throw new Error(
            `VERIFICATION_FAILED: Independent read-back for ${taskIdentifier} did not confirm status '${newStatus}'.`,
          );
        }

        const auditId =
          typeof updated.audit_event_id === "string" &&
          updated.audit_event_id.length > 0
            ? updated.audit_event_id
            : null;
        if (auditId) auditEventIds.push(auditId);

        const outcomeSummary = `Verified ${verifiedTask.identifier} status = ${verifiedTask.status} in PostgreSQL.`;
        committedMutations.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          taskId,
          taskIdentifier: verifiedTask.identifier,
          outcomeSummary,
          auditEventId: auditId,
        });

        completedOrders.push(step.stepOrder);
        traces.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          actionName: step.actionName,
          status: "completed",
          outputSummary: outcomeSummary,
          verificationPassed: true,
          verificationScope: "db_verified",
        });
        continue;
      }

      if (step.actionId === "verify_workflow_outcomes") {
        postSnapshot = await loadFreshSnapshot();
        const postTaskById = new Map<string, Task>(
          postSnapshot.tasks.map((t) => [t.id, t]),
        );
        const postMemberById = new Map<string, TeamMember>(
          postSnapshot.members.map((m) => [m.id, m]),
        );

        actualVerifiedAssignments = plan.plannedAssignments.filter((a) => {
          const liveTask = postTaskById.get(a.taskId);
          return liveTask?.assigneeId === a.targetAssigneeId;
        }).length;

        actualVerifiedStatusUpdates = plannedStatusUpdates.filter((s) => {
          const liveTask = postTaskById.get(String(s.inputPayload.taskId));
          return liveTask?.status === String(s.inputPayload.newStatus);
        }).length;

        const assignmentChecksPassed =
          actualVerifiedAssignments === plan.plannedAssignments.length;
        const statusChecksPassed =
          actualVerifiedStatusUpdates === plannedStatusUpdates.length;

        const assignmentCapacityOk = plan.plannedAssignments.every((a) => {
          const liveMember = postMemberById.get(a.targetAssigneeId);
          return (
            liveMember !== undefined &&
            liveMember.availability === "available" &&
            liveMember.isAssignable !== false &&
            liveMember.currentWorkload <= liveMember.maxCapacity
          );
        });

        const reopenedCapacityOk = plannedStatusUpdates.every((s) => {
          const prevStatus = String(s.inputPayload.previousStatus ?? "");
          const newStatus = String(s.inputPayload.newStatus ?? "");
          if (prevStatus !== "completed" || newStatus === "completed") {
            return true;
          }
          const liveTask = postTaskById.get(String(s.inputPayload.taskId));
          if (!liveTask?.assigneeId) return true;
          const liveMember = postMemberById.get(liveTask.assigneeId);
          return (
            liveMember !== undefined &&
            liveMember.availability === "available" &&
            liveMember.isAssignable !== false &&
            liveMember.currentWorkload <= liveMember.maxCapacity
          );
        });

        const capacityInvariantPassed =
          assignmentCapacityOk && reopenedCapacityOk;

        const totalPlannedMutations =
          plan.plannedAssignments.length + plannedStatusUpdates.length;

        verificationAssertions = [
          {
            id: "POST-01",
            label: "Persisted assignment state matches plan",
            passed: assignmentChecksPassed,
            details: assignmentChecksPassed
              ? `Verified ${actualVerifiedAssignments}/${plan.plannedAssignments.length} task assignment(s) in PostgreSQL.`
              : `Only ${actualVerifiedAssignments}/${plan.plannedAssignments.length} planned task assignment(s) matched post-execution DB state.`,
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
            passed: auditEventIds.length >= totalPlannedMutations,
            details: `Recorded ${auditEventIds.length}/${totalPlannedMutations} atomic audit event(s) in audit_logs.`,
          },
        ];

        if (plannedStatusUpdates.length > 0) {
          verificationAssertions.push({
            id: "POST-04",
            label: "Persisted status transitions match plan",
            passed: statusChecksPassed,
            details: statusChecksPassed
              ? `Verified ${actualVerifiedStatusUpdates}/${plannedStatusUpdates.length} task status update(s) in PostgreSQL.`
              : `Only ${actualVerifiedStatusUpdates}/${plannedStatusUpdates.length} task status update(s) matched post-execution DB state.`,
          });
        }

        const allPassed = verificationAssertions.every((a) => a.passed);

        const verifyRes = await checkedWorkflowRpc<{
          success?: boolean;
          verification?: {
            trusted_source?: string;
            verified?: boolean;
          };
        }>(supabase, "record_workflow_step_result", {
          p_run_id: runId,
          p_step_order: step.stepOrder,
          p_status: allPassed ? "completed" : "failed",
          p_output_payload: {
            assertions: verificationAssertions,
            snapshotDigestAfter: postSnapshot.snapshotDigest,
            verifiedAssignments: actualVerifiedAssignments,
            verifiedStatusUpdates: actualVerifiedStatusUpdates,
          },
          p_verification_result: null,
          p_error_message: allPassed
            ? null
            : "Post-execution verification assertion failed.",
        });

        if (!allPassed) {
          currentFailedStepOrder = step.stepOrder;
          stepAlreadyRecordedAsFailed = true;
          throw new Error(
            "VERIFICATION_FAILED: Verification assertion failed on live DB state.",
          );
        }

        if (
          verifyRes.verification?.trusted_source !== "db_sql_verifier" ||
          verifyRes.verification?.verified !== true
        ) {
          throw new Error(
            "VERIFICATION_FAILED: SQL verifier did not confirm post-mutation verification.",
          );
        }

        completedOrders.push(step.stepOrder);
        traces.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          actionName: step.actionName,
          status: "completed",
          outputSummary: `DB & snapshot verified ${actualVerifiedAssignments} assignment(s) and ${actualVerifiedStatusUpdates} status update(s) with zero capacity overflow.`,
          verificationPassed: true,
          verificationScope: "db_verified",
        });
        continue;
      }

      if (step.actionId === "generate_verified_report") {
        await checkedWorkflowRpc(supabase, "record_workflow_step_result", {
          p_run_id: runId,
          p_step_order: step.stepOrder,
          p_status: "completed",
          p_output_payload: {
            assertionsCount: verificationAssertions.length,
            assignmentsVerified: actualVerifiedAssignments,
            statusUpdatesVerified: actualVerifiedStatusUpdates,
          },
          p_verification_result: null,
        });
        completedOrders.push(step.stepOrder);
        traces.push({
          stepOrder: step.stepOrder,
          actionId: step.actionId,
          actionName: step.actionName,
          status: "completed",
          outputSummary: `Compiled report grounded in ${actualVerifiedAssignments} verified assignment(s) and ${actualVerifiedStatusUpdates} verified status update(s).`,
          verificationPassed: true,
          verificationScope: "db_verified",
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
      assignmentsVerified: actualVerifiedAssignments,
      statusUpdatesAttempted: plannedStatusUpdates.length,
      statusUpdatesVerified: actualVerifiedStatusUpdates,
      skippedCount: plan.skippedTasks.length,
      unassignedDueToCapacityCount: plan.unassignedDueToCapacity.length,
      verificationScope: "db_verified_mutations",
      assertions: verificationAssertions,
      auditEventIds,
      summaryLines: [
        `Workflow Run #${runNumber} completed and verified against PostgreSQL.`,
        `Matched ${plan.matchedTasksCount} task(s); verified ${actualVerifiedAssignments}/${plan.plannedAssignments.length} assignment(s) and ${actualVerifiedStatusUpdates}/${plannedStatusUpdates.length} status update(s) without exceeding capacity.`,
        `Skipped ${plan.skippedTasks.length} already-assigned/excluded task(s); ${plan.unassignedDueToCapacity.length} blocked by capacity.`,
      ],
    };

    finalizationAttempted = true;
    const finalizeRes = await checkedWorkflowRpc<{
      success?: boolean;
      status?: string;
    }>(supabase, "finalize_workflow_run", {
      p_run_id: runId,
      p_status: "completed",
      p_verification_report: report,
    });

    if (finalizeRes.success !== true || finalizeRes.status !== "completed") {
      throw new Error(
        "finalize_workflow_run: Run finalization did not confirm completed status.",
      );
    }

    return {
      status: "completed",
      persistedToDatabase: true,
      runId,
      runNumber,
      steps: traces,
      report,
      recovery: null,
      partialExecution: {
        hasPartialMutations: false,
        committedMutationsCount: committedMutations.length,
        committedMutations,
        failedStepOrder: null,
        failedActionId: null,
        finalizationSucceeded: true,
      },
      gateStatus,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Workflow execution failed";

    const failedStep = finalizationAttempted
      ? null
      : plan.steps.find((s) =>
          currentFailedStepOrder !== null
            ? s.stepOrder === currentFailedStepOrder
            : !completedOrders.includes(s.stepOrder),
        ) ??
        plan.steps[0] ??
        null;

    if (!finalizationAttempted && failedStep) {
      traces.push({
        stepOrder: failedStep.stepOrder,
        actionId: failedStep.actionId,
        actionName: failedStep.actionName,
        status: "failed",
        outputSummary: message,
        verificationPassed: false,
        verificationScope: "failed",
        errorMessage: message,
      });
      appendSkippedRemainingSteps(
        traces,
        plan.steps,
        completedOrders,
        failedStep.stepOrder,
      );

      if (!stepAlreadyRecordedAsFailed) {
        try {
          await checkedWorkflowRpc(supabase, "record_workflow_step_result", {
            p_run_id: runId,
            p_step_order: failedStep.stepOrder,
            p_status: "failed",
            p_output_payload: {
              error: message,
              committedMutationsCount: committedMutations.length,
            },
            p_verification_result: null,
            p_error_message: message,
          });
        } catch {
          // Best-effort step failure persistence; never mask primary failure or committed mutations
        }
      }
    }

    const recovery = defaultPhase4RecoveryAdapter.recommendRecovery({
      runId,
      failedStepOrder: failedStep?.stepOrder ?? null,
      actionId: failedStep?.actionId ?? "assign_task",
      errorMessage: message,
      completedStepOrders: completedOrders,
      committedTaskIds: committedMutations.map((m) => m.taskId),
      finalizationFailed: finalizationAttempted,
      originalIntent: intent,
      actorRole,
      currentSnapshot: postSnapshot,
    });

    let finalizationSucceeded = false;
    let finalizationError: string | undefined;

    try {
      await checkedWorkflowRpc(supabase, "finalize_workflow_run", {
        p_run_id: runId,
        p_status: "failed",
        p_verification_report: {
          error: message,
          recovery,
          completedStepOrders: completedOrders,
          committedMutations,
        },
        p_error_message: message,
      });
      finalizationSucceeded = true;
    } catch (finalizeErr: unknown) {
      finalizationError =
        finalizeErr instanceof Error
          ? finalizeErr.message
          : "finalize_workflow_run failed";
    }

    const combinedError = finalizationError
      ? `${message} (Finalization failed: ${finalizationError})`
      : message;

    return {
      status:
        !finalizationAttempted && recovery.failureCode === "STALE_STATE"
          ? "stale_state"
          : "failed",
      persistedToDatabase: true,
      runId,
      runNumber,
      steps: traces,
      report: null,
      recovery,
      partialExecution: {
        hasPartialMutations: committedMutations.length > 0,
        committedMutationsCount: committedMutations.length,
        committedMutations,
        failedStepOrder: failedStep?.stepOrder ?? null,
        failedActionId: failedStep?.actionId ?? null,
        finalizationSucceeded,
        finalizationError,
      },
      error: combinedError,
      gateStatus,
    };
  }
}
