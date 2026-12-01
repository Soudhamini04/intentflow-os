import { createHash } from "node:crypto";
import { getDaysOverdue, isTaskOverdue } from "../date";
import type { Role, Task, TeamMember } from "../types";
import {
  ACTION_REGISTRY,
  type ActionId,
  type PlanningState,
} from "./registry";
import type { InterpretedIntent } from "./schema";
import {
  filterMatchingTasks,
  getEligibleDevelopers,
  type WorkspaceSnapshot,
} from "./snapshot";

export type PlannedStep = {
  stepOrder: number;
  actionId: ActionId;
  actionName: string;
  category: "read" | "mutate" | "verify" | "report";
  cost: number;
  mutatesState: boolean;
  requiresConfirmation: boolean;
  requiredRoles: readonly Role[];
  authorizedForActor: boolean;
  authorizationReason: string | null;
  inputPayload: Record<string, unknown>;
  expectedPostcondition: string;
  preconditions: readonly string[];
};

export type PlannedAssignmentPreview = {
  taskId: string;
  taskIdentifier: string;
  taskTitle: string;
  priority: Task["priority"];
  dueDate: string;
  daysOverdue: number;
  previousAssigneeId: string | null;
  previousAssigneeName: string | null;
  targetAssigneeId: string;
  targetAssigneeName: string;
  targetLoadBefore: number;
  targetLoadAfter: number;
  targetMaxCapacity: number;
};

export type SkippedTaskDiagnostic = {
  taskId: string;
  taskIdentifier: string;
  title: string;
  reason: string;
};

export type MemberCapacityProjection = {
  memberId: string;
  name: string;
  initials: string;
  availability: TeamMember["availability"];
  isAssignable: boolean;
  loadBefore: number;
  loadAfter: number;
  maxCapacity: number;
  assignedInPlan: number;
};

export type WorkflowPlan = {
  planId: string;
  planDigest: string;
  snapshotDigest: string;
  objective: string;
  actorRole: Role;
  status: "ready" | "needs_clarification" | "unauthorized" | "planner_bounded";
  authorized: boolean;
  executable: boolean;
  requiresConfirmation: boolean;
  hasMutations: boolean;
  totalCost: number;
  stepCount: number;
  steps: PlannedStep[];
  matchedTasksCount: number;
  matchedTasks: Array<{
    id: string;
    identifier: string;
    title: string;
    priority: Task["priority"];
    status: Task["status"];
    dueDate: string;
    isOverdue: boolean;
    daysOverdue: number;
    assigneeId: string | null;
    assigneeName: string | null;
  }>;
  plannedAssignments: PlannedAssignmentPreview[];
  skippedTasks: SkippedTaskDiagnostic[];
  unassignedDueToCapacity: SkippedTaskDiagnostic[];
  capacityProjections: MemberCapacityProjection[];
  authorizationErrors: string[];
  plannerDiagnostics: {
    exploredStatesCount: number;
    maxDepth: number;
    maxVisitedStates: number;
    truncated: boolean;
  };
};

type CandidateAction = {
  actionId: ActionId;
  inputPayload: Record<string, unknown>;
  expectedPostcondition: string;
  tieKey: string;
};

type GoalRequirements = {
  needsTaskQuery: boolean;
  needsCapacityInspection: boolean;
  needsOverloadCheck: boolean;
  requiredMutationKeys: string[];
  needsVerification: boolean;
  needsReport: boolean;
};

function canonicalStateKey(state: PlanningState): string {
  const keys = [...state.completedMutationKeys].sort().join(",");
  return `${state.tasksQueried ? 1 : 0}|${state.capacityInspected ? 1 : 0}|${state.overloadChecked ? 1 : 0}|${keys}|${state.outcomesVerified ? 1 : 0}|${state.reportGenerated ? 1 : 0}`;
}

function isGoalSatisfied(
  state: PlanningState,
  goal: GoalRequirements,
): boolean {
  if (goal.needsTaskQuery && !state.tasksQueried) return false;
  if (goal.needsCapacityInspection && !state.capacityInspected) return false;
  if (goal.needsOverloadCheck && !state.overloadChecked) return false;
  for (const key of goal.requiredMutationKeys) {
    if (!state.completedMutationKeys.includes(key)) return false;
  }
  if (goal.needsVerification && !state.outcomesVerified) return false;
  if (goal.needsReport && !state.reportGenerated) return false;
  return true;
}

export function planShortestValidWorkflow(params: {
  intent: InterpretedIntent;
  snapshot: WorkspaceSnapshot;
  actorRole: Role;
  currentMemberId?: string | null;
  maxAssignments?: number;
}): WorkflowPlan {
  const { intent, snapshot, actorRole, currentMemberId = null, maxAssignments } =
    params;

  const memberMap = new Map(snapshot.members.map((m) => [m.id, m]));
  const matchedTasks = filterMatchingTasks(intent, snapshot);

  const initialLoads: Record<string, number> = {};
  for (const member of snapshot.members) {
    initialLoads[member.id] = member.currentWorkload;
  }

  const simulatedLoads: Record<string, number> = { ...initialLoads };
  const plannedAssignments: PlannedAssignmentPreview[] = [];
  const skippedTasks: SkippedTaskDiagnostic[] = [];
  const unassignedDueToCapacity: SkippedTaskDiagnostic[] = [];
  const candidateActions: CandidateAction[] = [];
  const requiredMutationKeys: string[] = [];

  const hasBlockingAmbiguity = intent.ambiguities.some(
    (a) => a.severity === "blocking",
  );

  // Build query candidate
  const needsTaskQuery =
    intent.goalTypes.includes("find_tasks") ||
    intent.assignmentPolicy.enabled ||
    intent.statusTransition.enabled ||
    intent.reportSpec.enabled;

  if (needsTaskQuery) {
    candidateActions.push({
      actionId: "query_tasks",
      inputPayload: {
        priorities: intent.taskFilters.priorities,
        statuses: intent.taskFilters.statuses,
        overdueOnly: intent.taskFilters.overdueOnly,
        unassignedOnly: intent.taskFilters.unassignedOnly,
        unavailableAssigneeOnly: intent.taskFilters.unavailableAssigneeOnly,
        projectKeys: intent.taskFilters.projectKeys,
        taskIdentifiers: intent.taskFilters.taskIdentifiers,
        excludeCompleted: intent.taskFilters.excludeCompleted,
      },
      expectedPostcondition: `Queried ${matchedTasks.length} matching workspace task(s).`,
      tieKey: "01_query_tasks",
    });
  }

  const needsCapacityInspection =
    intent.assignmentPolicy.enabled || intent.workloadAnalysis.enabled;
  if (needsCapacityInspection) {
    candidateActions.push({
      actionId: "inspect_team_capacity",
      inputPayload: {
        requireAvailable: true,
        requireAssignable: true,
      },
      expectedPostcondition:
        "Evaluated live developer availability, assignability, and remaining capacity.",
      tieKey: "02_inspect_team_capacity",
    });
  }

  const needsOverloadCheck = intent.workloadAnalysis.enabled;
  if (needsOverloadCheck) {
    candidateActions.push({
      actionId: "check_overloaded_members",
      inputPayload: {
        includeUnavailable: true,
      },
      expectedPostcondition:
        "Identified overloaded and unavailable team members.",
      tieKey: "03_check_overloaded_members",
    });
  }

  // Build deterministic assignment/reassignment candidates within capacity bounds
  if (intent.assignmentPolicy.enabled && !hasBlockingAmbiguity) {
    const scope = intent.assignmentPolicy.targetScope;
    const capLimit =
      typeof maxAssignments === "number" ? maxAssignments : Number.POSITIVE_INFINITY;
    let assignedCount = 0;

    for (const task of matchedTasks) {
      if (task.status === "completed") {
        skippedTasks.push({
          taskId: task.id,
          taskIdentifier: task.identifier,
          title: task.title,
          reason: "Task is already completed.",
        });
        continue;
      }

      const currentAssignee = task.assigneeId
        ? memberMap.get(task.assigneeId) ?? null
        : null;

      const isTarget =
        scope === "unassigned"
          ? task.assigneeId === null
          : scope === "unavailable_assignees"
            ? Boolean(
                currentAssignee &&
                  currentAssignee.availability === "unavailable",
              )
            : scope === "specific_tasks"
              ? intent.taskFilters.taskIdentifiers
                  .map((x) => x.toUpperCase())
                  .includes(task.identifier.toUpperCase())
              : false;

      if (!isTarget) {
        skippedTasks.push({
          taskId: task.id,
          taskIdentifier: task.identifier,
          title: task.title,
          reason:
            scope === "unassigned" && currentAssignee
              ? `Already assigned to ${currentAssignee.name}; scope targets unassigned tasks.`
              : "Does not match assignment target scope.",
        });
        continue;
      }

      if (assignedCount >= capLimit) {
        skippedTasks.push({
          taskId: task.id,
          taskIdentifier: task.identifier,
          title: task.title,
          reason: `Skipped due to maxAssignments constraint (${capLimit}).`,
        });
        continue;
      }

      const eligible = getEligibleDevelopers(snapshot, simulatedLoads);
      const chosen = eligible[0];

      if (!chosen) {
        unassignedDueToCapacity.push({
          taskId: task.id,
          taskIdentifier: task.identifier,
          title: task.title,
          reason:
            "No available, assignable developer has remaining capacity without exceeding max_capacity.",
        });
        continue;
      }

      const actionId: ActionId =
        task.assigneeId === null ? "assign_task" : "reassign_task";
      const mutationKey = `${actionId}:${task.id}:${chosen.member.id}`;
      const loadBefore = chosen.currentLoad;
      const loadAfter = loadBefore + 1;
      simulatedLoads[chosen.member.id] = loadAfter;
      assignedCount++;

      // If reassigning from an existing member, adjust simulated load cleanly
      if (task.assigneeId && typeof simulatedLoads[task.assigneeId] === "number") {
        simulatedLoads[task.assigneeId] = Math.max(
          0,
          simulatedLoads[task.assigneeId] - 1,
        );
      }

      requiredMutationKeys.push(mutationKey);
      plannedAssignments.push({
        taskId: task.id,
        taskIdentifier: task.identifier,
        taskTitle: task.title,
        priority: task.priority,
        dueDate: task.dueDate,
        daysOverdue: getDaysOverdue(task, snapshot.referenceDate),
        previousAssigneeId: task.assigneeId,
        previousAssigneeName: currentAssignee?.name ?? null,
        targetAssigneeId: chosen.member.id,
        targetAssigneeName: chosen.member.name,
        targetLoadBefore: loadBefore,
        targetLoadAfter: loadAfter,
        targetMaxCapacity: chosen.member.maxCapacity,
      });

      candidateActions.push({
        actionId,
        inputPayload: {
          mutationKey,
          taskId: task.id,
          taskIdentifier: task.identifier,
          taskTitle: task.title,
          previousAssigneeId: task.assigneeId,
          newAssigneeId: chosen.member.id,
          newAssigneeName: chosen.member.name,
          expectedUpdatedAt: task.updatedAt,
          projectedLoadBefore: loadBefore,
          projectedLoadAfter: loadAfter,
          maxCapacity: chosen.member.maxCapacity,
        },
        expectedPostcondition: `${task.identifier} assigned to ${chosen.member.name} (${loadAfter}/${chosen.member.maxCapacity} active tasks).`,
        tieKey: `04_${actionId}_${task.identifier}`,
      });
    }
  }

  // Build status transition candidates if enabled
  if (
    intent.statusTransition.enabled &&
    intent.statusTransition.targetStatus &&
    !hasBlockingAmbiguity
  ) {
    const newStatus = intent.statusTransition.targetStatus;
    for (const task of matchedTasks) {
      if (task.status === newStatus) continue;
      const mutationKey = `update_task_status:${task.id}:${newStatus}`;
      requiredMutationKeys.push(mutationKey);
      candidateActions.push({
        actionId: "update_task_status",
        inputPayload: {
          mutationKey,
          taskId: task.id,
          taskIdentifier: task.identifier,
          previousStatus: task.status,
          newStatus,
          expectedUpdatedAt: task.updatedAt,
        },
        expectedPostcondition: `${task.identifier} status updated from ${task.status} to ${newStatus}.`,
        tieKey: `05_update_status_${task.identifier}`,
      });
    }
  }

  const hasMutations = requiredMutationKeys.length > 0;
  const needsVerification =
    hasMutations ||
    (intent.reportSpec.enabled && intent.reportSpec.includeVerificationMetrics);
  const needsReport = intent.reportSpec.enabled;

  if (needsVerification) {
    candidateActions.push({
      actionId: "verify_workflow_outcomes",
      inputPayload: {
        expectedTaskIds: plannedAssignments.map((a) => a.taskId),
        expectedMutationKeys: requiredMutationKeys,
        checkCapacityInvariant: true,
      },
      expectedPostcondition:
        "Verified post-execution task assignments, zero capacity overflow, and audit log emission.",
      tieKey: "06_verify_workflow_outcomes",
    });
  }

  if (needsReport) {
    candidateActions.push({
      actionId: "generate_verified_report",
      inputPayload: {
        format: intent.reportSpec.format,
        includeVerificationMetrics: intent.reportSpec.includeVerificationMetrics,
      },
      expectedPostcondition:
        "Generated structured report grounded strictly in verified database outcomes.",
      tieKey: "07_generate_verified_report",
    });
  }

  // Check authorization across candidate actions (including member ownership check for status updates)
  const authorizationErrors: string[] = [];
  for (const cand of candidateActions) {
    const def = ACTION_REGISTRY[cand.actionId];
    if (!def.requiredRoles.includes(actorRole)) {
      authorizationErrors.push(
        `Action '${def.id}' requires role [${def.requiredRoles.join(", ")}], but caller has role '${actorRole}'.`,
      );
    } else if (
      cand.actionId === "update_task_status" &&
      actorRole === "member"
    ) {
      const targetTask = snapshot.tasks.find(
        (t) => t.id === cand.inputPayload.taskId,
      );
      if (
        !currentMemberId ||
        !targetTask ||
        targetTask.assigneeId !== currentMemberId
      ) {
        authorizationErrors.push(
          `Member can only update status on own assigned tasks (${String(cand.inputPayload.taskIdentifier)} is not assigned to current member).`,
        );
      }
    }
  }

  const authorized = authorizationErrors.length === 0;

  // Bounded Dijkstra search for shortest valid workflow
  const maxDepth = Math.min(intent.constraints.maxSteps, 14);
  const maxVisitedStates = 250;

  const goal: GoalRequirements = {
    needsTaskQuery,
    needsCapacityInspection,
    needsOverloadCheck,
    requiredMutationKeys,
    needsVerification,
    needsReport,
  };

  type SearchNode = {
    state: PlanningState;
    cost: number;
    steps: Array<{
      candidate: CandidateAction;
      authorizedForActor: boolean;
      authorizationReason: string | null;
    }>;
    tiePath: string;
  };

  const startState: PlanningState = {
    tasksQueried: false,
    capacityInspected: false,
    overloadChecked: false,
    completedMutationKeys: [],
    memberProjectedLoads: { ...initialLoads },
    outcomesVerified: false,
    reportGenerated: false,
  };

  const queue: SearchNode[] = [
    { state: startState, cost: 0, steps: [], tiePath: "" },
  ];
  const bestCostByState = new Map<string, number>([
    [canonicalStateKey(startState), 0],
  ]);

  let exploredStatesCount = 0;
  let truncated = false;
  let solutionNode: SearchNode | null = null;

  // Use manager role when computing preview-only graph if actor is unauthorized,
  // so UI can transparently show which steps are blocked by RBAC.
  const planningRole: Role = authorized ? actorRole : "manager";

  while (queue.length > 0) {
    queue.sort((a, b) => {
      if (a.cost !== b.cost) return a.cost - b.cost;
      if (a.steps.length !== b.steps.length) {
        return a.steps.length - b.steps.length;
      }
      return a.tiePath.localeCompare(b.tiePath);
    });

    const current = queue.shift()!;
    exploredStatesCount++;

    if (isGoalSatisfied(current.state, goal)) {
      solutionNode = current;
      break;
    }

    if (exploredStatesCount >= maxVisitedStates) {
      truncated = true;
      break;
    }

    if (current.steps.length >= maxDepth) {
      continue;
    }

    for (const cand of candidateActions) {
      const def = ACTION_REGISTRY[cand.actionId];
      const parsedInput = def.inputSchema.safeParse(cand.inputPayload);
      if (!parsedInput.success) continue;

      const precheck = def.checkPreconditions({
        state: current.state,
        input: parsedInput.data,
        actorRole: planningRole,
        hasMutationsInPlan: hasMutations,
      });

      if (!precheck.satisfied) continue;

      const actorCheck = def.checkPreconditions({
        state: current.state,
        input: parsedInput.data,
        actorRole,
        hasMutationsInPlan: hasMutations,
      });

      let stepAuthorized = actorCheck.authorized;
      let stepAuthReason = actorCheck.authorized
        ? null
        : actorCheck.reasons[0] ?? "Unauthorized for current role.";

      if (
        stepAuthorized &&
        cand.actionId === "update_task_status" &&
        actorRole === "member"
      ) {
        const targetTask = snapshot.tasks.find(
          (t) => t.id === cand.inputPayload.taskId,
        );
        if (
          !currentMemberId ||
          !targetTask ||
          targetTask.assigneeId !== currentMemberId
        ) {
          stepAuthorized = false;
          stepAuthReason =
            "Members can only update status on their own assigned tasks.";
        }
      }

      const nextState = def.applyEffect(current.state, parsedInput.data);
      const nextCost = current.cost + def.cost;
      const key = canonicalStateKey(nextState);
      const existingBest = bestCostByState.get(key);

      if (existingBest !== undefined && existingBest <= nextCost) {
        continue;
      }

      bestCostByState.set(key, nextCost);
      queue.push({
        state: nextState,
        cost: nextCost,
        steps: [
          ...current.steps,
          {
            candidate: cand,
            authorizedForActor: stepAuthorized,
            authorizationReason: stepAuthReason,
          },
        ],
        tiePath: `${current.tiePath}>${cand.tieKey}`,
      });
    }
  }

  const steps: PlannedStep[] = (solutionNode?.steps ?? []).map((item, idx) => {
    const def = ACTION_REGISTRY[item.candidate.actionId];
    return {
      stepOrder: idx + 1,
      actionId: def.id,
      actionName: def.name,
      category: def.category,
      cost: def.cost,
      mutatesState: def.mutatesState,
      requiresConfirmation: def.requiresConfirmation,
      requiredRoles: [...def.requiredRoles],
      authorizedForActor: item.authorizedForActor,
      authorizationReason: item.authorizationReason,
      inputPayload: item.candidate.inputPayload,
      expectedPostcondition: item.candidate.expectedPostcondition,
      preconditions: [...def.preconditionsDescription],
    };
  });

  const capacityProjections: MemberCapacityProjection[] = snapshot.members.map(
    (m) => {
      const before = initialLoads[m.id] ?? m.currentWorkload;
      const after = simulatedLoads[m.id] ?? before;
      return {
        memberId: m.id,
        name: m.name,
        initials: m.initials,
        availability: m.availability,
        isAssignable: m.isAssignable !== false,
        loadBefore: before,
        loadAfter: after,
        maxCapacity: m.maxCapacity,
        assignedInPlan: Math.max(0, after - before),
      };
    },
  );

  const status: WorkflowPlan["status"] = hasBlockingAmbiguity
    ? "needs_clarification"
    : !solutionNode || truncated
      ? "planner_bounded"
      : !authorized
        ? "unauthorized"
        : "ready";

  const executable =
    status === "ready" && authorized && steps.length > 0 && !truncated;

  const planDigest = createHash("sha256")
    .update(
      JSON.stringify({
        snapshotDigest: snapshot.snapshotDigest,
        actorRole,
        objective: intent.rawObjective,
        steps: steps.map((s) => ({
          stepOrder: s.stepOrder,
          actionId: s.actionId,
          inputPayload: s.inputPayload,
        })),
      }),
    )
    .digest("hex");

  return {
    planId: `plan-${planDigest.slice(0, 12)}`,
    planDigest,
    snapshotDigest: snapshot.snapshotDigest,
    objective: intent.rawObjective,
    actorRole,
    status,
    authorized,
    executable,
    requiresConfirmation: hasMutations,
    hasMutations,
    totalCost: solutionNode?.cost ?? 0,
    stepCount: steps.length,
    steps,
    matchedTasksCount: matchedTasks.length,
    matchedTasks: matchedTasks.map((t) => ({
      id: t.id,
      identifier: t.identifier,
      title: t.title,
      priority: t.priority,
      status: t.status,
      dueDate: t.dueDate,
      isOverdue: isTaskOverdue(t, snapshot.referenceDate),
      daysOverdue: getDaysOverdue(t, snapshot.referenceDate),
      assigneeId: t.assigneeId,
      assigneeName: t.assigneeId
        ? memberMap.get(t.assigneeId)?.name ?? null
        : null,
    })),
    plannedAssignments,
    skippedTasks,
    unassignedDueToCapacity,
    capacityProjections,
    authorizationErrors,
    plannerDiagnostics: {
      exploredStatesCount,
      maxDepth,
      maxVisitedStates,
      truncated,
    },
  };
}
