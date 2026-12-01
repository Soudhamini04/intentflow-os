import { z } from "zod";

export const PriorityLevelSchema = z.enum(["urgent", "high", "medium", "low"]);
export type PriorityLevel = z.infer<typeof PriorityLevelSchema>;

export const TaskStatusSchema = z.enum([
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "completed",
]);
export type IntentTaskStatus = z.infer<typeof TaskStatusSchema>;

export const IntentGoalTypeSchema = z.enum([
  "find_tasks",
  "assign_tasks",
  "reassign_tasks",
  "update_task_status",
  "analyze_workload",
  "generate_report",
  "composite",
]);
export type IntentGoalType = z.infer<typeof IntentGoalTypeSchema>;

export const AssignmentTargetScopeSchema = z.enum([
  "unassigned",
  "unavailable_assignees",
  "specific_tasks",
  "none",
]);

export const AssignmentStrategySchema = z.enum(["least_loaded", "specified"]);

export const ReportFormatSchema = z.enum([
  "verified_summary",
  "audit_breakdown",
  "workload_report",
]);

export const AmbiguitySchema = z.object({
  code: z.string().min(1),
  field: z.string().min(1),
  message: z.string().min(1),
  severity: z.enum(["advisory", "blocking"]),
});
export type IntentAmbiguity = z.infer<typeof AmbiguitySchema>;

export const ClarificationOptionSchema = z.object({
  value: z.string().min(1),
  label: z.string().min(1),
  description: z.string().min(1),
});

export const ClarificationQuestionSchema = z.object({
  id: z.string().min(1),
  field: z.string().min(1),
  prompt: z.string().min(1),
  reason: z.string().min(1),
  required: z.boolean(),
  defaultValue: z.string().min(1),
  options: z.array(ClarificationOptionSchema).min(1),
});
export type ClarificationQuestion = z.infer<typeof ClarificationQuestionSchema>;

/**
 * Strict schema enforced on Gemini structured JSON output.
 * Every field is bounded and validated before entering the planner.
 */
export const GeminiStructuredIntentSchema = z.object({
  normalizedSummary: z.string().trim().min(3).max(400),
  goalTypes: z.array(IntentGoalTypeSchema).min(1).max(6),
  taskFilters: z.object({
    priorities: z.array(PriorityLevelSchema).max(4),
    statuses: z.array(TaskStatusSchema).max(5),
    overdueOnly: z.boolean(),
    unassignedOnly: z.boolean(),
    unavailableAssigneeOnly: z.boolean(),
    projectKeys: z.array(z.string().trim().min(1).max(16)).max(10),
    taskIdentifiers: z.array(z.string().trim().min(1).max(32)).max(25),
    excludeCompleted: z.boolean(),
  }),
  assignmentPolicy: z.object({
    enabled: z.boolean(),
    targetScope: AssignmentTargetScopeSchema,
    strategy: AssignmentStrategySchema,
    targetMemberNames: z.array(z.string().trim().min(1).max(80)).max(10),
    respectCapacity: z.boolean(),
    requireAvailable: z.boolean(),
    requireAssignable: z.boolean(),
  }),
  statusTransition: z.object({
    enabled: z.boolean(),
    targetStatus: TaskStatusSchema.nullable(),
  }),
  workloadAnalysis: z.object({
    enabled: z.boolean(),
    focusOverloaded: z.boolean(),
    focusUnavailable: z.boolean(),
  }),
  reportSpec: z.object({
    enabled: z.boolean(),
    format: ReportFormatSchema,
    includeVerificationMetrics: z.boolean(),
  }),
  constraints: z.object({
    respectCapacity: z.boolean(),
    requireAvailable: z.boolean(),
    requireAssignable: z.boolean(),
    maxSteps: z.number().int().min(1).max(20),
    requireConfirmationForMutations: z.boolean(),
  }),
  ambiguities: z.array(AmbiguitySchema).max(10),
  clarifications: z.array(ClarificationQuestionSchema).max(6),
  confidence: z.number().min(0).max(1),
});

export type GeminiStructuredIntent = z.infer<typeof GeminiStructuredIntentSchema>;

export const InterpreterSourceSchema = z.enum([
  "gemini",
  "deterministic_fallback",
]);

export const InterpretedIntentSchema = GeminiStructuredIntentSchema.extend({
  rawObjective: z.string().trim().min(1).max(2000),
  interpreterSource: InterpreterSourceSchema,
  modelUsed: z.string().nullable(),
  geminiError: z.string().nullable(),
  interpretedAt: z.string().min(1),
});

export type InterpretedIntent = z.infer<typeof InterpretedIntentSchema>;

export const IntentConstraintOverridesSchema = z.object({
  includeUrgentWithHigh: z.boolean().optional(),
  readOnlyMode: z.boolean().optional(),
  respectCapacity: z.boolean().optional(),
  requireAvailable: z.boolean().optional(),
  requireAssignable: z.boolean().optional(),
  maxAssignments: z.number().int().min(1).max(20).optional(),
  preferredMemberId: z.string().uuid().nullable().optional(),
  projectKeyFilter: z.string().trim().max(16).nullable().optional(),
  targetStatusOverride: TaskStatusSchema.nullable().optional(),
});

export type IntentConstraintOverrides = z.infer<
  typeof IntentConstraintOverridesSchema
>;

export const InterpretObjectiveInputSchema = z.object({
  objective: z
    .string()
    .trim()
    .min(3, "Objective must be at least 3 characters.")
    .max(1000, "Objective cannot exceed 1000 characters."),
  overrides: IntentConstraintOverridesSchema.optional(),
});
