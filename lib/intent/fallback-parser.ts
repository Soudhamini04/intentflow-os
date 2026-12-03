import {
  type GeminiStructuredIntent,
  type IntentConstraintOverrides,
  type IntentGoalType,
  type IntentTaskStatus,
  type InterpretedIntent,
  type PriorityLevel,
  InterpretedIntentSchema,
} from "./schema";

const PROJECT_ALIASES: Array<{ key: string; patterns: RegExp[] }> = [
  {
    key: "WIE",
    patterns: [/\bwie\b/i, /webintent\s+engine\s+core/i, /webintent/i],
  },
  {
    key: "SAT",
    patterns: [/\bsat\b/i, /spectov\s+agent\s+adapter/i, /agent\s+adapter/i],
  },
  {
    key: "DAV",
    patterns: [/\bdav\b/i, /deterministic\s+action\s+verifier/i, /verifier/i],
  },
];

function enforceProjectScope(
  intent: InterpretedIntent,
  overrides?: IntentConstraintOverrides,
): InterpretedIntent {
  const unresolvedReference =
    /\b(?:that|this|the|same|current|previous|selected)\s+project\b/i.test(
      intent.rawObjective,
    );

  if (!unresolvedReference) return intent;

  const explicitProjects = PROJECT_ALIASES.filter((project) =>
    project.patterns.some((pattern) =>
      pattern.test(intent.rawObjective),
    ),
  ).map((project) => project.key);

  const selectedProject =
    overrides?.projectKeyFilter?.trim().toUpperCase();

  const validSelection = PROJECT_ALIASES.some(
    (project) => project.key === selectedProject,
  );

  const ambiguities = intent.ambiguities.filter(
    (item) => item.code !== "UNRESOLVED_PROJECT_REFERENCE",
  );

  const clarifications = intent.clarifications.filter(
    (item) => item.id !== "project_scope_clarification",
  );

  if (validSelection || explicitProjects.length === 1) {
    return InterpretedIntentSchema.parse({
      ...intent,
      taskFilters: {
        ...intent.taskFilters,
        projectKeys: validSelection
          ? [selectedProject]
          : explicitProjects,
      },
      ambiguities,
      clarifications,
    });
  }

  return InterpretedIntentSchema.parse({
    ...intent,
    taskFilters: {
      ...intent.taskFilters,
      projectKeys: [],
    },
    ambiguities: [
      ...ambiguities.slice(0, 9),
      {
        code: "UNRESOLVED_PROJECT_REFERENCE",
        field: "taskFilters.projectKeys",
        message:
          "The referenced project is unclear. Select a project before execution.",
        severity: "blocking",
      },
    ],
    clarifications: [
      ...clarifications.slice(0, 5),
      {
        id: "project_scope_clarification",
        field: "projectKeyFilter",
        prompt: "Which project do you mean?",
        reason:
          "Project scope must be explicitly resolved before execution.",
        required: true,
        defaultValue: "unresolved",
        options: [
          {
            value: "WIE",
            label: "WebIntent Engine Core",
            description: "Restrict tasks to WIE.",
          },
          {
            value: "SAT",
            label: "SpectoV Agent Adapter",
            description: "Restrict tasks to SAT.",
          },
          {
            value: "DAV",
            label: "Deterministic Action Verifier",
            description: "Restrict tasks to DAV.",
          },
        ],
      },
    ],
    confidence: Math.min(intent.confidence, 0.55),
  });
}

const STATUS_ALIASES: Array<{ status: IntentTaskStatus; pattern: RegExp }> = [
  { status: "backlog", pattern: /\bbacklog\b/i },
  { status: "todo", pattern: /\btodo\b|\bto-do\b|\bto do\b/i },
  { status: "in_progress", pattern: /\bin[\s_-]?progress\b/i },
  { status: "in_review", pattern: /\bin[\s_-]?review\b/i },
  { status: "completed", pattern: /\bcompleted\b|\bdone\b/i },
];

export function parseObjectiveDeterministically(
  rawObjective: string,
  geminiError: string | null = null,
): InterpretedIntent {
  const text = rawObjective.trim();
  const lower = text.toLowerCase();

  // Extract task identifiers like WIE-105, SAT-203, DAV-301
  const taskIdMatches = text.match(/\b[A-Z]{2,5}-\d{1,5}\b/g) ?? [];
  const taskIdentifiers = Array.from(new Set(taskIdMatches));

  // Extract project keys
  const projectKeys = PROJECT_ALIASES.filter((proj) =>
    proj.patterns.some((p) => p.test(text)),
  ).map((proj) => proj.key);

  // Extract priorities
  const priorities: PriorityLevel[] = [];
  const mentionsUrgent = /\burgent\b|\bcritical\b|\bp0\b/i.test(lower);
  const mentionsHigh = /\bhigh[\s-]?priority\b|\bhigh\b|\bp1\b/i.test(lower);
  const mentionsMedium = /\bmedium\b|\bp2\b/i.test(lower);
  const mentionsLow = /\blow\b|\bp3\b/i.test(lower);

  if (mentionsUrgent) priorities.push("urgent");
  if (mentionsHigh) {
    // Workspace convention: "high-priority" includes urgent + high unless narrowed
    if (!priorities.includes("urgent")) priorities.push("urgent");
    priorities.push("high");
  }
  if (mentionsMedium) priorities.push("medium");
  if (mentionsLow) priorities.push("low");

  const overdueOnly = /\boverdue\b|\bpast[\s-]?due\b|\blate\b/i.test(lower);
  const mentionsUnassigned = /\bunassigned\b|\bwithout\s+assign/i.test(lower);
  const mentionsUnavailable =
    /\bunavailable\b|\bon\s+leave\b|\baway\b/i.test(lower);
  const mentionsOverloaded = /\boverloaded\b|\bover\s*capacity\b|\bbusy\b/i.test(
    lower,
  );

  const wantsAssign = /\bassign\b|\broute\b|\ballocate\b|\bdistribute\b/i.test(
    lower,
  );
  const wantsReassign = /\breassign\b|\bre-assign\b|\bmigrate\b|\btransfer\b/i.test(
    lower,
  );
  const wantsFind =
    /\bfind\b|\blist\b|\bshow\b|\bsearch\b|\bscan\b|\bidentify\b|\bget\b|\bfetch\b/i.test(
      lower,
    );
  const wantsReport =
    /\breport\b|\bsummar(?:y|ize)\b|\bverif(?:y|ied)\b|\baudit\b/i.test(lower);
  const textWithoutCapacityConstraint = lower.replace(
    /\b(?:without\s+exceeding|within|respecting)\s+capacity\b/gi,
    "",
  );
  const wantsWorkload =
    /\bworkload\b|\bcapacity\b|\boverloaded\b|\butilization\b/i.test(
      textWithoutCapacityConstraint,
    );
  const wantsStatusUpdate =
    /\bmark\b|\bmove\b|\bset\s+status\b|\btransition\b|\bclose\b|\bcomplete\b/i.test(
      lower,
    );

  // Determine target status if status transition requested
  let targetStatus: IntentTaskStatus | null = null;
  if (wantsStatusUpdate) {
    for (const entry of STATUS_ALIASES) {
      if (entry.pattern.test(lower)) {
        targetStatus = entry.status;
        break;
      }
    }
  }

  // Filter status list only if not exclusively targeting a transition destination
  const filterStatuses: IntentTaskStatus[] = [];
  if (!wantsStatusUpdate) {
    for (const entry of STATUS_ALIASES) {
      if (entry.pattern.test(lower)) {
        filterStatuses.push(entry.status);
      }
    }
  }

  const goalTypes: IntentGoalType[] = [];
  if (wantsFind || overdueOnly || priorities.length > 0 || taskIdentifiers.length > 0) {
    goalTypes.push("find_tasks");
  }
  if (wantsReassign || (wantsAssign && mentionsUnavailable)) {
    goalTypes.push("reassign_tasks");
  } else if (wantsAssign) {
    goalTypes.push("assign_tasks");
  }
  if (wantsStatusUpdate && targetStatus) {
    goalTypes.push("update_task_status");
  }
  if (wantsWorkload || mentionsOverloaded) {
    goalTypes.push("analyze_workload");
  }
  if (wantsReport) {
    goalTypes.push("generate_report");
  }

  const ambiguities: InterpretedIntent["ambiguities"] = [];
  const clarifications: InterpretedIntent["clarifications"] = [];

  if (goalTypes.length === 0) {
    goalTypes.push("find_tasks");
    ambiguities.push({
      code: "AMBIGUOUS_OBJECTIVE",
      field: "goalTypes",
      message:
        "Objective did not specify a recognized workspace action (query, assign, workload check, or report).",
      severity: "blocking",
    });
    clarifications.push({
      id: "goal_clarification",
      field: "goalTypes",
      prompt: "Which workspace operation should be planned?",
      reason: "A concrete operational goal is required before generating an execution plan.",
      required: true,
      defaultValue: "find_overdue_and_report",
      options: [
        {
          value: "find_overdue_and_report",
          label: "Audit overdue high-priority tasks",
          description: "Read-only scan of overdue urgent/high tasks with verified summary.",
        },
        {
          value: "assign_unassigned",
          label: "Assign unassigned overdue tasks",
          description: "Match unassigned tasks to available developers within capacity.",
        },
      ],
    });
  }

  if (mentionsHigh && !mentionsUrgent) {
    ambiguities.push({
      code: "PRIORITY_THRESHOLD_INCLUSION",
      field: "taskFilters.priorities",
      message:
        '"High-priority" is interpreted as Urgent + High so critical overdue tasks (e.g., WIE-105) are not overlooked.',
      severity: "advisory",
    });
    clarifications.push({
      id: "priority_scope",
      field: "includeUrgentWithHigh",
      prompt: 'How should "high-priority" be scoped?',
      reason:
        "In the workspace dataset, WIE-105 is both overdue and unassigned with priority = urgent.",
      required: false,
      defaultValue: "urgent_and_high",
      options: [
        {
          value: "urgent_and_high",
          label: "Urgent + High (Recommended)",
          description: "Matches tasks with priority Urgent or High.",
        },
        {
          value: "high_only",
          label: "Strict High Only",
          description: "Matches only tasks explicitly labeled High priority.",
        },
      ],
    });
  }

  if (wantsStatusUpdate && (!targetStatus || taskIdentifiers.length === 0)) {
    ambiguities.push({
      code: "INCOMPLETE_STATUS_TRANSITION",
      field: "statusTransition",
      message:
        "Status transition requires both a target task identifier (e.g. WIE-105) and target status.",
      severity: "blocking",
    });
  }

  const assignmentEnabled =
    (wantsAssign || wantsReassign) && !wantsStatusUpdate;
  const assignmentScope = mentionsUnavailable
    ? "unavailable_assignees"
    : mentionsUnassigned
      ? "unassigned"
      : taskIdentifiers.length > 0 && assignmentEnabled
        ? "specific_tasks"
        : assignmentEnabled
          ? "unassigned"
          : "none";

  // Distinguish "Find overdue tasks, assign unassigned ones" (query all matching, mutate unassigned)
  // vs "Find unassigned urgent tasks" (query unassigned only)
  const queryUnassignedOnly =
    mentionsUnassigned && !/\bfind\s+overdue\b|\boverdue\s+high/i.test(lower);

  const uniqueGoals = Array.from(new Set(goalTypes));
  const compositeGoals: IntentGoalType[] =
    uniqueGoals.length > 1 && !uniqueGoals.includes("composite")
      ? [...uniqueGoals, "composite"]
      : uniqueGoals;

  const summaryParts: string[] = [];
  if (compositeGoals.includes("find_tasks")) {
    const scopeDesc = [
      overdueOnly ? "overdue" : null,
      priorities.length > 0 ? priorities.join("/") : null,
      queryUnassignedOnly ? "unassigned" : null,
      mentionsUnavailable ? "unavailable-assignee" : null,
    ]
      .filter(Boolean)
      .join(" ");
    summaryParts.push(
      `Query ${scopeDesc || "matching"} tasks${projectKeys.length > 0 ? ` in ${projectKeys.join(", ")}` : ""}`,
    );
  }
  if (assignmentEnabled) {
    summaryParts.push(
      `${assignmentScope === "unavailable_assignees" ? "reassign tasks from unavailable developers" : "assign unassigned matching tasks"} to available developers within capacity`,
    );
  }
  if (wantsWorkload || mentionsOverloaded) {
    summaryParts.push("analyze team capacity and overloaded members");
  }
  if (wantsReport || assignmentEnabled) {
    summaryParts.push("verify outcomes and generate a grounded report");
  }

  const candidate: InterpretedIntent = {
    rawObjective: text,
    normalizedSummary:
      summaryParts.length > 0
        ? summaryParts.join("; ")
        : "Inspect workspace tasks and report status",
    goalTypes: compositeGoals,
    taskFilters: {
      priorities,
      statuses: filterStatuses,
      overdueOnly,
      unassignedOnly: queryUnassignedOnly,
      unavailableAssigneeOnly: mentionsUnavailable,
      projectKeys,
      taskIdentifiers,
      excludeCompleted: overdueOnly || assignmentEnabled || mentionsUnavailable,
    },
    assignmentPolicy: {
      enabled: assignmentEnabled,
      targetScope: assignmentScope,
      strategy: "least_loaded",
      targetMemberNames: [],
      respectCapacity: true,
      requireAvailable: true,
      requireAssignable: true,
    },
    statusTransition: {
      enabled: Boolean(wantsStatusUpdate && targetStatus && taskIdentifiers.length > 0),
      targetStatus,
    },
    workloadAnalysis: {
      enabled: wantsWorkload || mentionsOverloaded,
      focusOverloaded: mentionsOverloaded,
      focusUnavailable: mentionsUnavailable,
    },
    reportSpec: {
      enabled: wantsReport || assignmentEnabled || wantsWorkload,
      format:
        wantsWorkload && !assignmentEnabled
          ? "workload_report"
          : "verified_summary",
      includeVerificationMetrics: true,
    },
    constraints: {
      respectCapacity: true,
      requireAvailable: true,
      requireAssignable: true,
      maxSteps: 12,
      requireConfirmationForMutations: true,
    },
    ambiguities,
    clarifications,
    confidence: ambiguities.some((a) => a.severity === "blocking") ? 0.55 : 0.92,
    interpreterSource: "deterministic_fallback",
    modelUsed: null,
    geminiError,
    interpretedAt: new Date().toISOString(),
  };

    return enforceProjectScope(InterpretedIntentSchema.parse(candidate));
}
/**
 * Applies user-selected clarification/constraint overrides while preserving
 * non-negotiable workspace safety invariants (capacity & availability).
 */
export function applyIntentOverrides(
  intent: InterpretedIntent,
  overrides?: IntentConstraintOverrides,
): InterpretedIntent {
  if (!overrides) {
    return intent;
  }

  let nextPriorities = [...intent.taskFilters.priorities];
  if (overrides.includeUrgentWithHigh === false) {
    if (nextPriorities.includes("high")) {
      nextPriorities = nextPriorities.filter((p) => p !== "urgent");
    }
  } else if (overrides.includeUrgentWithHigh === true) {
    if (nextPriorities.includes("high") && !nextPriorities.includes("urgent")) {
      nextPriorities = ["urgent", ...nextPriorities];
    }
  }

  const nextProjectKeys =
    overrides.projectKeyFilter != null
      ? overrides.projectKeyFilter
        ? [overrides.projectKeyFilter.toUpperCase()]
        : []
      : intent.taskFilters.projectKeys;

  const readOnly = overrides.readOnlyMode === true;

  // Hard security invariant: capacity & availability constraints cannot be disabled for mutations
  const nextIntent: InterpretedIntent = {
    ...intent,
    taskFilters: {
      ...intent.taskFilters,
      priorities: nextPriorities,
      projectKeys: nextProjectKeys,
    },
    assignmentPolicy: {
      ...intent.assignmentPolicy,
      enabled: readOnly ? false : intent.assignmentPolicy.enabled,
      respectCapacity: true,
      requireAvailable: true,
      requireAssignable: true,
    },
    statusTransition: {
      ...intent.statusTransition,
      enabled: readOnly ? false : intent.statusTransition.enabled,
      targetStatus:
        overrides.targetStatusOverride ?? intent.statusTransition.targetStatus,
    },
    reportSpec: {
      ...intent.reportSpec,
      enabled: readOnly ? true : intent.reportSpec.enabled,
    },
    constraints: {
      ...intent.constraints,
      respectCapacity: true,
      requireAvailable: true,
      requireAssignable: true,
      requireConfirmationForMutations: true,
    },
  };

  return enforceProjectScope(InterpretedIntentSchema.parse(nextIntent), overrides);
}

export function normalizeGeminiIntent(
  rawObjective: string,
  parsed: GeminiStructuredIntent,
  modelUsed: string,
): InterpretedIntent {
  // Enforce hard workspace safety invariants even if the model returned relaxed flags
  const candidate: InterpretedIntent = {
    ...parsed,
    assignmentPolicy: {
      ...parsed.assignmentPolicy,
      respectCapacity: true,
      requireAvailable: true,
      requireAssignable: true,
    },
    constraints: {
      ...parsed.constraints,
      respectCapacity: true,
      requireAvailable: true,
      requireAssignable: true,
      requireConfirmationForMutations: true,
    },
    rawObjective: rawObjective.trim(),
    interpreterSource: "gemini",
    modelUsed,
    geminiError: null,
    interpretedAt: new Date().toISOString(),
  };

  return enforceProjectScope(InterpretedIntentSchema.parse(candidate));
}

