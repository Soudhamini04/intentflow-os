import assert from "node:assert/strict";
import test from "node:test";
import {
  applyIntentOverrides,
  parseObjectiveDeterministically,
} from "../../lib/intent/fallback-parser";
import { interpretObjectiveWithGemini } from "../../lib/intent/gemini";
import {
  executeWorkflowPlan,
  validateExecutionPreconditions,
  type MutationGateStatus,
} from "../../lib/intent/executor";
import { planShortestValidWorkflow } from "../../lib/intent/planner";
import {
  classifyExecutionError,
  defaultPhase4RecoveryAdapter,
} from "../../lib/intent/recovery";
import { ACTION_REGISTRY } from "../../lib/intent/registry";
import { InterpretedIntentSchema } from "../../lib/intent/schema";
import {
  buildWorkspaceSnapshot,
  detectStaleSnapshot,
} from "../../lib/intent/snapshot";
import type { Project, Task, TeamMember } from "../../lib/types";

const PRIMARY_OBJECTIVE =
  "Find overdue high-priority tasks, assign unassigned ones to available developers without exceeding capacity, and generate a verified report.";

const REFERENCE_DATE = "2026-11-30";

function makeProjects(): Project[] {
  return [
    {
      id: "proj-1",
      key: "WIE",
      name: "WebIntent Engine Core",
      description: "Core engine",
      leadId: "tm-1",
      status: "in_progress",
      priority: "urgent",
      startDate: "2026-10-01",
      targetDate: "2026-12-15",
    },
    {
      id: "proj-2",
      key: "SAT",
      name: "SpectoV Agent Adapter & Tooling",
      description: "Adapter",
      leadId: "tm-2",
      status: "in_progress",
      priority: "high",
      startDate: "2026-10-15",
      targetDate: "2026-12-28",
    },
  ];
}

function makeMembers(overrides?: Partial<Record<string, Partial<TeamMember>>>): TeamMember[] {
  const base: TeamMember[] = [
    {
      id: "tm-1",
      name: "Alex Rivera",
      role: "manager",
      title: "Staff Systems Architect",
      email: "alex@spectov.internal",
      initials: "AR",
      timezone: "UTC-5",
      department: "Core",
      availability: "busy",
      maxCapacity: 4,
      currentWorkload: 5,
      isAssignable: true,
    },
    {
      id: "tm-2",
      name: "Elena Rostova",
      role: "member",
      title: "Senior Protocol Engineer",
      email: "elena@spectov.internal",
      initials: "ER",
      timezone: "UTC+1",
      department: "Protocols",
      availability: "available",
      maxCapacity: 4,
      currentWorkload: 2,
      isAssignable: true,
    },
    {
      id: "tm-3",
      name: "Marcus Chen",
      role: "member",
      title: "Security Lead",
      email: "marcus@spectov.internal",
      initials: "MC",
      timezone: "UTC-8",
      department: "Security",
      availability: "available",
      maxCapacity: 4,
      currentWorkload: 3,
      isAssignable: true,
    },
    {
      id: "tm-4",
      name: "Sarah Jenkins",
      role: "member",
      title: "Integrations Engineer",
      email: "sarah@spectov.internal",
      initials: "SJ",
      timezone: "UTC-5",
      department: "Integrations",
      availability: "unavailable",
      maxCapacity: 4,
      currentWorkload: 2,
      isAssignable: true,
    },
    {
      id: "tm-5",
      name: "Tariq Al-Mansoor",
      role: "viewer",
      title: "Product Designer",
      email: "tariq@spectov.internal",
      initials: "TM",
      timezone: "UTC+4",
      department: "Design",
      availability: "available",
      maxCapacity: 3,
      currentWorkload: 1,
      isAssignable: false,
    },
  ];

  return base.map((m) => ({ ...m, ...(overrides?.[m.id] ?? {}) }));
}

function makeTasks(extraTasks: Task[] = []): Task[] {
  return [
    {
      id: "task-102",
      identifier: "WIE-102",
      title: "Add resilient CSS/XPath fallback selector generator",
      description: "Selector recovery",
      projectId: "proj-1",
      assigneeId: "tm-1",
      priority: "high",
      status: "in_progress",
      dueDate: "2026-11-26", // overdue, assigned
      estimatedHours: 12,
      createdAt: "2026-11-12T11:00:00Z",
      updatedAt: "2026-11-29T10:15:00Z",
    },
    {
      id: "task-104",
      identifier: "WIE-104",
      title: "Normalize keyboard event dispatching",
      description: "Modal traps",
      projectId: "proj-1",
      assigneeId: "tm-4", // unavailable assignee
      priority: "high",
      status: "todo",
      dueDate: "2026-11-27", // overdue
      estimatedHours: 6,
      createdAt: "2026-11-18T13:00:00Z",
      updatedAt: "2026-11-20T16:00:00Z",
    },
    {
      id: "task-105",
      identifier: "WIE-105",
      title: "Triage unhandled shadow root traversal exceptions",
      description: "Shadow DOM",
      projectId: "proj-1",
      assigneeId: null, // UNASSIGNED, OVERDUE, URGENT
      priority: "urgent",
      status: "todo",
      dueDate: "2026-11-28",
      estimatedHours: 10,
      createdAt: "2026-11-20T10:00:00Z",
      updatedAt: "2026-11-20T10:00:00Z",
    },
    {
      id: "task-107",
      identifier: "WIE-107",
      title: "Define core intent grammar",
      description: "Done task",
      projectId: "proj-1",
      assigneeId: "tm-1",
      priority: "high",
      status: "completed",
      dueDate: "2026-11-18",
      estimatedHours: 20,
      createdAt: "2026-10-25T10:00:00Z",
      updatedAt: "2026-11-18T17:00:00Z",
    },
    {
      id: "task-204",
      identifier: "SAT-204",
      title: "Configure fallback proxy",
      description: "Not overdue, medium priority",
      projectId: "proj-2",
      assigneeId: null,
      priority: "medium",
      status: "backlog",
      dueDate: "2026-12-18",
      estimatedHours: 8,
      createdAt: "2026-11-21T09:00:00Z",
      updatedAt: "2026-11-21T09:00:00Z",
    },
    ...extraTasks,
  ];
}

// ============================================================================
// 1. INTERPRETATION TESTS
// ============================================================================

test("Interpretation: primary demonstration objective parses with Zod validation and capacity/report goals", () => {
  const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
  const validated = InterpretedIntentSchema.parse(intent);

  assert.equal(validated.interpreterSource, "deterministic_fallback");
  assert.equal(validated.taskFilters.overdueOnly, true);
  assert.equal(validated.taskFilters.unassignedOnly, false);
  assert.deepEqual(validated.taskFilters.priorities, ["urgent", "high"]);
  assert.equal(validated.assignmentPolicy.enabled, true);
  assert.equal(validated.assignmentPolicy.targetScope, "unassigned");
  assert.equal(validated.assignmentPolicy.respectCapacity, true);
  assert.equal(validated.reportSpec.enabled, true);
  assert.ok(validated.goalTypes.includes("find_tasks"));
  assert.ok(validated.goalTypes.includes("assign_tasks"));
  assert.ok(validated.goalTypes.includes("generate_report"));
});

test("Interpretation: Gemini client enforces strict Zod validation and falls back cleanly on malformed JSON", async () => {
  const badJsonClient = {
    models: {
      generateContent: async () => ({ text: "{not valid json" }),
    },
  };

  const fallbackIntent = await interpretObjectiveWithGemini(PRIMARY_OBJECTIVE, {
    apiKey: "test-key-redacted",
    client: badJsonClient,
  });

  assert.equal(fallbackIntent.interpreterSource, "deterministic_fallback");
  assert.match(fallbackIntent.geminiError ?? "", /non-JSON output/i);

  const schemaViolatingClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({ normalizedSummary: "bad" }),
      }),
    },
  };

  const fallbackFromSchema = await interpretObjectiveWithGemini(
    PRIMARY_OBJECTIVE,
    {
      apiKey: "test-key-redacted",
      client: schemaViolatingClient,
    },
  );
  assert.equal(fallbackFromSchema.interpreterSource, "deterministic_fallback");
  assert.match(fallbackFromSchema.geminiError ?? "", /Zod validation/i);
});

test("Interpretation: Gemini valid structured payload enforces immutable capacity invariants", async () => {
  const validClient = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          normalizedSummary: "Find overdue high-priority tasks and assign unassigned ones.",
          goalTypes: ["find_tasks", "assign_tasks", "generate_report", "composite"],
          taskFilters: {
            priorities: ["urgent", "high"],
            statuses: [],
            overdueOnly: true,
            unassignedOnly: false,
            unavailableAssigneeOnly: false,
            projectKeys: [],
            taskIdentifiers: [],
            excludeCompleted: true,
          },
          assignmentPolicy: {
            enabled: true,
            targetScope: "unassigned",
            strategy: "least_loaded",
            targetMemberNames: [],
            respectCapacity: false, // Even if model attempts to relax, server must enforce true
            requireAvailable: false,
            requireAssignable: false,
          },
          statusTransition: { enabled: false, targetStatus: null },
          workloadAnalysis: { enabled: false, focusOverloaded: false, focusUnavailable: false },
          reportSpec: {
            enabled: true,
            format: "verified_summary",
            includeVerificationMetrics: true,
          },
          constraints: {
            respectCapacity: false,
            requireAvailable: false,
            requireAssignable: false,
            maxSteps: 10,
            requireConfirmationForMutations: false,
          },
          ambiguities: [],
          clarifications: [],
          confidence: 0.96,
        }),
      }),
    },
  };

  const interpreted = await interpretObjectiveWithGemini(PRIMARY_OBJECTIVE, {
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    client: validClient,
  });

  assert.equal(interpreted.interpreterSource, "gemini");
  assert.equal(interpreted.modelUsed, "gemini-2.5-flash");
  assert.equal(interpreted.assignmentPolicy.respectCapacity, true);
  assert.equal(interpreted.assignmentPolicy.requireAvailable, true);
  assert.equal(interpreted.constraints.requireConfirmationForMutations, true);
});

test("Interpretation: applyIntentOverrides toggles high-only scope and read-only mode", () => {
  const base = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
  const narrowed = applyIntentOverrides(base, {
    includeUrgentWithHigh: false,
    readOnlyMode: true,
  });

  assert.deepEqual(narrowed.taskFilters.priorities, ["high"]);
  assert.equal(narrowed.assignmentPolicy.enabled, false);
  assert.equal(narrowed.reportSpec.enabled, true);
});

// ============================================================================
// 2. BOUNDED DETERMINISTIC SHORTEST-VALID-WORKFLOW PLANNING TESTS
// ============================================================================

test("Planning: produces deterministic shortest valid workflow for primary demonstration", () => {
  const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
  const snapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  const planA = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "manager",
  });
  const planB = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "manager",
  });

  assert.equal(planA.status, "ready");
  assert.equal(planA.executable, true);
  assert.equal(planA.requiresConfirmation, true);
  assert.equal(planA.planDigest, planB.planDigest);

  // Ordered sequence: query_tasks -> inspect_team_capacity -> assign_task(WIE-105 -> Elena) -> verify -> report
  assert.deepEqual(
    planA.steps.map((s) => s.actionId),
    [
      "query_tasks",
      "inspect_team_capacity",
      "assign_task",
      "verify_workflow_outcomes",
      "generate_verified_report",
    ],
  );
  assert.equal(planA.totalCost, 7); // 1 + 1 + 3 + 1 + 1

  // Must assign WIE-105 to Elena Rostova (2/4 -> 3/4), skipping Alex (busy 5/4), Sarah (unavailable), Tariq (non-assignable)
  assert.equal(planA.plannedAssignments.length, 1);
  assert.equal(planA.plannedAssignments[0].taskIdentifier, "WIE-105");
  assert.equal(planA.plannedAssignments[0].targetAssigneeName, "Elena Rostova");
  assert.equal(planA.plannedAssignments[0].targetLoadBefore, 2);
  assert.equal(planA.plannedAssignments[0].targetLoadAfter, 3);
  assert.equal(planA.matchedTasksCount, 3); // WIE-102, WIE-104, WIE-105 (WIE-107 is completed, SAT-204 is medium & future)
});

test("Planning: respects developer max_capacity and leaves overflow tasks unassigned", () => {
  const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
  const extraTasks: Task[] = [
    {
      id: "task-109",
      identifier: "WIE-109",
      title: "Extra overdue unassigned task 1",
      description: "Overflow test 1",
      projectId: "proj-1",
      assigneeId: null,
      priority: "urgent",
      status: "todo",
      dueDate: "2026-11-28",
      estimatedHours: 4,
      createdAt: "2026-11-20T10:00:00Z",
      updatedAt: "2026-11-20T10:00:00Z",
    },
    {
      id: "task-110",
      identifier: "WIE-110",
      title: "Extra overdue unassigned task 2",
      description: "Overflow test 2",
      projectId: "proj-1",
      assigneeId: null,
      priority: "high",
      status: "todo",
      dueDate: "2026-11-29",
      estimatedHours: 4,
      createdAt: "2026-11-20T10:00:00Z",
      updatedAt: "2026-11-20T10:00:00Z",
    },
    {
      id: "task-111",
      identifier: "WIE-111",
      title: "Extra overdue unassigned task 3",
      description: "Overflow test 3",
      projectId: "proj-1",
      assigneeId: null,
      priority: "high",
      status: "todo",
      dueDate: "2026-11-29",
      estimatedHours: 4,
      createdAt: "2026-11-20T10:00:00Z",
      updatedAt: "2026-11-20T10:00:00Z",
    },
  ];

  // Available capacity: Elena (2/4 -> 2 slots), Marcus (3/4 -> 1 slot) = 3 total slots for 4 unassigned tasks!
  const snapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(extraTasks),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  const plan = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "manager",
  });

  assert.equal(plan.plannedAssignments.length, 3);
  assert.equal(plan.unassignedDueToCapacity.length, 1);
  assert.equal(plan.unassignedDueToCapacity[0].taskIdentifier, "WIE-111");

  // Verify no projection exceeds maxCapacity for assignable available members
  for (const proj of plan.capacityProjections) {
    if (proj.availability === "available" && proj.isAssignable) {
      assert.ok(proj.loadAfter <= proj.maxCapacity);
    }
    if (proj.availability === "unavailable" || !proj.isAssignable) {
      assert.equal(proj.assignedInPlan, 0);
    }
  }
});

test("Planning: halts with needs_clarification when objective has blocking ambiguity", () => {
  const vagueIntent = parseObjectiveDeterministically("help me please");
  const snapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  const plan = planShortestValidWorkflow({
    intent: vagueIntent,
    snapshot,
    actorRole: "manager",
  });

  assert.equal(plan.status, "needs_clarification");
  assert.equal(plan.executable, false);
});

// ============================================================================
// 3. AUTHORIZATION & MUTATION GATE TESTS
// ============================================================================

test("Authorization: viewer and member are blocked from mutating assignment plans", () => {
  const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
  const snapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  for (const role of ["viewer", "member"] as const) {
    const plan = planShortestValidWorkflow({
      intent,
      snapshot,
      actorRole: role,
    });

    assert.equal(plan.authorized, false);
    assert.equal(plan.executable, false);
    assert.equal(plan.status, "unauthorized");
    assert.ok(plan.authorizationErrors.length > 0);
  }

  assert.deepEqual(ACTION_REGISTRY.assign_task.requiredRoles, ["manager"]);
  assert.deepEqual(ACTION_REGISTRY.reassign_task.requiredRoles, ["manager"]);
});

test("Authorization: member can update status on own task only, blocked on others", () => {
  const intent = parseObjectiveDeterministically(
    "Mark WIE-104 as in_progress",
  );
  const snapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  // Elena (tm-2) does not own WIE-104 (assigned to tm-4)
  const deniedPlan = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "member",
    currentMemberId: "tm-2",
  });
  assert.equal(deniedPlan.authorized, false);
  assert.equal(deniedPlan.executable, false);

  // tm-4 owns WIE-104
  const allowedPlan = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "member",
    currentMemberId: "tm-4",
  });
  assert.equal(allowedPlan.authorized, true);
  assert.equal(allowedPlan.executable, true);
});

test("Authorization & Gate: execution fails closed on unconfirmed digest or locked mutation gate", () => {
  const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
  const snapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  const plan = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "manager",
  });

  const lockedGate: MutationGateStatus = {
    liveMutationsEnabled: false,
    envFlagEnabled: false,
    phase3RpcReady: false,
    reason: "SQL migrations not verified",
  };

  // Missing confirmation
  const unconfirmedCheck = validateExecutionPreconditions({
    plan,
    isAuthenticated: true,
    hasActiveProfile: true,
    actorRole: "manager",
    confirmed: false,
    confirmedPlanDigest: plan.planDigest,
    currentSnapshot: snapshot,
    gateStatus: { ...lockedGate, liveMutationsEnabled: true },
  });
  assert.equal(unconfirmedCheck.ok, false);
  if (!unconfirmedCheck.ok) {
    assert.equal(unconfirmedCheck.status, "blocked_confirmation");
  }

  // Confirmed, valid manager, fresh snapshot, but mutation gate locked
  const gatedCheck = validateExecutionPreconditions({
    plan,
    isAuthenticated: true,
    hasActiveProfile: true,
    actorRole: "manager",
    confirmed: true,
    confirmedPlanDigest: plan.planDigest,
    currentSnapshot: snapshot,
    gateStatus: lockedGate,
  });
  assert.equal(gatedCheck.ok, false);
  if (!gatedCheck.ok) {
    assert.equal(gatedCheck.status, "blocked_mutation_gate");
  }
});

// ============================================================================
// 4. STALE-STATE HANDLING & PHASE 4 RECOVERY TESTS
// ============================================================================

test("Stale-State: detects modified task updatedAt or capacity drift and invokes Phase 4 recovery", async () => {
  const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
  const initialSnapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  const plan = planShortestValidWorkflow({
    intent,
    snapshot: initialSnapshot,
    actorRole: "manager",
  });

  // Simulate another user modifying WIE-105 before execution
  const modifiedTasks = makeTasks().map((t) =>
    t.id === "task-105"
      ? { ...t, assigneeId: "tm-3", updatedAt: "2026-12-01T00:00:00Z" }
      : t,
  );
  const freshSnapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: modifiedTasks,
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  const staleCheck = detectStaleSnapshot(plan.snapshotDigest, freshSnapshot);
  assert.equal(staleCheck.isStale, true);

  const prevEnv = process.env.ENABLE_LIVE_AI_MUTATIONS;
  process.env.ENABLE_LIVE_AI_MUTATIONS = "true";
  try {
    const execRes = await executeWorkflowPlan({
      supabase: null, // Even before touching DB, snapshot digest mismatch must fail closed
      intent,
      plan,
      isAuthenticated: true,
      hasActiveProfile: true,
      actorRole: "manager",
      confirmed: true,
      confirmedPlanDigest: plan.planDigest,
      loadFreshSnapshot: async () => freshSnapshot,
    });

    assert.equal(execRes.status, "stale_state");
    assert.equal(execRes.persistedToDatabase, false);
    assert.equal(execRes.recovery?.failureCode, "STALE_STATE");
    assert.equal(execRes.recovery?.strategy, "replan_from_fresh_snapshot");
    assert.equal(execRes.recovery?.replanPayload.shouldReplan, true);
  } finally {
    if (prevEnv === undefined) {
      delete process.env.ENABLE_LIVE_AI_MUTATIONS;
    } else {
      process.env.ENABLE_LIVE_AI_MUTATIONS = prevEnv;
    }
  }
});

test("Phase 4 Recovery Adapter: classifies DB RPC failure codes cleanly", () => {
  assert.equal(
    classifyExecutionError("STALE_STATE: Task WIE-105 was modified since planning"),
    "STALE_STATE",
  );
  assert.equal(
    classifyExecutionError("Cannot assign task: Developer Elena has reached maximum capacity"),
    "CAPACITY_EXCEEDED",
  );
  assert.equal(
    classifyExecutionError("Only authenticated workspace Managers can execute workflow task assignments"),
    "PERMISSION_DENIED",
  );

  const rec = defaultPhase4RecoveryAdapter.recommendRecovery({
    runId: "run-1",
    failedStepOrder: 3,
    actionId: "assign_task",
    errorMessage: "Cannot assign task: Developer Elena has reached maximum capacity",
    completedStepOrders: [1, 2],
    originalIntent: parseObjectiveDeterministically(PRIMARY_OBJECTIVE),
    actorRole: "manager",
  });

  assert.equal(rec.failureCode, "CAPACITY_EXCEEDED");
  assert.equal(rec.strategy, "replan_from_fresh_snapshot");
  assert.equal(rec.recoverable, true);
});


test("Project ambiguity: unresolved reference blocks execution", () => {
  const intent = parseObjectiveDeterministically(
    "Assign the unassigned tasks in that project to available developers.",
  );

  const snapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  const plan = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "manager",
  });

  assert.equal(plan.status, "needs_clarification");
  assert.equal(plan.executable, false);
  assert.equal(plan.plannedAssignments.length, 0);
  assert.equal(plan.steps.some((s) => s.mutatesState), false);
});

test("Project ambiguity: explicit selection restricts assignment scope", () => {
  const base = parseObjectiveDeterministically(
    "Assign the unassigned tasks in that project to available developers.",
  );

  const intent = applyIntentOverrides(base, {
    projectKeyFilter: "WIE",
  });

  const snapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  const plan = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "manager",
  });

  assert.deepEqual(intent.taskFilters.projectKeys, ["WIE"]);
  assert.equal(plan.status, "ready");
  assert.equal(plan.executable, true);
  assert.equal(plan.plannedAssignments.length, 1);
  assert.equal(
    plan.plannedAssignments[0].taskIdentifier,
    "WIE-105",
  );
});

test("Project ambiguity: invalid selection remains blocked", () => {
  const base = parseObjectiveDeterministically(
    "Assign the unassigned tasks in that project to available developers.",
  );

  for (const projectKeyFilter of [null, "unresolved", "INVALID"]) {
    const intent = applyIntentOverrides(base, {
      projectKeyFilter,
    });

    assert.ok(
      intent.ambiguities.some(
        (a) => a.severity === "blocking",
      ),
    );
  }
});

test("Project ambiguity: workspace-wide objectives remain valid", () => {
  const intent = parseObjectiveDeterministically(
    "Assign all unassigned tasks to available developers.",
  );

  assert.deepEqual(intent.taskFilters.projectKeys, []);
  assert.equal(
    intent.ambiguities.some(
      (a) => a.severity === "blocking",
    ),
    false,
  );
});



test("Project scope: default null override preserves explicit SAT scope", () => {
  const base = parseObjectiveDeterministically(
    "Assign the unassigned tasks in the SAT project to available developers.",
  );

  const intent = applyIntentOverrides(base, {
    projectKeyFilter: null,
  });

  assert.deepEqual(intent.taskFilters.projectKeys, ["SAT"]);

  const snapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  const plan = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "manager",
  });

  assert.equal(plan.status, "ready");
  assert.equal(plan.plannedAssignments.length, 1);
  assert.equal(
    plan.plannedAssignments[0].taskIdentifier,
    "SAT-204",
  );
});

