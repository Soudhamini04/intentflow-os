import type { Role } from "../types";
import { planShortestValidWorkflow, type WorkflowPlan } from "./planner";
import type { ActionId } from "./registry";
import type { InterpretedIntent } from "./schema";
import type { WorkspaceSnapshot } from "./snapshot";

export type FailureCode =
  | "STALE_STATE"
  | "CAPACITY_EXCEEDED"
  | "UNAVAILABLE_DEVELOPER"
  | "NOT_ASSIGNABLE"
  | "PERMISSION_DENIED"
  | "MUTATION_GATE_LOCKED"
  | "APPROVAL_ERROR"
  | "RPC_NOT_DEPLOYED"
  | "VERIFICATION_MISMATCH"
  | "FINALIZATION_FAILED"
  | "UNKNOWN";

export type RecoveryStrategy =
  | "replan_from_fresh_snapshot"
  | "retry_step"
  | "skip_and_continue"
  | "request_user_intervention"
  | "abort_workflow";

export type ExecutionFailureContext = {
  runId: string | null;
  failedStepOrder: number | null;
  actionId: ActionId;
  errorMessage: string;
  completedStepOrders: number[];
  committedTaskIds?: string[];
  finalizationFailed?: boolean;
  originalIntent: InterpretedIntent;
  actorRole: Role;
  currentSnapshot?: WorkspaceSnapshot;
};

export type RecoveryRecommendation = {
  failureCode: FailureCode;
  strategy: RecoveryStrategy;
  recoverable: boolean;
  reason: string;
  suggestedUserMessage: string;
  replanPayload: {
    shouldReplan: boolean;
    preserveCompletedSteps: boolean;
    excludeMemberIds: string[];
    excludeTaskIds: string[];
  };
};

export type PlanComparisonResult = {
  materiallyChanged: boolean;
  requiresUserConfirmation: boolean;
  previousDigest: string;
  nextDigest: string;
  addedMutations: string[];
  removedMutations: string[];
  changedTargets: string[];
  summaryLines: string[];
};

export type ReplanRequest = {
  failureContext: ExecutionFailureContext;
  freshSnapshot: WorkspaceSnapshot;
  previousPlan?: WorkflowPlan;
  currentMemberId?: string | null;
  maxAssignments?: number;
};

export type ReplanResult = {
  supportedInCurrentPhase: boolean;
  recommendation: RecoveryRecommendation;
  nextObjectiveHint: string;
  nextPlan?: WorkflowPlan;
  planComparison?: PlanComparisonResult;
  requiresUserConfirmation?: boolean;
};

/**
 * Phase 4 interface contract for autonomous failure classification and replanning.
 */
export interface Phase4RecoveryAdapter {
  classifyFailure(errorMessage: string): FailureCode;
  recommendRecovery(context: ExecutionFailureContext): RecoveryRecommendation;
  prepareReplan(request: ReplanRequest): ReplanResult;
}

export function compareWorkflowPlans(
  previousPlan: Pick<WorkflowPlan, "planDigest" | "steps" | "hasMutations">,
  nextPlan: Pick<WorkflowPlan, "planDigest" | "steps" | "hasMutations">,
): PlanComparisonResult {
  const mutationActions = new Set<ActionId>([
    "assign_task",
    "reassign_task",
    "update_task_status",
  ]);

  const describeMutations = (
    steps: WorkflowPlan["steps"],
  ): Map<string, string> => {
    const map = new Map<string, string>();
    for (const step of steps) {
      if (!mutationActions.has(step.actionId)) continue;
      const taskId = String(step.inputPayload.taskId ?? "");
      const taskIdentifier = String(
        step.inputPayload.taskIdentifier ?? taskId,
      );
      if (step.actionId === "update_task_status") {
        map.set(
          `${step.actionId}:${taskId}`,
          `${taskIdentifier} status → ${String(step.inputPayload.newStatus ?? "")}`,
        );
      } else {
        const target = String(
          step.inputPayload.newAssigneeName ??
            step.inputPayload.newAssigneeId ??
            "",
        );
        map.set(
          `assign:${taskId}`,
          `${taskIdentifier} → ${target}`,
        );
      }
    }
    return map;
  };

  const prevMap = describeMutations(previousPlan.steps);
  const nextMap = describeMutations(nextPlan.steps);

  const addedMutations: string[] = [];
  const removedMutations: string[] = [];
  const changedTargets: string[] = [];

  for (const [key, desc] of nextMap.entries()) {
    const prevDesc = prevMap.get(key);
    if (!prevDesc) {
      addedMutations.push(desc);
    } else if (prevDesc !== desc) {
      changedTargets.push(`${prevDesc} (now: ${desc})`);
    }
  }

  for (const [key, desc] of prevMap.entries()) {
    if (!nextMap.has(key)) {
      removedMutations.push(desc);
    }
  }

  const materiallyChanged =
    addedMutations.length > 0 ||
    removedMutations.length > 0 ||
    changedTargets.length > 0 ||
    previousPlan.hasMutations !== nextPlan.hasMutations;

  const summaryLines: string[] = [];
  if (addedMutations.length > 0) {
    summaryLines.push(`Added mutations: ${addedMutations.join("; ")}`);
  }
  if (removedMutations.length > 0) {
    summaryLines.push(`Removed/already-satisfied mutations: ${removedMutations.join("; ")}`);
  }
  if (changedTargets.length > 0) {
    summaryLines.push(`Changed mutation targets: ${changedTargets.join("; ")}`);
  }
  if (!materiallyChanged && previousPlan.planDigest !== nextPlan.planDigest) {
    summaryLines.push("Snapshot digest updated while mutation targets remained equivalent.");
  }
  if (summaryLines.length === 0) {
    summaryLines.push("Replanned workflow matches the prior mutation set.");
  }

  return {
    materiallyChanged,
    requiresUserConfirmation: nextPlan.hasMutations,
    previousDigest: previousPlan.planDigest,
    nextDigest: nextPlan.planDigest,
    addedMutations,
    removedMutations,
    changedTargets,
    summaryLines,
  };
}

export function classifyExecutionError(errorMessage: string): FailureCode {
  const lower = errorMessage.toLowerCase();
  if (lower.includes("finalize_workflow_run") || lower.includes("finalization")) {
    return "FINALIZATION_FAILED";
  }
  if (
    lower.includes("stale_state") ||
    lower.includes("modified since planning") ||
    lower.includes("snapshot")
  ) {
    return "STALE_STATE";
  }
  if (lower.includes("maximum capacity")) {
    return "CAPACITY_EXCEEDED";
  }
  if (lower.includes("not available")) {
    return "UNAVAILABLE_DEVELOPER";
  }
  if (lower.includes("not eligible")) {
    return "NOT_ASSIGNABLE";
  }
  if (
    lower.includes("only workspace managers") ||
    lower.includes("only authenticated workspace managers") ||
    lower.includes("unauthorized") ||
    lower.includes("permission") ||
    lower.includes("viewers")
  ) {
    return "PERMISSION_DENIED";
  }
  if (
    lower.includes("approval_signature") ||
    lower.includes("invalid_approval_signature") ||
    lower.includes("approval_expired") ||
    lower.includes("approval_replay") ||
    lower.includes("approval secret") ||
    lower.includes("server_approval_unconfigured")
  ) {
    return "APPROVAL_ERROR";
  }
  if (
    lower.includes("mutation gate") ||
    lower.includes("mutation_gate_locked") ||
    lower.includes("live ai-driven mutations") ||
    lower.includes("live ai workflow mutations are disabled")
  ) {
    return "MUTATION_GATE_LOCKED";
  }
  if (
    lower.includes("could not find the function") ||
    lower.includes("check_phase3_migration_ready") ||
    lower.includes("create_workflow_run")
  ) {
    return "RPC_NOT_DEPLOYED";
  }
  if (lower.includes("verification") || lower.includes("post_mutation_verification_failed")) {
    return "VERIFICATION_MISMATCH";
  }
  return "UNKNOWN";
}

export const defaultPhase4RecoveryAdapter: Phase4RecoveryAdapter = {
  classifyFailure: classifyExecutionError,

  recommendRecovery(context: ExecutionFailureContext): RecoveryRecommendation {
    const code = context.finalizationFailed
      ? "FINALIZATION_FAILED"
      : classifyExecutionError(context.errorMessage);
    const excludeTaskIds = [...(context.committedTaskIds ?? [])];
    const hasCommitted = excludeTaskIds.length > 0;

    switch (code) {
      case "FINALIZATION_FAILED":
        return {
          failureCode: "FINALIZATION_FAILED",
          strategy: "request_user_intervention",
          recoverable: false,
          reason: context.errorMessage,
          suggestedUserMessage: hasCommitted
            ? `Workflow finalization failed after ${excludeTaskIds.length} database mutation(s) already committed. Do not retry automatically; inspect Workflow History and Audit Logs to verify persisted state.`
            : "Workflow run finalization failed. Inspect Workflow History before starting a fresh run.",
          replanPayload: {
            shouldReplan: false,
            preserveCompletedSteps: true,
            excludeMemberIds: [],
            excludeTaskIds,
          },
        };

      case "STALE_STATE":
      case "CAPACITY_EXCEEDED":
      case "UNAVAILABLE_DEVELOPER":
      case "NOT_ASSIGNABLE":
        return {
          failureCode: code,
          strategy: "replan_from_fresh_snapshot",
          recoverable: true,
          reason:
            "Workspace state or developer capacity changed before execution completed.",
          suggestedUserMessage: hasCommitted
            ? `Workspace state changed after ${excludeTaskIds.length} mutation(s) committed. Re-plan remaining uncommitted actions against a fresh snapshot and confirm the updated plan.`
            : "Workspace state changed since planning. Refresh the snapshot and re-plan remaining actions.",
          replanPayload: {
            shouldReplan: true,
            preserveCompletedSteps: true,
            excludeMemberIds: [],
            excludeTaskIds,
          },
        };

      case "PERMISSION_DENIED":
      case "MUTATION_GATE_LOCKED":
      case "APPROVAL_ERROR":
      case "RPC_NOT_DEPLOYED":
        return {
          failureCode: code,
          strategy: "request_user_intervention",
          recoverable: false,
          reason: context.errorMessage,
          suggestedUserMessage:
            "Execution halted by security policy, approval validation, or migration readiness gate. User/administrator intervention is required.",
          replanPayload: {
            shouldReplan: false,
            preserveCompletedSteps: true,
            excludeMemberIds: [],
            excludeTaskIds,
          },
        };

      case "VERIFICATION_MISMATCH":
      case "UNKNOWN":
      default:
        return {
          failureCode: code,
          strategy: "abort_workflow",
          recoverable: false,
          reason: context.errorMessage,
          suggestedUserMessage: hasCommitted
            ? `Execution halted safely after ${excludeTaskIds.length} mutation(s) committed. Automatic retries are disabled to prevent duplicate writes; inspect persisted outcomes before replanning.`
            : "Execution encountered an unverified state and halted safely without automatic mutation retries.",
          replanPayload: {
            shouldReplan: false,
            preserveCompletedSteps: true,
            excludeMemberIds: [],
            excludeTaskIds,
          },
        };
    }
  },

  prepareReplan(request: ReplanRequest): ReplanResult {
    const recommendation = this.recommendRecovery({
      ...request.failureContext,
      currentSnapshot: request.freshSnapshot,
    });

    const nextPlan = planShortestValidWorkflow({
      intent: request.failureContext.originalIntent,
      snapshot: request.freshSnapshot,
      actorRole: request.failureContext.actorRole,
      currentMemberId: request.currentMemberId ?? null,
      maxAssignments: request.maxAssignments,
    });

    const planComparison = request.previousPlan
      ? compareWorkflowPlans(request.previousPlan, nextPlan)
      : undefined;

    return {
      supportedInCurrentPhase: true,
      recommendation,
      nextObjectiveHint: request.failureContext.originalIntent.rawObjective,
      nextPlan,
      planComparison,
      requiresUserConfirmation: nextPlan.hasMutations,
    };
  },
};
