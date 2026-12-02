"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUserContext } from "@/lib/data/auth";
import { getWorkspaceData } from "@/lib/data/workspace";
import {
  checkMutationGateStatus,
  executeWorkflowPlan,
  type MutationGateStatus,
  type WorkflowExecutionResult,
} from "@/lib/intent/executor";
import { applyIntentOverrides } from "@/lib/intent/fallback-parser";
import { interpretObjectiveWithGemini } from "@/lib/intent/gemini";
import {
  planShortestValidWorkflow,
  type WorkflowPlan,
} from "@/lib/intent/planner";
import {
  compareWorkflowPlans,
  defaultPhase4RecoveryAdapter,
  type PlanComparisonResult,
} from "@/lib/intent/recovery";
import {
  IntentConstraintOverridesSchema,
  InterpretObjectiveInputSchema,
  InterpretedIntentSchema,
  type IntentConstraintOverrides,
  type InterpretedIntent,
} from "@/lib/intent/schema";
import { buildWorkspaceSnapshot } from "@/lib/intent/snapshot";
import { getRequestTimeContext } from "@/lib/server-date";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/types";

export type IntentPlanningResponse = {
  success: boolean;
  error?: string;
  intent?: InterpretedIntent;
  plan?: WorkflowPlan;
  gateStatus?: MutationGateStatus;
  planComparison?: PlanComparisonResult;
  actor?: {
    role: Role;
    isAuthenticated: boolean;
    hasActiveProfile: boolean;
    email: string | null;
  };
};

const ExecutePlannedWorkflowSchema = z.object({
  intent: InterpretedIntentSchema,
  planDigest: z.string().min(1),
  expectedSnapshotDigest: z.string().min(1),
  confirmed: z.boolean(),
  overrides: IntentConstraintOverridesSchema.optional(),
});

function revalidateIntentRoutes() {
  revalidatePath("/");
  revalidatePath("/tasks");
  revalidatePath("/team");
  revalidatePath("/intent");
  revalidatePath("/workflows");
  revalidatePath("/audit");
}

export async function interpretAndPlanIntentAction(input: {
  objective: string;
  overrides?: IntentConstraintOverrides;
}): Promise<IntentPlanningResponse> {
  const parsed = InterpretObjectiveInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid objective input.",
    };
  }

  const [{ referenceDate }, workspace, userContext, supabase] =
    await Promise.all([
      getRequestTimeContext(),
      getWorkspaceData(),
      getCurrentUserContext(),
      createClient(),
    ]);

  if (workspace.error) {
    return {
      success: false,
      error: workspace.error,
    };
  }

  const baseIntent = await interpretObjectiveWithGemini(parsed.data.objective);
  const effectiveIntent = applyIntentOverrides(
    baseIntent,
    parsed.data.overrides,
  );

  const snapshot = buildWorkspaceSnapshot({
    projects: workspace.projects,
    tasks: workspace.tasks,
    members: workspace.members,
    referenceDate,
  });

  const plan = planShortestValidWorkflow({
    intent: effectiveIntent,
    snapshot,
    actorRole: userContext.role,
    currentMemberId: userContext.profile?.teamMemberId ?? null,
    maxAssignments: parsed.data.overrides?.maxAssignments,
  });

  const gateStatus = await checkMutationGateStatus(supabase);

  return {
    success: true,
    intent: effectiveIntent,
    plan,
    gateStatus,
    actor: {
      role: userContext.role,
      isAuthenticated: userContext.isAuthenticated,
      hasActiveProfile: Boolean(userContext.profile),
      email: userContext.user?.email ?? null,
    },
  };
}

export async function replanWithOverridesAction(input: {
  baseIntent: InterpretedIntent;
  overrides?: IntentConstraintOverrides;
}): Promise<IntentPlanningResponse> {
  const validatedIntent = InterpretedIntentSchema.safeParse(input.baseIntent);
  if (!validatedIntent.success) {
    return {
      success: false,
      error: "Invalid base intent payload for replanning.",
    };
  }

  const validatedOverrides = IntentConstraintOverridesSchema.safeParse(
    input.overrides ?? {},
  );
  if (!validatedOverrides.success) {
    return {
      success: false,
      error: "Invalid constraint overrides.",
    };
  }

  const [{ referenceDate }, workspace, userContext, supabase] =
    await Promise.all([
      getRequestTimeContext(),
      getWorkspaceData(),
      getCurrentUserContext(),
      createClient(),
    ]);

  if (workspace.error) {
    return {
      success: false,
      error: workspace.error,
    };
  }

  const effectiveIntent = applyIntentOverrides(
    validatedIntent.data,
    validatedOverrides.data,
  );

  const snapshot = buildWorkspaceSnapshot({
    projects: workspace.projects,
    tasks: workspace.tasks,
    members: workspace.members,
    referenceDate,
  });

  const plan = planShortestValidWorkflow({
    intent: effectiveIntent,
    snapshot,
    actorRole: userContext.role,
    currentMemberId: userContext.profile?.teamMemberId ?? null,
    maxAssignments: validatedOverrides.data.maxAssignments,
  });

  const gateStatus = await checkMutationGateStatus(supabase);

  return {
    success: true,
    intent: effectiveIntent,
    plan,
    gateStatus,
    actor: {
      role: userContext.role,
      isAuthenticated: userContext.isAuthenticated,
      hasActiveProfile: Boolean(userContext.profile),
      email: userContext.user?.email ?? null,
    },
  };
}

export async function replanFromFreshStateAction(input: {
  baseIntent: InterpretedIntent;
  previousPlan?: Pick<WorkflowPlan, "planDigest" | "steps" | "hasMutations">;
  overrides?: IntentConstraintOverrides;
}): Promise<IntentPlanningResponse> {
  const validatedIntent = InterpretedIntentSchema.safeParse(input.baseIntent);
  if (!validatedIntent.success) {
    return {
      success: false,
      error: "Invalid base intent payload for fresh-state replanning.",
    };
  }

  const validatedOverrides = IntentConstraintOverridesSchema.safeParse(
    input.overrides ?? {},
  );
  if (!validatedOverrides.success) {
    return {
      success: false,
      error: "Invalid constraint overrides.",
    };
  }

  const [{ referenceDate }, workspace, userContext, supabase] =
    await Promise.all([
      getRequestTimeContext(),
      getWorkspaceData(),
      getCurrentUserContext(),
      createClient(),
    ]);

  if (workspace.error) {
    return {
      success: false,
      error: workspace.error,
    };
  }

  const effectiveIntent = applyIntentOverrides(
    validatedIntent.data,
    validatedOverrides.data,
  );

  const freshSnapshot = buildWorkspaceSnapshot({
    projects: workspace.projects,
    tasks: workspace.tasks,
    members: workspace.members,
    referenceDate,
  });

  const nextPlan = planShortestValidWorkflow({
    intent: effectiveIntent,
    snapshot: freshSnapshot,
    actorRole: userContext.role,
    currentMemberId: userContext.profile?.teamMemberId ?? null,
    maxAssignments: validatedOverrides.data.maxAssignments,
  });

  const gateStatus = await checkMutationGateStatus(supabase);
  const planComparison = input.previousPlan
    ? compareWorkflowPlans(input.previousPlan, nextPlan)
    : undefined;

  return {
    success: true,
    intent: effectiveIntent,
    plan: nextPlan,
    gateStatus,
    planComparison,
    actor: {
      role: userContext.role,
      isAuthenticated: userContext.isAuthenticated,
      hasActiveProfile: Boolean(userContext.profile),
      email: userContext.user?.email ?? null,
    },
  };
}

export async function executePlannedWorkflowAction(input: {
  intent: InterpretedIntent;
  planDigest: string;
  expectedSnapshotDigest: string;
  confirmed: boolean;
  overrides?: IntentConstraintOverrides;
}): Promise<WorkflowExecutionResult> {
  const parsed = ExecutePlannedWorkflowSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "failed",
      persistedToDatabase: false,
      runId: null,
      runNumber: null,
      steps: [],
      report: null,
      recovery: null,
      error: parsed.error.issues[0]?.message ?? "Invalid execution request.",
    };
  }

  const [{ referenceDate }, initialWorkspace, userContext, supabase] =
    await Promise.all([
      getRequestTimeContext(),
      getWorkspaceData(),
      getCurrentUserContext(),
      createClient(),
    ]);

  if (initialWorkspace.error) {
    return {
      status: "failed",
      persistedToDatabase: false,
      runId: null,
      runNumber: null,
      steps: [],
      report: null,
      recovery: null,
      error: initialWorkspace.error,
    };
  }

  const effectiveIntent = applyIntentOverrides(
    parsed.data.intent,
    parsed.data.overrides,
  );

  // Reconstruct deterministic plan against the expected snapshot state,
  // then verify against a fresh snapshot inside executeWorkflowPlan (anti-TOCTOU).
  const currentSnapshot = buildWorkspaceSnapshot({
    projects: initialWorkspace.projects,
    tasks: initialWorkspace.tasks,
    members: initialWorkspace.members,
    referenceDate,
  });

  const plan = planShortestValidWorkflow({
    intent: effectiveIntent,
    snapshot: currentSnapshot,
    actorRole: userContext.role,
    currentMemberId: userContext.profile?.teamMemberId ?? null,
    maxAssignments: parsed.data.overrides?.maxAssignments,
  });

  // Override plan.snapshotDigest with caller's expectedSnapshotDigest if caller's snapshot
  // differed from currentSnapshot so stale-state detection catches drift cleanly.
  if (
    currentSnapshot.snapshotDigest !== parsed.data.expectedSnapshotDigest ||
    plan.planDigest !== parsed.data.planDigest
  ) {
    const gateStatus = await checkMutationGateStatus(supabase);
    const staleMessage =
      "STALE_STATE: The workspace or workflow plan has changed since preview. Refresh the plan and confirm the updated actions before executing.";
    return {
      status: "stale_state",
      persistedToDatabase: false,
      runId: null,
      runNumber: null,
      steps: [],
      report: null,
      recovery: defaultPhase4RecoveryAdapter.recommendRecovery({
        runId: null,
        failedStepOrder: 1,
        actionId: plan.steps[0]?.actionId ?? "query_tasks",
        errorMessage: staleMessage,
        completedStepOrders: [],
        originalIntent: effectiveIntent,
        actorRole: userContext.role,
        currentSnapshot,
      }),
      error: staleMessage,
      gateStatus,
    };
  }

  const planWithExpectedSnapshot: WorkflowPlan = plan;
  const result = await executeWorkflowPlan({
    supabase,
    intent: effectiveIntent,
    plan: planWithExpectedSnapshot,
    isAuthenticated: userContext.isAuthenticated,
    hasActiveProfile: Boolean(userContext.profile),
    actorRole: userContext.role,
    confirmed: parsed.data.confirmed,
    confirmedPlanDigest: parsed.data.planDigest,
    loadFreshSnapshot: async () => {
      const fresh = await getWorkspaceData();
      if (fresh.error) {
         throw new Error("Unable to verify fresh workspace state.");
}
      return buildWorkspaceSnapshot({
        projects: fresh.projects,
        tasks: fresh.tasks,
        members: fresh.members,
        referenceDate,
      });
    },
  });

  if (result.persistedToDatabase || result.status === "completed") {
    revalidateIntentRoutes();
  }

  return result;
}
