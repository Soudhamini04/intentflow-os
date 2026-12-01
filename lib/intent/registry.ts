import { z } from "zod";
import type { Role } from "../types";
import { PriorityLevelSchema, TaskStatusSchema } from "./schema";

export const ActionIdSchema = z.enum([
  "query_tasks",
  "inspect_team_capacity",
  "check_overloaded_members",
  "assign_task",
  "reassign_task",
  "update_task_status",
  "verify_workflow_outcomes",
  "generate_verified_report",
]);

export type ActionId = z.infer<typeof ActionIdSchema>;

export type ActionCategory = "read" | "mutate" | "verify" | "report";

export type PlanningState = {
  tasksQueried: boolean;
  capacityInspected: boolean;
  overloadChecked: boolean;
  completedMutationKeys: string[];
  memberProjectedLoads: Record<string, number>;
  outcomesVerified: boolean;
  reportGenerated: boolean;
};

export type PreconditionEvaluation = {
  satisfied: boolean;
  authorized: boolean;
  reasons: string[];
};

export const QueryTasksInputSchema = z.object({
  priorities: z.array(PriorityLevelSchema),
  statuses: z.array(TaskStatusSchema),
  overdueOnly: z.boolean(),
  unassignedOnly: z.boolean(),
  unavailableAssigneeOnly: z.boolean(),
  projectKeys: z.array(z.string()),
  taskIdentifiers: z.array(z.string()),
  excludeCompleted: z.boolean(),
});

export const InspectCapacityInputSchema = z.object({
  requireAvailable: z.boolean(),
  requireAssignable: z.boolean(),
});

export const CheckOverloadedInputSchema = z.object({
  includeUnavailable: z.boolean(),
});

export const AssignTaskInputSchema = z.object({
  mutationKey: z.string().min(1),
  taskId: z.string().min(1),
  taskIdentifier: z.string().min(1),
  taskTitle: z.string().min(1),
  previousAssigneeId: z.string().nullable(),
  newAssigneeId: z.string().min(1),
  newAssigneeName: z.string().min(1),
  expectedUpdatedAt: z.string().min(1),
  projectedLoadBefore: z.number().int().min(0),
  projectedLoadAfter: z.number().int().min(1),
  maxCapacity: z.number().int().min(1),
});

export const UpdateTaskStatusInputSchema = z.object({
  mutationKey: z.string().min(1),
  taskId: z.string().min(1),
  taskIdentifier: z.string().min(1),
  previousStatus: TaskStatusSchema,
  newStatus: TaskStatusSchema,
  expectedUpdatedAt: z.string().min(1),
});

export const VerifyOutcomesInputSchema = z.object({
  expectedTaskIds: z.array(z.string()),
  expectedMutationKeys: z.array(z.string()),
  checkCapacityInvariant: z.boolean(),
});

export const GenerateReportInputSchema = z.object({
  format: z.enum(["verified_summary", "audit_breakdown", "workload_report"]),
  includeVerificationMetrics: z.boolean(),
});

export type ActionDefinition<TInput = unknown> = {
  id: ActionId;
  name: string;
  description: string;
  category: ActionCategory;
  requiredRoles: readonly Role[];
  mutatesState: boolean;
  requiresConfirmation: boolean;
  cost: number;
  preconditionsDescription: readonly string[];
  effectsDescription: readonly string[];
  inputSchema: z.ZodType<TInput>;
  checkPreconditions: (params: {
    state: PlanningState;
    input: TInput;
    actorRole: Role;
    hasMutationsInPlan: boolean;
  }) => PreconditionEvaluation;
  applyEffect: (state: PlanningState, input: TInput) => PlanningState;
};

function defineAction<TInput>(
  definition: ActionDefinition<TInput>,
): ActionDefinition<unknown> {
  return definition as ActionDefinition<unknown>;
}

function hasRole(requiredRoles: readonly Role[], actorRole: Role): boolean {
  return requiredRoles.includes(actorRole);
}

export const ACTION_REGISTRY: Record<ActionId, ActionDefinition<unknown>> = {
  query_tasks: defineAction({
    id: "query_tasks",
    name: "Query Workspace Tasks",
    description:
      "Reads live tasks matching priority, deadline, project, and assignment predicates.",
    category: "read",
    requiredRoles: ["manager", "member", "viewer"],
    mutatesState: false,
    requiresConfirmation: false,
    cost: 1,
    preconditionsDescription: [
      "Caller has an active workspace profile (Manager, Member, or Viewer).",
    ],
    effectsDescription: [
      "Populates matching task set and overdue telemetry (tasksQueried = true).",
    ],
    inputSchema: QueryTasksInputSchema,
    checkPreconditions: ({ state, actorRole }) => {
      const authorized = hasRole(["manager", "member", "viewer"], actorRole);
      const reasons: string[] = [];
      if (!authorized) reasons.push(`Role '${actorRole}' is not authorized.`);
      if (state.tasksQueried) reasons.push("Tasks already queried.");
      return {
        satisfied: authorized && !state.tasksQueried,
        authorized,
        reasons,
      };
    },
    applyEffect: (state) => ({
      ...state,
      tasksQueried: true,
    }),
  }),

  inspect_team_capacity: defineAction({
    id: "inspect_team_capacity",
    name: "Inspect Developer Capacity",
    description:
      "Evaluates live developer availability, assignability, and active workload headroom.",
    category: "read",
    requiredRoles: ["manager", "member", "viewer"],
    mutatesState: false,
    requiresConfirmation: false,
    cost: 1,
    preconditionsDescription: [
      "Caller has an active workspace profile.",
    ],
    effectsDescription: [
      "Populates eligible developers with remaining capacity (capacityInspected = true).",
    ],
    inputSchema: InspectCapacityInputSchema,
    checkPreconditions: ({ state, actorRole }) => {
      const authorized = hasRole(["manager", "member", "viewer"], actorRole);
      const reasons: string[] = [];
      if (!authorized) reasons.push(`Role '${actorRole}' is not authorized.`);
      if (state.capacityInspected) reasons.push("Capacity already inspected.");
      return {
        satisfied: authorized && !state.capacityInspected,
        authorized,
        reasons,
      };
    },
    applyEffect: (state) => ({
      ...state,
      capacityInspected: true,
    }),
  }),

  check_overloaded_members: defineAction({
    id: "check_overloaded_members",
    name: "Audit Workload & Overloaded Members",
    description:
      "Identifies developers exceeding max_capacity or marked unavailable with active tasks.",
    category: "read",
    requiredRoles: ["manager", "member", "viewer"],
    mutatesState: false,
    requiresConfirmation: false,
    cost: 1,
    preconditionsDescription: [
      "Developer capacity snapshot is inspected (capacityInspected = true).",
    ],
    effectsDescription: [
      "Produces overloaded and unavailable member diagnostics (overloadChecked = true).",
    ],
    inputSchema: CheckOverloadedInputSchema,
    checkPreconditions: ({ state, actorRole }) => {
      const authorized = hasRole(["manager", "member", "viewer"], actorRole);
      const reasons: string[] = [];
      if (!authorized) reasons.push(`Role '${actorRole}' is not authorized.`);
      if (!state.capacityInspected) {
        reasons.push("Requires inspect_team_capacity before overload audit.");
      }
      if (state.overloadChecked) reasons.push("Overload audit already completed.");
      return {
        satisfied: authorized && state.capacityInspected && !state.overloadChecked,
        authorized,
        reasons,
      };
    },
    applyEffect: (state) => ({
      ...state,
      overloadChecked: true,
    }),
  }),

  assign_task: defineAction({
    id: "assign_task",
    name: "Assign Task Within Capacity",
    description:
      "Atomically assigns an unassigned task to an available, assignable developer via controlled DB RPC.",
    category: "mutate",
    requiredRoles: ["manager"],
    mutatesState: true,
    requiresConfirmation: true,
    cost: 3,
    preconditionsDescription: [
      "Caller role is Manager.",
      "Tasks and developer capacity have been inspected.",
      "Target developer is available, assignable, and below max_capacity.",
      "Explicit user confirmation is granted before mutation.",
    ],
    effectsDescription: [
      "Assigns task in PostgreSQL via execute_workflow_assignment -> reassign_task RPC.",
      "Increments developer projected workload by 1 and records atomic audit log.",
    ],
    inputSchema: AssignTaskInputSchema,
    checkPreconditions: ({ state, input, actorRole }) => {
      const authorized = hasRole(["manager"], actorRole);
      const reasons: string[] = [];
      if (!authorized) {
        reasons.push(
          `Role '${actorRole}' cannot execute assign_task (requires 'manager').`,
        );
      }
      if (!state.tasksQueried) {
        reasons.push("Requires query_tasks precondition.");
      }
      if (!state.capacityInspected) {
        reasons.push("Requires inspect_team_capacity precondition.");
      }
      if (state.completedMutationKeys.includes(input.mutationKey)) {
        reasons.push("Assignment already planned in current path.");
      }
      const currentLoad =
        state.memberProjectedLoads[input.newAssigneeId] ??
        input.projectedLoadBefore;
      if (currentLoad + 1 > input.maxCapacity) {
        reasons.push(
          `Capacity overflow for ${input.newAssigneeName} (${currentLoad}/${input.maxCapacity}).`,
        );
      }
      return {
        satisfied:
          authorized &&
          state.tasksQueried &&
          state.capacityInspected &&
          !state.completedMutationKeys.includes(input.mutationKey) &&
          currentLoad + 1 <= input.maxCapacity,
        authorized,
        reasons,
      };
    },
    applyEffect: (state, input) => {
      const currentLoad =
        state.memberProjectedLoads[input.newAssigneeId] ??
        input.projectedLoadBefore;
      return {
        ...state,
        completedMutationKeys: [
          ...state.completedMutationKeys,
          input.mutationKey,
        ],
        memberProjectedLoads: {
          ...state.memberProjectedLoads,
          [input.newAssigneeId]: currentLoad + 1,
        },
        outcomesVerified: false,
      };
    },
  }),

  reassign_task: defineAction({
    id: "reassign_task",
    name: "Reassign Task Within Capacity",
    description:
      "Reassigns an active task from an unavailable or overloaded developer to an available peer within capacity.",
    category: "mutate",
    requiredRoles: ["manager"],
    mutatesState: true,
    requiresConfirmation: true,
    cost: 4,
    preconditionsDescription: [
      "Caller role is Manager.",
      "Tasks and developer capacity have been inspected.",
      "Target developer is available, assignable, and below max_capacity.",
    ],
    effectsDescription: [
      "Reassigns task atomically via execute_workflow_assignment -> reassign_task RPC.",
      "Updates projected developer workloads and writes TASK_REASSIGNED audit event.",
    ],
    inputSchema: AssignTaskInputSchema,
    checkPreconditions: ({ state, input, actorRole }) => {
      const authorized = hasRole(["manager"], actorRole);
      const reasons: string[] = [];
      if (!authorized) {
        reasons.push(
          `Role '${actorRole}' cannot execute reassign_task (requires 'manager').`,
        );
      }
      if (!state.tasksQueried) reasons.push("Requires query_tasks precondition.");
      if (!state.capacityInspected) {
        reasons.push("Requires inspect_team_capacity precondition.");
      }
      if (state.completedMutationKeys.includes(input.mutationKey)) {
        reasons.push("Reassignment already planned in current path.");
      }
      const currentLoad =
        state.memberProjectedLoads[input.newAssigneeId] ??
        input.projectedLoadBefore;
      if (currentLoad + 1 > input.maxCapacity) {
        reasons.push(
          `Capacity overflow for ${input.newAssigneeName} (${currentLoad}/${input.maxCapacity}).`,
        );
      }
      return {
        satisfied:
          authorized &&
          state.tasksQueried &&
          state.capacityInspected &&
          !state.completedMutationKeys.includes(input.mutationKey) &&
          currentLoad + 1 <= input.maxCapacity,
        authorized,
        reasons,
      };
    },
    applyEffect: (state, input) => {
      const currentLoad =
        state.memberProjectedLoads[input.newAssigneeId] ??
        input.projectedLoadBefore;
      const nextLoads = {
        ...state.memberProjectedLoads,
        [input.newAssigneeId]: currentLoad + 1,
      };
      if (input.previousAssigneeId) {
        const prevLoad = nextLoads[input.previousAssigneeId];
        if (typeof prevLoad === "number" && prevLoad > 0) {
          nextLoads[input.previousAssigneeId] = prevLoad - 1;
        }
      }
      return {
        ...state,
        completedMutationKeys: [
          ...state.completedMutationKeys,
          input.mutationKey,
        ],
        memberProjectedLoads: nextLoads,
        outcomesVerified: false,
      };
    },
  }),

  update_task_status: defineAction({
    id: "update_task_status",
    name: "Update Task Status",
    description:
      "Transitions task status subject to RLS, column triggers, and completion reopen capacity checks.",
    category: "mutate",
    requiredRoles: ["manager", "member"],
    mutatesState: true,
    requiresConfirmation: true,
    cost: 2,
    preconditionsDescription: [
      "Caller role is Manager or assigned Member.",
      "Target task has been queried.",
    ],
    effectsDescription: [
      "Updates task status and records TASK_STATUS_UPDATED audit diff.",
    ],
    inputSchema: UpdateTaskStatusInputSchema,
    checkPreconditions: ({ state, input, actorRole }) => {
      const authorized = hasRole(["manager", "member"], actorRole);
      const reasons: string[] = [];
      if (!authorized) {
        reasons.push(
          `Role '${actorRole}' cannot execute update_task_status.`,
        );
      }
      if (!state.tasksQueried) reasons.push("Requires query_tasks precondition.");
      if (state.completedMutationKeys.includes(input.mutationKey)) {
        reasons.push("Status update already planned.");
      }
      return {
        satisfied:
          authorized &&
          state.tasksQueried &&
          !state.completedMutationKeys.includes(input.mutationKey),
        authorized,
        reasons,
      };
    },
    applyEffect: (state, input) => ({
      ...state,
      completedMutationKeys: [
        ...state.completedMutationKeys,
        input.mutationKey,
      ],
      outcomesVerified: false,
    }),
  }),

  verify_workflow_outcomes: defineAction({
    id: "verify_workflow_outcomes",
    name: "Verify Post-Execution Outcomes",
    description:
      "Re-queries PostgreSQL tasks, derived workloads, and audit logs to verify postconditions.",
    category: "verify",
    requiredRoles: ["manager", "member", "viewer"],
    mutatesState: false,
    requiresConfirmation: false,
    cost: 1,
    preconditionsDescription: [
      "All planned task queries and mutations have completed.",
    ],
    effectsDescription: [
      "Confirms persisted task state, capacity invariants, and audit events (outcomesVerified = true).",
    ],
    inputSchema: VerifyOutcomesInputSchema,
    checkPreconditions: ({ state, input, actorRole }) => {
      const authorized = hasRole(["manager", "member", "viewer"], actorRole);
      const allMutationsApplied = input.expectedMutationKeys.every((k) =>
        state.completedMutationKeys.includes(k),
      );
      const reasons: string[] = [];
      if (!authorized) reasons.push(`Role '${actorRole}' is not authorized.`);
      if (!state.tasksQueried) reasons.push("Requires query_tasks precondition.");
      if (!allMutationsApplied) {
        reasons.push("All planned mutations must precede outcome verification.");
      }
      if (state.outcomesVerified) {
        reasons.push("Outcomes already verified.");
      }
      return {
        satisfied:
          authorized &&
          state.tasksQueried &&
          allMutationsApplied &&
          !state.outcomesVerified,
        authorized,
        reasons,
      };
    },
    applyEffect: (state) => ({
      ...state,
      outcomesVerified: true,
    }),
  }),

  generate_verified_report: defineAction({
    id: "generate_verified_report",
    name: "Generate Verified Report",
    description:
      "Compiles a deterministic report strictly from verified database records and execution results.",
    category: "report",
    requiredRoles: ["manager", "member", "viewer"],
    mutatesState: false,
    requiresConfirmation: false,
    cost: 1,
    preconditionsDescription: [
      "Required workspace data has been queried.",
      "If mutations occurred, post-execution outcomes are verified.",
    ],
    effectsDescription: [
      "Emits structured verified execution report (reportGenerated = true).",
    ],
    inputSchema: GenerateReportInputSchema,
    checkPreconditions: ({ state, actorRole, hasMutationsInPlan }) => {
      const authorized = hasRole(["manager", "member", "viewer"], actorRole);
      const reasons: string[] = [];
      if (!authorized) reasons.push(`Role '${actorRole}' is not authorized.`);
      if (!state.tasksQueried && !state.capacityInspected) {
        reasons.push("Requires at least one workspace query precondition.");
      }
      if (hasMutationsInPlan && !state.outcomesVerified) {
        reasons.push(
          "Mutating workflows require verify_workflow_outcomes before generating a verified report.",
        );
      }
      if (state.reportGenerated) reasons.push("Report already generated.");
      return {
        satisfied:
          authorized &&
          (state.tasksQueried || state.capacityInspected) &&
          (!hasMutationsInPlan || state.outcomesVerified) &&
          !state.reportGenerated,
        authorized,
        reasons,
      };
    },
    applyEffect: (state) => ({
      ...state,
      reportGenerated: true,
    }),
  }),
};

export function listActionRegistryMetadata() {
  return Object.values(ACTION_REGISTRY).map((action) => ({
    id: action.id,
    name: action.name,
    description: action.description,
    category: action.category,
    requiredRoles: [...action.requiredRoles],
    mutatesState: action.mutatesState,
    requiresConfirmation: action.requiresConfirmation,
    cost: action.cost,
    preconditionsDescription: [...action.preconditionsDescription],
    effectsDescription: [...action.effectsDescription],
  }));
}
