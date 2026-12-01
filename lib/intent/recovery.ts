import type { Role } from "../types";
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
  | "RPC_NOT_DEPLOYED"
  | "VERIFICATION_MISMATCH"
  | "UNKNOWN";

export type RecoveryStrategy =
  | "replan_from_fresh_snapshot"
  | "retry_step"
  | "skip_and_continue"
  | "request_user_intervention"
  | "abort_workflow";

export type ExecutionFailureContext = {
  runId: string | null;
  failedStepOrder: number;
  actionId: ActionId;
  errorMessage: string;
  completedStepOrders: number[];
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

export type ReplanRequest = {
  failureContext: ExecutionFailureContext;
  freshSnapshot: WorkspaceSnapshot;
};

export type ReplanResult = {
  supportedInCurrentPhase: boolean;
  recommendation: RecoveryRecommendation;
  nextObjectiveHint: string;
};

/**
 * Phase 4 interface contract for autonomous failure classification and replanning.
 */
export interface Phase4RecoveryAdapter {
  classifyFailure(errorMessage: string): FailureCode;
  recommendRecovery(context: ExecutionFailureContext): RecoveryRecommendation;
  prepareReplan(request: ReplanRequest): ReplanResult;
}

export function classifyExecutionError(errorMessage: string): FailureCode {
  const lower = errorMessage.toLowerCase();
  if (lower.includes("stale_state") || lower.includes("modified since planning")) {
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
  if (lower.includes("mutation gate") || lower.includes("live ai-driven mutations")) {
    return "MUTATION_GATE_LOCKED";
  }
  if (
    lower.includes("could not find the function") ||
    lower.includes("check_phase3_migration_ready") ||
    lower.includes("create_workflow_run")
  ) {
    return "RPC_NOT_DEPLOYED";
  }
  if (lower.includes("verification")) {
    return "VERIFICATION_MISMATCH";
  }
  return "UNKNOWN";
}

export const defaultPhase4RecoveryAdapter: Phase4RecoveryAdapter = {
  classifyFailure: classifyExecutionError,

  recommendRecovery(context: ExecutionFailureContext): RecoveryRecommendation {
    const code = classifyExecutionError(context.errorMessage);

    switch (code) {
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
          suggestedUserMessage:
            "Workspace state changed since planning. Refresh the snapshot and re-plan remaining actions.",
          replanPayload: {
            shouldReplan: true,
            preserveCompletedSteps: true,
            excludeMemberIds: [],
            excludeTaskIds: [],
          },
        };

      case "PERMISSION_DENIED":
      case "MUTATION_GATE_LOCKED":
      case "RPC_NOT_DEPLOYED":
        return {
          failureCode: code,
          strategy: "request_user_intervention",
          recoverable: false,
          reason: context.errorMessage,
          suggestedUserMessage:
            "Execution halted by security policy or migration readiness gate. User/administrator intervention is required.",
          replanPayload: {
            shouldReplan: false,
            preserveCompletedSteps: true,
            excludeMemberIds: [],
            excludeTaskIds: [],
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
          suggestedUserMessage:
            "Execution encountered an unverified state and halted safely.",
          replanPayload: {
            shouldReplan: false,
            preserveCompletedSteps: true,
            excludeMemberIds: [],
            excludeTaskIds: [],
          },
        };
    }
  },

  prepareReplan(request: ReplanRequest): ReplanResult {
    const recommendation = this.recommendRecovery({
      ...request.failureContext,
      currentSnapshot: request.freshSnapshot,
    });
    return {
      supportedInCurrentPhase: false, // Autonomous Phase 4 loop activates in Phase 4
      recommendation,
      nextObjectiveHint: request.failureContext.originalIntent.rawObjective,
    };
  },
};
