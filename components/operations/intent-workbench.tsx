"use client";

import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Cpu,
  History,
  Layers,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { focusRing } from "@/components/shell/focus";
import { PriorityBadge, RoleBadge, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  executePlannedWorkflowAction,
  interpretAndPlanIntentAction,
  replanFromFreshStateAction,
  replanWithOverridesAction,
} from "@/lib/actions/intent";
import { cn } from "@/lib/cn";
import type { WorkflowRunWithSteps } from "@/lib/data/workflows";
import { demoExampleObjectives } from "@/lib/demo-data";
import type {
  MutationGateStatus,
  WorkflowExecutionResult,
} from "@/lib/intent/executor";
import type { WorkflowPlan } from "@/lib/intent/planner";
import type { PlanComparisonResult } from "@/lib/intent/recovery";
import type {
  IntentConstraintOverrides,
  InterpretedIntent,
} from "@/lib/intent/schema";
import type { Role } from "@/lib/types";

export const PRIMARY_DEMO_OBJECTIVE =
  "Find overdue high-priority tasks, assign unassigned ones to available developers without exceeding capacity, and generate a verified report.";

type RegistryMetadataItem = {
  id: string;
  name: string;
  description: string;
  category: string;
  requiredRoles: Role[];
  mutatesState: boolean;
  requiresConfirmation: boolean;
  cost: number;
  preconditionsDescription: string[];
  effectsDescription: string[];
};

type IntentWorkbenchProps = {
  initialObjective?: string;
  initialIntent?: InterpretedIntent | null;
  initialPlan?: WorkflowPlan | null;
  actorRole: Role;
  isAuthenticated: boolean;
  hasActiveProfile: boolean;
  actorEmail: string | null;
  initialGateStatus: MutationGateStatus;
  initialRuns: WorkflowRunWithSteps[];
  actionRegistry: RegistryMetadataItem[];
};

export function IntentWorkbench({
  initialObjective = "",
  initialIntent = null,
  initialPlan = null,
  actorRole,
  isAuthenticated,
  hasActiveProfile,
  actorEmail,
  initialGateStatus,
  initialRuns,
  actionRegistry,
}: IntentWorkbenchProps) {
  const router = useRouter();

  const [objective, setObjective] = useState(
    initialObjective.trim() || PRIMARY_DEMO_OBJECTIVE,
  );
  const [overrides, setOverrides] = useState<IntentConstraintOverrides>({
    includeUrgentWithHigh: true,
    readOnlyMode: false,
    respectCapacity: true,
    requireAvailable: true,
    requireAssignable: true,
    projectKeyFilter: null,
  });

  const [intent, setIntent] = useState<InterpretedIntent | null>(initialIntent);
  const [plan, setPlan] = useState<WorkflowPlan | null>(initialPlan);
  const [gateStatus, setGateStatus] =
    useState<MutationGateStatus>(initialGateStatus);
  const [executionResult, setExecutionResult] =
    useState<WorkflowExecutionResult | null>(null);
  const [planComparison, setPlanComparison] =
    useState<PlanComparisonResult | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  const [isPlanning, startPlanningTransition] = useTransition();
  const [isExecuting, startExecutionTransition] = useTransition();

  const runInterpretAndPlan = useCallback(
    (targetObjective: string, nextOverrides: IntentConstraintOverrides) => {
      setErrorMessage(null);
      setExecutionResult(null);
      setPlanComparison(null);
      setConfirmed(false);

      startPlanningTransition(async () => {
        const res = await interpretAndPlanIntentAction({
          objective: targetObjective,
          overrides: nextOverrides,
        });

        if (!res.success || !res.intent || !res.plan) {
          setErrorMessage(res.error ?? "Failed to interpret objective.");
          return;
        }

        setIntent(res.intent);
        setPlan(res.plan);
        if (res.gateStatus) setGateStatus(res.gateStatus);
      });
    },
    [],
  );

  const handleSafeReplanFromFreshState = useCallback(() => {
    if (!intent || !plan) {
      runInterpretAndPlan(objective, overrides);
      return;
    }

    setErrorMessage(null);
    setConfirmed(false);

    startPlanningTransition(async () => {
      const res = await replanFromFreshStateAction({
        baseIntent: intent,
        previousPlan: {
          planDigest: plan.planDigest,
          steps: plan.steps,
          hasMutations: plan.hasMutations,
        },
        overrides,
      });

      if (!res.success || !res.intent || !res.plan) {
        setErrorMessage(
          res.error ?? "Failed to re-plan against fresh workspace state.",
        );
        return;
      }

      setIntent(res.intent);
      setPlan(res.plan);
      setExecutionResult(null);
      setPlanComparison(res.planComparison ?? null);
      if (res.gateStatus) setGateStatus(res.gateStatus);
    });
  }, [intent, objective, overrides, plan, runInterpretAndPlan]);

  const applyConstraintUpdate = (patch: Partial<IntentConstraintOverrides>) => {
    const nextOverrides = { ...overrides, ...patch };
    setOverrides(nextOverrides);
    setConfirmed(false);
    setExecutionResult(null);
    setPlanComparison(null);

    if (!intent) {
      return;
    }

    startPlanningTransition(async () => {
      const res = await replanWithOverridesAction({
        baseIntent: intent,
        overrides: nextOverrides,
      });

      if (!res.success || !res.intent || !res.plan) {
        setErrorMessage(res.error ?? "Failed to replan with updated constraints.");
        return;
      }

      setIntent(res.intent);
      setPlan(res.plan);
      if (res.gateStatus) setGateStatus(res.gateStatus);
    });
  };

  const handleExecute = () => {
    if (!intent || !plan) return;
    setErrorMessage(null);

    startExecutionTransition(async () => {
      const res = await executePlannedWorkflowAction({
        intent,
        planDigest: plan.planDigest,
        expectedSnapshotDigest: plan.snapshotDigest,
        confirmed: plan.hasMutations ? confirmed : true,
        overrides,
      });

      setExecutionResult(res);
      if (res.gateStatus) setGateStatus(res.gateStatus);
      if (res.status === "completed" || res.persistedToDatabase) {
        router.refresh();
      }
    });
  };

  const requiresManagerRole = Boolean(
    plan?.steps.some(
      (s) => s.actionId === "assign_task" || s.actionId === "reassign_task",
    ),
  );

  const actorCanMutatePlan =
    !plan?.hasMutations ||
    (requiresManagerRole
      ? actorRole === "manager"
      : actorRole === "manager" || actorRole === "member");

  const canExecuteMutations =
    Boolean(plan?.executable) &&
    (!plan?.hasMutations ||
      (isAuthenticated &&
        hasActiveProfile &&
        actorCanMutatePlan &&
        confirmed &&
        gateStatus.liveMutationsEnabled));

  const copyVerifiedReport = async () => {
    if (!executionResult?.report) return;
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(executionResult.report, null, 2),
      );
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Actor, Gate & Engine Status Banner */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid size-7 shrink-0 place-items-center rounded bg-accent/20 text-accent">
              <Cpu className="size-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[14px] font-medium text-ink">
                  Phase 3 AI Intent Engine & Deterministic Planner
                </h2>
                <RoleBadge role={actorRole} />
              </div>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                {actorEmail
                  ? `Signed in as ${actorEmail}. `
                  : "Unauthenticated / offline preview context. "}
                {isAuthenticated && hasActiveProfile && actorRole === "viewer" ? "Inspection and reporting permitted. Database mutations are restricted." : gateStatus.reason}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[4px] border px-2.5 py-1 font-mono text-[11px]",
                gateStatus.liveMutationsEnabled && isAuthenticated && hasActiveProfile && actorRole === "manager" ? "border-success/30 bg-success/10 text-success"
                  : "border-warning/30 bg-warning/10 text-warning",
              )}
            >
              <Lock className="size-3" />
              {gateStatus.liveMutationsEnabled
                ? (!isAuthenticated || !hasActiveProfile ? "Mutation Access: Restricted" : actorRole === "viewer" ? "Read-Only Access" : actorRole === "member" ? "Restricted Mutation Access" : "Live Mutations: Enabled")
                : "Mutation Gate: Verification Required"}
            </span>
          </div>
        </div>
      </div>

      {/* Objective Input & Presets */}
      <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted">
            Natural-Language Objective
          </span>
          <span className="rounded bg-accent/10 px-2 py-0.5 font-mono text-[10px] text-accent">
            Server-Only Gemini + Zod Schema
          </span>
        </div>

        <div className="mt-3">
          <textarea
            rows={3}
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            placeholder="Describe a workspace objective (e.g. Find overdue high-priority tasks, assign unassigned ones to available developers without exceeding capacity, and generate a verified report.)"
            className={cn(
              "w-full rounded-[4px] border border-line bg-canvas p-3 font-mono text-[13px] text-ink placeholder:text-muted/70",
              focusRing,
            )}
          />
        </div>

        <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted">Presets:</span>
            <button
              type="button"
              onClick={() => setObjective(PRIMARY_DEMO_OBJECTIVE)}
              className={cn(
                "rounded-[4px] border px-2.5 py-1 font-mono text-[10px] transition-colors",
                objective === PRIMARY_DEMO_OBJECTIVE
                  ? "border-accent bg-accent/15 text-ink"
                  : "border-line bg-surface-elevated text-muted hover:text-ink",
                focusRing,
              )}
            >
              Primary Demo: Triage &amp; Assign Overdue
            </button>
            {demoExampleObjectives.slice(0, 4).map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => setObjective(ex.text)}
                className={cn(
                  "rounded-[4px] border px-2 py-1 font-mono text-[10px] transition-colors",
                  objective === ex.text
                    ? "border-accent bg-accent/15 text-ink"
                    : "border-line bg-surface-elevated text-muted hover:text-ink",
                  focusRing,
                )}
                title={ex.description}
              >
                {ex.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isPlanning || objective.trim().length < 3}
              onClick={() => runInterpretAndPlan(objective, overrides)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[4px] bg-accent px-3.5 py-2 text-[12px] font-medium text-canvas transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50",
                focusRing,
              )}
            >
              {isPlanning ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Sparkles className="size-3.5" />
              )}
              <span>{isPlanning ? "Interpreting & Planning..." : "Interpret & Plan"}</span>
              <ArrowRight className="size-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Error Alert */}
      {errorMessage && (
        <div className="flex items-start gap-2.5 rounded-[6px] border border-error/30 bg-error/10 p-4 text-[12px] text-error">
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <div>
            <strong className="font-medium">Intent Engine Error</strong>
            <p className="mt-0.5 text-error/90">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Interpretation + Constraints + Clarification Grid */}
      {intent && plan && (
        <>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Stage 1: Structured Intent Interpretation */}
            <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Terminal className="size-4 text-accent" />
                  <h3 className="text-[14px] font-medium text-ink">
                    1. Structured Intent Interpretation
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "rounded-[4px] border px-2 py-0.5 font-mono text-[10px]",
                      intent.interpreterSource === "gemini"
                        ? "border-success/30 bg-success/10 text-success"
                        : "border-warning/30 bg-warning/10 text-warning",
                    )}
                  >
                    {intent.interpreterSource === "gemini"
                      ? `Gemini Live (${intent.modelUsed})`
                      : "Deterministic Fallback"}
                  </span>
                  <span className="rounded bg-surface-elevated px-2 py-0.5 font-mono text-[10px] text-muted">
                    Confidence {(intent.confidence * 100).toFixed(0)}%
                  </span>
                </div>
              </div>

              {intent.geminiError && (
                <div className="mt-3 rounded-[4px] border border-warning/25 bg-warning/10 px-3 py-2 text-[11px] text-warning">
                  {intent.geminiError}
                </div>
              )}

              <p className="mt-3 text-[13px] font-medium text-ink">
                {intent.normalizedSummary}
              </p>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-[4px] border border-line bg-surface-elevated p-3">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                    Goal Types
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {intent.goalTypes.map((g) => (
                      <span
                        key={g}
                        className="rounded border border-accent/25 bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] text-accent"
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="rounded-[4px] border border-line bg-surface-elevated p-3">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                    Task Query Filters
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10px] text-ink">
                    {intent.taskFilters.overdueOnly && (
                      <span className="rounded border border-error/25 bg-error/10 px-1.5 py-0.5 text-error">
                        overdueOnly=true
                      </span>
                    )}
                    {intent.taskFilters.priorities.length > 0 && (
                      <span className="rounded border border-line bg-canvas px-1.5 py-0.5">
                        priority=[{intent.taskFilters.priorities.join(", ")}]
                      </span>
                    )}
                    {intent.taskFilters.projectKeys.length > 0 && (
                      <span className="rounded border border-line bg-canvas px-1.5 py-0.5">
                        projects=[{intent.taskFilters.projectKeys.join(", ")}]
                      </span>
                    )}
                    {intent.assignmentPolicy.enabled && (
                      <span className="rounded border border-accent/25 bg-accent/10 px-1.5 py-0.5 text-accent">
                        assignScope={intent.assignmentPolicy.targetScope}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Ambiguities & Clarifications */}
              {(intent.ambiguities.length > 0 ||
                intent.clarifications.length > 0) && (
                <div className="mt-4 space-y-2 border-t border-line pt-4">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                    Clarifications &amp; Ambiguity Resolution
                  </span>
                  {intent.ambiguities.map((amb) => (
                    <div
                      key={amb.code}
                      className={cn(
                        "flex items-start gap-2 rounded-[4px] border p-2.5 text-[11px]",
                        amb.severity === "blocking"
                          ? "border-error/30 bg-error/10 text-error"
                          : "border-warning/25 bg-warning/10 text-warning",
                      )}
                    >
                      <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-mono font-medium">
                          [{amb.severity.toUpperCase()}] {amb.code}:
                        </span>{" "}
                        {amb.message}
                      </div>
                    </div>
                  ))}

                  {intent.clarifications.map((clar) => (
                    <div
                      key={clar.id}
                      className="rounded-[4px] border border-line bg-surface-elevated p-3"
                    >
                      <p className="text-[12px] font-medium text-ink">
                        {clar.prompt}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {clar.reason}
                      </p>
                      {clar.id === "priority_scope" && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              applyConstraintUpdate({
                                includeUrgentWithHigh: true,
                              })
                            }
                            className={cn(
                              "rounded-[4px] border px-2.5 py-1 font-mono text-[10px]",
                              overrides.includeUrgentWithHigh !== false
                                ? "border-accent bg-accent/15 text-ink"
                                : "border-line bg-canvas text-muted hover:text-ink",
                              focusRing,
                            )}
                          >
                            Urgent + High (Recommended)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyConstraintUpdate({
                                includeUrgentWithHigh: false,
                              })
                            }
                            className={cn(
                              "rounded-[4px] border px-2.5 py-1 font-mono text-[10px]",
                              overrides.includeUrgentWithHigh === false
                                ? "border-accent bg-accent/15 text-ink"
                                : "border-line bg-canvas text-muted hover:text-ink",
                              focusRing,
                            )}
                          >
                            Strict High Only
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Constraints & Safety Invariants */}
            <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5 lg:col-span-5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="size-4 text-accent" />
                <h3 className="text-[14px] font-medium text-ink">
                  Execution Constraints &amp; Safety Bounds
                </h3>
              </div>

              <div className="mt-4 space-y-3">
                <label className="flex items-center justify-between gap-3 rounded-[4px] border border-line bg-surface-elevated p-2.5 text-[12px]">
                  <div>
                    <span className="font-medium text-ink">
                      Read-Only Audit Mode
                    </span>
                    <p className="text-[11px] text-muted">
                      Skip task assignment mutations; run inspection and report only.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(overrides.readOnlyMode)}
                    onChange={(e) =>
                      applyConstraintUpdate({ readOnlyMode: e.target.checked })
                    }
                    className="size-4 accent-indigo-400"
                  />
                </label>

                <div className="flex items-center justify-between gap-3 rounded-[4px] border border-line bg-surface-elevated p-2.5 text-[12px]">
                  <span className="text-muted">Project Filter</span>
                  <select
                    value={overrides.projectKeyFilter ?? "ALL"}
                    onChange={(e) =>
                      applyConstraintUpdate({
                        projectKeyFilter:
                          e.target.value === "ALL" ? null : e.target.value,
                      })
                    }
                    className={cn(
                      "h-7 rounded-[4px] border border-line bg-canvas px-2 font-mono text-[11px] text-ink",
                      focusRing,
                    )}
                    aria-label="Constraint project filter"
                  >
                    <option value="ALL">Use Interpreted Scope</option>
                    <option value="WIE">WIE · WebIntent</option>
                    <option value="SAT">SAT · Agent Adapter</option>
                    <option value="DAV">DAV · Action Verifier</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-[4px] border border-line bg-surface-elevated p-2.5 text-[12px]">
                  <span className="text-muted">Max Assignments Cap</span>
                  <select
                    value={
                      overrides.maxAssignments
                        ? String(overrides.maxAssignments)
                        : "UNLIMITED"
                    }
                    onChange={(e) =>
                      applyConstraintUpdate({
                        maxAssignments:
                          e.target.value === "UNLIMITED"
                            ? undefined
                            : Number(e.target.value),
                      })
                    }
                    className={cn(
                      "h-7 rounded-[4px] border border-line bg-canvas px-2 font-mono text-[11px] text-ink",
                      focusRing,
                    )}
                    aria-label="Max assignments cap"
                  >
                    <option value="UNLIMITED">All Eligible Within Capacity</option>
                    <option value="1">Max 1 Assignment</option>
                    <option value="2">Max 2 Assignments</option>
                    <option value="5">Max 5 Assignments</option>
                  </select>
                </div>

                {/* Locked DB Invariants */}
                <div className="rounded-[4px] border border-line bg-canvas p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted">
                    <Lock className="size-3 text-success" />
                    Non-Negotiable DB Invariants
                  </div>
                  <p className="font-mono text-[11px] text-muted">
                    • Respect developer <code className="text-ink">max_capacity</code>: ENFORCED
                  </p>
                  <p className="font-mono text-[11px] text-muted">
                    • Require <code className="text-ink">availability = &apos;available&apos;</code>: ENFORCED
                  </p>
                  <p className="font-mono text-[11px] text-muted">
                    • Require <code className="text-ink">is_assignable = true</code>: ENFORCED
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Stage 2: Bounded Shortest-Valid-Workflow Preview */}
          <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="size-4 text-accent" />
                <div>
                  <h3 className="text-[14px] font-medium text-ink">
                    2. Shortest-Valid-Workflow Plan Preview
                  </h3>
                  <p className="text-[11px] text-muted">
                    Bounded Dijkstra planner ({plan.plannerDiagnostics.exploredStatesCount}/
                    {plan.plannerDiagnostics.maxVisitedStates} states explored, depth{" "}
                    {plan.stepCount}/{plan.plannerDiagnostics.maxDepth})
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                <span className="rounded border border-line bg-surface-elevated px-2 py-1 text-muted">
                  Cost: <strong className="text-ink">{plan.totalCost}</strong>
                </span>
                <span className="rounded border border-line bg-surface-elevated px-2 py-1 text-muted">
                  Steps: <strong className="text-ink">{plan.stepCount}</strong>
                </span>
                <span className="rounded border border-line bg-surface-elevated px-2 py-1 text-muted">
                  Snapshot: <strong className="text-ink">{plan.snapshotDigest.slice(0, 8)}</strong>
                </span>
              </div>
            </div>

            {!plan.authorized && (
              <div className="mt-4 flex items-start gap-2.5 rounded-[4px] border border-error/30 bg-error/10 p-3 text-[12px] text-error">
                <ShieldAlert className="size-4 shrink-0 mt-0.5" />
                <div>
                  <strong className="font-medium">
                    Authorization Blocked for Role &quot;{actorRole}&quot;
                  </strong>
                  <ul className="mt-1 list-disc pl-4 text-[11px] text-error/90">
                    {plan.authorizationErrors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {plan.steps.map((step) => (
                <div
                  key={step.stepOrder}
                  className={cn(
                    "flex flex-col justify-between rounded-[4px] border p-3.5",
                    step.authorizedForActor
                      ? "border-line bg-surface-elevated"
                      : "border-error/40 bg-error/5",
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-medium text-accent">
                        Step 0{step.stepOrder} · cost {step.cost}
                      </span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-mono text-[10px]",
                          step.mutatesState
                            ? "bg-warning/15 text-warning"
                            : "bg-surface text-muted",
                        )}
                      >
                        {step.mutatesState ? "MUTATE (RPC)" : step.category.toUpperCase()}
                      </span>
                    </div>
                    <h4 className="mt-1.5 text-[13px] font-medium text-ink">
                      {step.actionName}
                    </h4>
                    <p className="mt-0.5 font-mono text-[10px] text-muted">
                      {step.actionId}
                    </p>
                    <p className="mt-2 text-[11px] leading-relaxed text-ink/90">
                      {step.expectedPostcondition}
                    </p>
                  </div>

                  <div className="mt-3 border-t border-line/70 pt-2 flex items-center justify-between font-mono text-[10px]">
                    <span className="text-muted">
                      Roles: {step.requiredRoles.join("/")}
                    </span>
                    <span
                      className={
                        step.authorizedForActor ? "text-success" : "text-error"
                      }
                    >
                      {step.authorizedForActor ? "Authorized" : "Denied"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Matched Tasks & Capacity Projection Preview */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Matched Tasks */}
            <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5 lg:col-span-7">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-medium text-ink">
                  Matched Workspace Tasks ({plan.matchedTasksCount})
                </h3>
                <span className="font-mono text-[11px] text-muted">
                  {plan.plannedAssignments.length} Planned Assignment(s)
                </span>
              </div>

              {plan.matchedTasks.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    icon={ClipboardCheck}
                    title="No tasks matched the active filters"
                    description="Adjust priority or project constraints above to widen the search scope."
                  />
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-line text-muted">
                        <th className="pb-2 font-mono text-[11px] font-normal">ID</th>
                        <th className="pb-2 font-medium">Task</th>
                        <th className="pb-2 font-medium">Priority</th>
                        <th className="pb-2 font-medium">Status</th>
                        <th className="pb-2 font-medium">Current → Planned</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {plan.matchedTasks.map((t) => {
                        const planned = plan.plannedAssignments.find(
                          (a) => a.taskId === t.id,
                        );
                        return (
                          <tr key={t.id}>
                            <td className="py-2.5 pr-2 font-mono text-[11px] text-muted whitespace-nowrap">
                              {t.identifier}
                            </td>
                            <td className="py-2.5 pr-2">
                              <div className="font-medium text-ink line-clamp-1">
                                {t.title}
                              </div>
                              {t.isOverdue && (
                                <span className="font-mono text-[10px] text-error">
                                  +{t.daysOverdue}d overdue (due {t.dueDate})
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 pr-2">
                              <PriorityBadge priority={t.priority} />
                            </td>
                            <td className="py-2.5 pr-2">
                              <StatusBadge status={t.status} />
                            </td>
                            <td className="py-2.5 font-mono text-[11px]">
                              {planned ? (
                                <span className="text-success">
                                  {t.assigneeName ?? "Unassigned"} →{" "}
                                  {planned.targetAssigneeName} (
                                  {planned.targetLoadAfter}/
                                  {planned.targetMaxCapacity})
                                </span>
                              ) : (
                                <span className="text-muted">
                                  {t.assigneeName ?? "Unassigned"}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {plan.unassignedDueToCapacity.length > 0 && (
                <div className="mt-4 rounded-[4px] border border-warning/30 bg-warning/10 p-3 text-[11px] text-warning space-y-1.5">
                  <div>
                    <strong>Capacity &amp; Availability Limit Enforced:</strong>{" "}
                    {plan.unassignedDueToCapacity.length} task(s) could not be
                    assigned without exceeding developer{" "}
                    <code className="font-mono text-ink">max_capacity</code> or
                    availability rules.
                  </div>
                  <ul className="list-disc pl-4 font-mono text-[10px] text-warning/90">
                    {plan.unassignedDueToCapacity.map((item) => (
                      <li key={item.taskId}>
                        {item.taskIdentifier}: {item.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Developer Capacity Projections */}
            <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5 lg:col-span-5">
              <h3 className="text-[14px] font-medium text-ink">
                Developer Capacity Projections
              </h3>
              <p className="mt-0.5 text-[11px] text-muted">
                Live workload vs projected post-workflow allocation
              </p>

              <div className="mt-4 space-y-2.5">
                {plan.capacityProjections.map((m) => (
                  <div
                    key={m.memberId}
                    className="flex items-center justify-between rounded-[4px] border border-line bg-surface-elevated px-3 py-2 text-[12px]"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-ink">{m.name}</span>
                        <span className="font-mono text-[10px] text-muted">
                          ({m.initials})
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-muted">
                        {m.availability}
                        {!m.isAssignable ? " · non-assignable" : ""}
                      </span>
                    </div>
                    <div className="text-right font-mono text-[11px]">
                      {m.assignedInPlan > 0 ? (
                        <span className="text-success">
                          {m.loadBefore}/{m.maxCapacity} → {m.loadAfter}/
                          {m.maxCapacity} (+{m.assignedInPlan})
                        </span>
                      ) : (
                        <span
                          className={
                            m.loadBefore > m.maxCapacity
                              ? "text-error"
                              : "text-muted"
                          }
                        >
                          {m.loadBefore}/{m.maxCapacity}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Stage 3: Explicit Confirmation & Controlled Execution Gate */}
          <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-accent" />
                  <h3 className="text-[14px] font-medium text-ink">
                    3. Explicit Confirmation &amp; Controlled Execution
                  </h3>
                </div>
                <p className="text-[12px] text-muted">
                  {plan.hasMutations
                    ? "Mutating workflows execute solely through verified PostgreSQL SECURITY DEFINER RPCs with Manager authorization and optimistic concurrency checks."
                    : "This plan performs read-only workspace inspection and generates a grounded report without mutating database state."}
                </p>
              </div>

              <button
                type="button"
                disabled={isExecuting || !canExecuteMutations}
                onClick={handleExecute}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 rounded-[4px] bg-accent px-4 py-2 text-[12px] font-medium text-canvas transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45",
                  focusRing,
                )}
              >
                {isExecuting ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Play className="size-3.5" />
                )}
                <span>
                  {isExecuting
                    ? "Executing..."
                    : plan.hasMutations
                      ? "Confirm & Execute Mutations"
                      : "Run Read-Only Audit & Report"}
                </span>
              </button>
            </div>

            {plan.hasMutations && (
              <div className="mt-4 space-y-3 border-t border-line pt-4">
                {planComparison && (
                  <div
                    className={cn(
                      "rounded-[4px] border p-3 text-[11px] space-y-1",
                      planComparison.materiallyChanged
                        ? "border-warning/40 bg-warning/10 text-warning"
                        : "border-line bg-surface-elevated text-muted",
                    )}
                  >
                    <div className="font-mono font-medium">
                      {planComparison.materiallyChanged
                        ? "Material Plan Change Detected — Fresh Confirmation Required"
                        : "Replanned Against Fresh Snapshot"}
                    </div>
                    {planComparison.summaryLines.map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </div>
                )}

                {!gateStatus.liveMutationsEnabled && (
                  <div className="flex items-start gap-2.5 rounded-[4px] border border-warning/30 bg-warning/10 p-3 text-[12px] text-warning">
                    <Lock className="size-4 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-medium">
                        Live AI Mutations Safely Gated
                      </strong>
                      <p className="mt-0.5 text-[11px] text-warning/90">
                        {gateStatus.reason} Switch{" "}
                        <code className="font-mono text-ink">
                          Read-Only Audit Mode
                        </code>{" "}
                        above to run an immediate non-mutating inspection &amp; report.
                      </p>
                    </div>
                  </div>
                )}

                <label className="flex items-start gap-2.5 text-[12px] text-ink">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                    disabled={!plan.authorized || !gateStatus.liveMutationsEnabled}
                    className="mt-0.5 size-4 accent-indigo-400"
                  />
                  <span>
                    I explicitly confirm executing{" "}
                    <strong className="font-mono">
                      {plan.plannedAssignments.length}
                    </strong>{" "}
                    controlled database mutation(s) bound to snapshot{" "}
                    <code className="font-mono text-accent">
                      {plan.snapshotDigest.slice(0, 12)}
                    </code>{" "}
                    and plan digest{" "}
                    <code className="font-mono text-accent">
                      {plan.planDigest.slice(0, 12)}
                    </code>
                    .
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* Stage 4: Execution Outcome Verification & Phase 4 Recovery */}
          {executionResult && (
            <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {executionResult.status === "completed" ? (
                    <CheckCircle2 className="size-4 text-success" />
                  ) : (
                    <AlertCircle className="size-4 text-error" />
                  )}
                  <h3 className="text-[14px] font-medium text-ink">
                    4. Execution Outcome Verification
                  </h3>
                </div>
                {executionResult.report && (
                  <button
                    type="button"
                    onClick={copyVerifiedReport}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1 font-mono text-[10px] text-ink hover:border-accent/50",
                      focusRing,
                    )}
                  >
                    <Copy className="size-3" />
                    <span>{copiedReport ? "Copied JSON" : "Copy Report JSON"}</span>
                  </button>
                )}
              </div>

              {executionResult.error && (
                <div className="mt-3 rounded-[4px] border border-error/30 bg-error/10 p-3 text-[12px] text-error">
                  {executionResult.error}
                </div>
              )}

              {executionResult.recovery && (
                <div className="mt-3 rounded-[4px] border border-warning/30 bg-warning/10 p-3.5 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-medium text-warning">
                      Phase 4 Recovery Hook · {executionResult.recovery.failureCode} →{" "}
                      {executionResult.recovery.strategy}
                    </span>
                    {executionResult.recovery.replanPayload.shouldReplan && (
                      <button
                        type="button"
                        onClick={handleSafeReplanFromFreshState}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-[4px] border border-warning/40 bg-canvas px-2.5 py-1 font-mono text-[10px] text-ink hover:border-accent",
                          focusRing,
                        )}
                      >
                        <RefreshCw className="size-3" />
                        <span>Refresh Snapshot &amp; Re-Plan</span>
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-muted">
                    {executionResult.recovery.suggestedUserMessage}
                  </p>
                </div>
              )}

              {executionResult.partialExecution &&
                (executionResult.partialExecution.hasPartialMutations ||
                  !executionResult.partialExecution.finalizationSucceeded) && (
                  <div className="mt-3 rounded-[4px] border border-warning/40 bg-warning/10 p-3.5 text-[12px] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-medium text-warning">
                        Partial Execution &amp; Committed Mutation Ledger (
                        {executionResult.partialExecution.committedMutationsCount}{" "}
                        committed)
                      </span>
                      <div className="flex items-center gap-2 font-mono text-[10px]">
                        <Link
                          href="/workflows"
                          className="text-accent hover:underline"
                        >
                          Workflow History →
                        </Link>
                        <Link
                          href="/audit"
                          className="text-accent hover:underline"
                        >
                          Audit Logs →
                        </Link>
                      </div>
                    </div>
                    {!executionResult.partialExecution.finalizationSucceeded && (
                      <p className="font-mono text-[11px] text-error">
                        Finalization warning:{" "}
                        {executionResult.partialExecution.finalizationError ??
                          "Workflow run finalization did not succeed."}
                      </p>
                    )}
                    {executionResult.partialExecution.committedMutations.length >
                      0 && (
                      <ul className="space-y-1 font-mono text-[11px] text-ink">
                        {executionResult.partialExecution.committedMutations.map(
                          (m) => (
                            <li key={`${m.stepOrder}-${m.taskId}`}>
                              Step 0{m.stepOrder}: {m.outcomeSummary}
                              {m.auditEventId
                                ? ` (audit ${m.auditEventId.slice(0, 8)})`
                                : ""}
                            </li>
                          ),
                        )}
                      </ul>
                    )}
                  </div>
                )}

              {executionResult.steps.length > 0 && (
                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-muted">
                    <span>Step-by-Step Execution Trace</span>
                    {executionResult.runNumber && (
                      <span>Run #{executionResult.runNumber}</span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {executionResult.steps.map((s) => (
                      <div
                        key={s.stepOrder}
                        className={cn(
                          "rounded-[4px] border p-2.5 text-[11px]",
                          s.status === "completed"
                            ? "border-line bg-surface-elevated"
                            : s.status === "failed"
                              ? "border-error/40 bg-error/5"
                              : "border-line/60 bg-canvas opacity-80",
                        )}
                      >
                        <div className="flex items-center justify-between font-mono text-[10px]">
                          <span className="text-muted">
                            Step 0{s.stepOrder} · {s.actionId}
                          </span>
                          <span
                            className={
                              s.status === "completed"
                                ? "text-success"
                                : s.status === "failed"
                                  ? "text-error"
                                  : "text-muted"
                            }
                          >
                            {s.status.toUpperCase()}
                          </span>
                        </div>
                        <p className="mt-1 text-ink">{s.outputSummary}</p>
                        {s.verificationScope && (
                          <span className="mt-1 inline-block font-mono text-[9px] uppercase text-muted">
                            Source: {s.verificationScope.replace("_", " ")}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {executionResult.report && (
                <div className="mt-4 space-y-4">
                  <div className="rounded-[4px] border border-line bg-surface-elevated p-3.5 space-y-1.5">
                    {executionResult.report.summaryLines.map((line, i) => (
                      <p key={i} className="text-[12px] text-ink">
                        {line}
                      </p>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {executionResult.report.assertions.map((a) => (
                      <div
                        key={a.id}
                        className={cn(
                          "rounded-[4px] border p-3 text-[11px]",
                          a.passed
                            ? "border-success/25 bg-success/5"
                            : "border-error/25 bg-error/5",
                        )}
                      >
                        <div className="flex items-center justify-between font-mono text-[10px]">
                          <span className="text-muted">{a.id}</span>
                          <span
                            className={a.passed ? "text-success" : "text-error"}
                          >
                            {a.passed ? "VERIFIED" : "FAILED"}
                          </span>
                        </div>
                        <p className="mt-1 font-medium text-ink">{a.label}</p>
                        <p className="mt-0.5 text-muted">{a.details}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Typed Action Registry & Recent Workflow History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5 lg:col-span-7">
          <h3 className="text-[14px] font-medium text-ink">
            Typed Action Registry ({actionRegistry.length} Actions)
          </h3>
          <p className="mt-0.5 text-[11px] text-muted">
            Deterministic planner action vocabulary with RBAC permissions, preconditions, effects, and costs
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th className="pb-2 font-mono font-normal">Action ID</th>
                  <th className="pb-2 font-medium">Type</th>
                  <th className="pb-2 font-medium">Roles</th>
                  <th className="pb-2 text-right font-medium">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {actionRegistry.map((act) => (
                  <tr key={act.id}>
                    <td className="py-2 pr-2 font-mono text-ink">
                      {act.id}
                    </td>
                    <td className="py-2 pr-2 font-mono text-[10px] text-muted">
                      {act.mutatesState ? "MUTATE" : act.category.toUpperCase()}
                    </td>
                    <td className="py-2 pr-2 font-mono text-[10px] text-muted">
                      {act.requiredRoles.join(", ")}
                    </td>
                    <td className="py-2 text-right font-mono text-ink">
                      {act.cost}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-[6px] border border-line bg-surface p-4 sm:p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="size-4 text-accent" />
              <h3 className="text-[14px] font-medium text-ink">
                Recent Workflow History
              </h3>
            </div>
            <Link
              href="/workflows"
              className={cn(
                "font-mono text-[11px] text-accent hover:underline",
                focusRing,
              )}
            >
              View all runs →
            </Link>
          </div>

          <div className="mt-4 space-y-2.5">
            {initialRuns.length === 0 ? (
              <EmptyState
                icon={History}
                title="No persisted workflow runs yet"
                description="Verified workflow runs executed through controlled RPCs will appear here."
              />
            ) : (
              initialRuns.slice(0, 5).map((run) => (
                <div
                  key={run.id}
                  className="rounded-[4px] border border-line bg-surface-elevated p-3 text-[12px]"
                >
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="text-muted">Run #{run.runNumber}</span>
                    <span
                      className={
                        run.status === "completed"
                          ? "text-success"
                          : run.status === "failed"
                            ? "text-error"
                            : "text-warning"
                      }
                    >
                      {run.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-ink">{run.objective}</p>
                  <p className="mt-1 font-mono text-[10px] text-muted">
                    {run.steps.length} step(s) · {run.createdAt.slice(0, 19).replace("T", " ")}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
