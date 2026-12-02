import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  canonicalWorkflowDigest,
  createWorkflowApproval,
} from "../../lib/intent/approval";
import {
  checkMutationGateStatus,
  executeWorkflowPlan,
  validateExecutionPreconditions,
  type MutationGateStatus,
} from "../../lib/intent/executor";
import { parseObjectiveDeterministically } from "../../lib/intent/fallback-parser";
import { planShortestValidWorkflow } from "../../lib/intent/planner";
import {
  compareWorkflowPlans,
  defaultPhase4RecoveryAdapter,
} from "../../lib/intent/recovery";
import {
  buildWorkspaceSnapshot,
  diffWorkspaceSnapshots,
} from "../../lib/intent/snapshot";
import type { Project, Task, TeamMember } from "../../lib/types";

const PRIMARY_OBJECTIVE =
  "Find overdue high-priority tasks, assign unassigned ones to available developers without exceeding capacity, and generate a verified report.";
const REFERENCE_DATE = "2026-11-30";
const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";

function makeProjects(): Project[] {
  return [
    {
      id: "11111111-1111-4111-8111-111111111111",
      key: "WIE",
      name: "WebIntent Engine Core",
      description: "Core",
      leadId: "22222222-2222-4222-8222-222222222201",
      status: "in_progress",
      priority: "urgent",
      startDate: "2026-10-01",
      targetDate: "2026-12-15",
    },
  ];
}

function makeMembers(): TeamMember[] {
  return [
    {
      id: "22222222-2222-4222-8222-222222222201",
      name: "Alex Rivera",
      role: "manager",
      title: "Staff Architect",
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
      id: "22222222-2222-4222-8222-222222222202",
      name: "Elena Rostova",
      role: "member",
      title: "Protocol Engineer",
      email: "elena@spectov.internal",
      initials: "ER",
      timezone: "UTC+1",
      department: "Protocols",
      availability: "available",
      maxCapacity: 4,
      currentWorkload: 1,
      isAssignable: true,
    },
    {
      id: "22222222-2222-4222-8222-222222222203",
      name: "Marcus Chen",
      role: "member",
      title: "Security Lead",
      email: "marcus@spectov.internal",
      initials: "MC",
      timezone: "UTC-8",
      department: "Security",
      availability: "available",
      maxCapacity: 4,
      currentWorkload: 2,
      isAssignable: true,
    },
    {
      id: "22222222-2222-4222-8222-222222222204",
      name: "Sarah Jenkins",
      role: "member",
      title: "Integrations Engineer",
      email: "sarah@spectov.internal",
      initials: "SJ",
      timezone: "UTC-5",
      department: "Integrations",
      availability: "unavailable",
      maxCapacity: 4,
      currentWorkload: 1,
      isAssignable: true,
    },
  ];
}

function makeTasks(): Task[] {
  return [
    {
      id: "33333333-3333-4333-8333-333333333105",
      identifier: "WIE-105",
      title: "Triage shadow root traversal",
      description: "Shadow DOM",
      projectId: "11111111-1111-4111-8111-111111111111",
      assigneeId: null,
      priority: "urgent",
      status: "todo",
      dueDate: "2026-11-28",
      estimatedHours: 10,
      createdAt: "2026-11-20T10:00:00Z",
      updatedAt: "2026-11-20T10:00:00Z",
    },
    {
      id: "33333333-3333-4333-8333-333333333106",
      identifier: "WIE-106",
      title: "Fix iframe focus isolation",
      description: "Iframe",
      projectId: "11111111-1111-4111-8111-111111111111",
      assigneeId: null,
      priority: "high",
      status: "todo",
      dueDate: "2026-11-27",
      estimatedHours: 8,
      createdAt: "2026-11-20T10:00:00Z",
      updatedAt: "2026-11-20T10:00:00Z",
    },
  ];
}

type SimConfig = {
  actorId?: string;
  actorRole?: "manager" | "member" | "viewer";
  dbMutationsEnabled?: boolean;
  requireSignature?: boolean;
  dbSecretConfigured?: boolean;
  pgcryptoReady?: boolean;
  tasks?: Task[];
  members?: TeamMember[];
  failOnRpc?: (fn: string, args: Record<string, unknown>, callCount: number) => string | null;
  tamperRpcResult?: (
    fn: string,
    args: Record<string, unknown>,
    result: Record<string, unknown>,
  ) => Record<string, unknown>;
};

/**
 * Simulated PostgreSQL Phase 3 RPC harness for mocked unit tests.
 * Never replaces live authenticated database integration tests.
 */
function createSimulatedPhase3Supabase(config: SimConfig = {}) {
  const actorId = config.actorId ?? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const actorRole = config.actorRole ?? "manager";
  const tasks: Task[] = (config.tasks ?? makeTasks()).map((t) => ({ ...t }));
  const members: TeamMember[] = (config.members ?? makeMembers()).map((m) => ({
    ...m,
  }));
  const nonces = new Set<string>();
  const runs = new Map<
    string,
    {
      id: string;
      runNumber: number;
      status: string;
      initiatedBy: string;
      approvedBy: string | null;
      requiresConfirmation: boolean;
      confirmedAt: string | null;
      planDigest: string;
      steps: Array<{
        step_order: number;
        action_id: string;
        mutates_state: boolean;
        status: string;
        input_payload: Record<string, unknown>;
        verification_result: Record<string, unknown> | null;
      }>;
    }
  >();

  const rpcCounts: Record<string, number> = {};
  let runSeq = 1;

  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: actorId } },
        error: null,
      }),
    },
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      rpcCounts[fn] = (rpcCounts[fn] ?? 0) + 1;
      const injectedErr = config.failOnRpc?.(fn, args, rpcCounts[fn]);
      if (injectedErr) {
        return { data: null, error: { message: injectedErr } };
      }

      if (fn === "check_phase3_migration_ready") {
        return {
          data: {
            ready: config.pgcryptoReady ?? true,
            version: "20261201_phase3_workflow_rpcs_v2",
            workflow_rpcs: true,
            pgcrypto_ready: config.pgcryptoReady ?? true,
            db_mutations_enabled: config.dbMutationsEnabled ?? true,
            require_server_approval_signature: config.requireSignature ?? true,
            approval_secret_configured: config.dbSecretConfigured ?? true,
          },
          error: null,
        };
      }

      if (fn === "create_workflow_run") {
        if (actorRole === "viewer") {
          return {
            data: null,
            error: { message: "Viewers cannot initiate persisted workflow runs" },
          };
        }
        const steps = (args.p_steps ?? []) as Array<{
          step_order: number;
          action_id: string;
          input_payload: Record<string, unknown>;
        }>;
        const mutatingSteps = steps.filter((s) =>
          ["assign_task", "reassign_task", "update_task_status"].includes(
            s.action_id,
          ),
        );
        const hasMutations = mutatingSteps.length > 0;
        if (hasMutations) {
          if (
            mutatingSteps.some((s) =>
              ["assign_task", "reassign_task"].includes(s.action_id),
            ) &&
            actorRole !== "manager"
          ) {
            return {
              data: null,
              error: {
                message:
                  "Only workspace Managers can execute task assignment workflows",
              },
            };
          }
          if (args.p_confirmed !== true) {
            return {
              data: null,
              error: {
                message:
                  "CONFIRMATION_REQUIRED: Explicit confirmation is required",
              },
            };
          }
          const verifyStep = steps.find(
            (s) => s.action_id === "verify_workflow_outcomes",
          );
          const maxMutOrder = Math.max(...mutatingSteps.map((s) => s.step_order));
          if (!verifyStep || verifyStep.step_order <= maxMutOrder) {
            return {
              data: null,
              error: {
                message:
                  "Mutating workflows must include verify_workflow_outcomes after all mutation steps",
              },
            };
          }
          for (const ms of mutatingSteps) {
            if (!ms.input_payload?.expectedUpdatedAt) {
              return {
                data: null,
                error: {
                  message: `Step ${ms.step_order} (${ms.action_id}) requires non-null expectedUpdatedAt`,
                },
              };
            }
          }
          if (config.requireSignature ?? true) {
            const nonce = String(args.p_confirmation_nonce ?? "");
            const expiresIso = String(args.p_approval_expires_at ?? "");
            const sig = String(args.p_server_approval_signature ?? "");
            if (!nonce || !expiresIso || !sig) {
              return {
                data: null,
                error: {
                  message:
                    "APPROVAL_SIGNATURE_REQUIRED: Signed server approval token is required",
                },
              };
            }
            const expEpoch = Math.floor(Date.parse(expiresIso) / 1000);
            const nowEpoch = Math.floor(Date.now() / 1000);
            if (!Number.isFinite(expEpoch) || expEpoch <= nowEpoch || expEpoch > nowEpoch + 900) {
              return {
                data: null,
                error: {
                  message:
                    "APPROVAL_EXPIRED: Server approval token is expired or has invalid TTL",
                },
              };
            }
            const { createHmac } = await import("node:crypto");
            const digest = canonicalWorkflowDigest(
              String(args.p_snapshot_digest ?? ""),
              steps,
            );
            const expectedPayload = [
              actorId,
              digest,
              String(args.p_snapshot_digest ?? ""),
              nonce,
              expEpoch,
            ].join("|");
            const expectedSig = createHmac("sha256", TEST_SECRET)
              .update(expectedPayload)
              .digest("hex");
            if (expectedSig !== sig.toLowerCase()) {
              return {
                data: null,
                error: {
                  message:
                    "INVALID_APPROVAL_SIGNATURE: Server approval signature does not match",
                },
              };
            }
            if (nonces.has(`${actorId}:${nonce}`)) {
              return {
                data: null,
                error: {
                  message:
                    "APPROVAL_REPLAY_DETECTED: Confirmation nonce has already been consumed",
                },
              };
            }
            nonces.add(`${actorId}:${nonce}`);
          }
        }

        const runId = `run-${runSeq}`;
        const runNumber = runSeq++;
        runs.set(runId, {
          id: runId,
          runNumber,
          status: "running",
          initiatedBy: actorId,
          approvedBy: hasMutations ? actorId : null,
          requiresConfirmation: hasMutations,
          confirmedAt: hasMutations ? new Date().toISOString() : null,
          planDigest: canonicalWorkflowDigest(
            String(args.p_snapshot_digest ?? ""),
            steps,
          ),
          steps: steps.map((s) => ({
            step_order: s.step_order,
            action_id: s.action_id,
            mutates_state: ["assign_task", "reassign_task", "update_task_status"].includes(
              s.action_id,
            ),
            status: "pending",
            input_payload: s.input_payload ?? {},
            verification_result: null,
          })),
        });

        return {
          data: { run_id: runId, run_number: runNumber },
          error: null,
        };
      }

      if (fn === "execute_workflow_assignment") {
        const run = runs.get(String(args.p_run_id));
        if (!run) return { data: null, error: { message: "Run not found" } };
        const stepOrder = Number(args.p_step_order);
        const step = run.steps.find((s) => s.step_order === stepOrder);
        if (!step || step.status !== "pending") {
          return {
            data: null,
            error: { message: "DUPLICATE_OR_INVALID_STEP" },
          };
        }
        const prereqsIncomplete = run.steps.filter(
          (s) => s.step_order < stepOrder && s.status !== "completed",
        ).length;
        if (prereqsIncomplete > 0) {
          return {
            data: null,
            error: { message: "OUT_OF_ORDER_EXECUTION" },
          };
        }
        const task = tasks.find((t) => t.id === args.p_task_id);
        if (!task || task.updatedAt !== args.p_expected_updated_at) {
          return {
            data: null,
            error: { message: "STALE_STATE: Task modified since planning" },
          };
        }
        task.assigneeId = String(args.p_new_assignee_id);
        const member = members.find((m) => m.id === task.assigneeId);
        if (member) member.currentWorkload += 1;

        step.status = "completed";
        const auditId = `audit-${stepOrder}`;
        step.verification_result = {
          trusted_source: "db_post_mutation_query",
          verified: true,
          audit_event_id: auditId,
        };
        const baseRes = {
          success: true,
          task_id: task.id,
          identifier: task.identifier,
          new_assignee_id: task.assigneeId,
          audit_event_id: auditId,
          verification: step.verification_result,
        };
        return {
          data: config.tamperRpcResult
            ? config.tamperRpcResult(fn, args, baseRes)
            : baseRes,
          error: null,
        };
      }

      if (fn === "execute_workflow_status_update") {
        const run = runs.get(String(args.p_run_id));
        if (!run) return { data: null, error: { message: "Run not found" } };
        const stepOrder = Number(args.p_step_order);
        const step = run.steps.find((s) => s.step_order === stepOrder);
        if (!step || step.status !== "pending") {
          return {
            data: null,
            error: { message: "DUPLICATE_OR_INVALID_STEP" },
          };
        }
        const task = tasks.find((t) => t.id === args.p_task_id);
        if (!task || task.updatedAt !== args.p_expected_updated_at) {
          return {
            data: null,
            error: { message: "STALE_STATE: Task modified since planning" },
          };
        }
        task.status = args.p_new_status as Task["status"];
        step.status = "completed";
        const auditId = `audit-status-${stepOrder}`;
        step.verification_result = {
          trusted_source: "db_post_mutation_query",
          verified: true,
          audit_event_id: auditId,
        };
        const baseRes = {
          success: true,
          task_id: task.id,
          identifier: task.identifier,
          status: task.status,
          audit_event_id: auditId,
          verification: step.verification_result,
        };
        return {
          data: config.tamperRpcResult
            ? config.tamperRpcResult(fn, args, baseRes)
            : baseRes,
          error: null,
        };
      }

      if (fn === "record_workflow_step_result") {
        const run = runs.get(String(args.p_run_id));
        if (!run) return { data: null, error: { message: "Run not found" } };
        const stepOrder = Number(args.p_step_order);
        const step = run.steps.find((s) => s.step_order === stepOrder);
        if (!step || step.status !== "pending") {
          return { data: null, error: { message: "INVALID_STEP_TRANSITION" } };
        }
        if (args.p_status === "completed") {
          const incomplete = run.steps.filter(
            (s) => s.step_order < stepOrder && s.status !== "completed",
          ).length;
          if (incomplete > 0) {
            return {
              data: null,
              error: { message: "OUT_OF_ORDER_EXECUTION" },
            };
          }
        }
        if (step.mutates_state && args.p_status !== "failed") {
          return {
            data: null,
            error: { message: "FORBIDDEN_MUTATION_BYPASS" },
          };
        }
        let verification: Record<string, unknown>;
        if (step.action_id === "verify_workflow_outcomes" && args.p_status === "completed") {
          const unverified = run.steps.filter(
            (s) =>
              s.mutates_state &&
              (s.status !== "completed" ||
                s.verification_result?.trusted_source !== "db_post_mutation_query" ||
                s.verification_result?.verified !== true),
          ).length;
          if (unverified > 0) {
            return {
              data: null,
              error: { message: "VERIFICATION_FAILED: Unverified mutations" },
            };
          }
          verification = {
            trusted_source: "db_sql_verifier",
            verified: true,
          };
        } else {
          verification = {
            trusted_source: "caller_reported_read_step",
            independently_verified: false,
            verified: false,
          };
        }
        step.status = String(args.p_status);
        step.verification_result = verification;
        return {
          data: {
            success: true,
            run_id: run.id,
            step_order: stepOrder,
            status: step.status,
            verification,
          },
          error: null,
        };
      }

      if (fn === "finalize_workflow_run") {
        const run = runs.get(String(args.p_run_id));
        if (!run) return { data: null, error: { message: "Run not found" } };
        if (run.status !== "running") {
          return { data: null, error: { message: "ALREADY_FINALIZED" } };
        }
        if (args.p_status === "completed") {
          const allDone = run.steps.every((s) => s.status === "completed");
          if (!allDone) {
            return {
              data: null,
              error: { message: "PREMATURE_COMPLETION_DENIED" },
            };
          }
          const hasMut = run.steps.some((s) => s.mutates_state);
          const hasVerifier = run.steps.some(
            (s) =>
              s.action_id === "verify_workflow_outcomes" &&
              s.status === "completed" &&
              s.verification_result?.trusted_source === "db_sql_verifier",
          );
          if (hasMut && !hasVerifier) {
            return {
              data: null,
              error: { message: "UNVERIFIED_MUTATION_COMPLETION_DENIED" },
            };
          }
        }
        run.status = String(args.p_status);
        return {
          data: {
            success: true,
            run_id: run.id,
            run_number: run.runNumber,
            status: run.status,
          },
          error: null,
        };
      }

      return { data: null, error: { message: `Unknown RPC: ${fn}` } };
    },
  };

  return {
    supabase: client as unknown as SupabaseClient,
    rpcCounts,
    runs,
    getCurrentSnapshot: () =>
      buildWorkspaceSnapshot({
        projects: makeProjects(),
        tasks: tasks.map((t) => ({ ...t })),
        members: members.map((m) => ({ ...m })),
        referenceDate: REFERENCE_DATE,
      }),
  };
}

function withEnv<T>(
  vars: Record<string, string | undefined>,
  fn: () => Promise<T> | T,
): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    });
}

test("[MOCKED UNIT] Approval Signing: handles missing/short secret gracefully without uncaught crash", async () => {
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

  await withEnv(
    {
      ENABLE_LIVE_AI_MUTATIONS: "true",
      WORKFLOW_APPROVAL_SECRET: "short",
    },
    async () => {
      assert.throws(
        () =>
          createWorkflowApproval("actor-1", plan.snapshotDigest, [
            { step_order: 1, action_id: "query_tasks", input_payload: {} },
          ]),
        /at least 32 characters/i,
      );

      const sim = createSimulatedPhase3Supabase();
      const gate = await checkMutationGateStatus(sim.supabase);
      assert.equal(gate.liveMutationsEnabled, false);
      assert.match(gate.reason, /secret/i);

      const res = await executeWorkflowPlan({
        supabase: sim.supabase,
        intent,
        plan,
        isAuthenticated: true,
        hasActiveProfile: true,
        actorRole: "manager",
        confirmed: true,
        confirmedPlanDigest: plan.planDigest,
        loadFreshSnapshot: async () => snapshot,
      });
      assert.equal(res.status, "blocked_mutation_gate");
      assert.equal(res.persistedToDatabase, false);
    },
  );
});

test("[MOCKED UNIT] Mutation Gates: rejects disabled env flag, db flag, signature flag, or pgcrypto failure", async () => {
  const scenarios: Array<{
    envFlag: string | undefined;
    cfg: SimConfig;
    expectedReason: RegExp;
  }> = [
    {
      envFlag: "false",
      cfg: {},
      expectedReason: /Application mutation gate is disabled/i,
    },
    {
      envFlag: "true",
      cfg: { dbMutationsEnabled: false },
      expectedReason: /Database mutation gate is disabled/i,
    },
    {
      envFlag: "true",
      cfg: { requireSignature: false },
      expectedReason: /Database signature enforcement is disabled/i,
    },
    {
      envFlag: "true",
      cfg: { dbSecretConfigured: false },
      expectedReason: /approval secret is not configured/i,
    },
    {
      envFlag: "true",
      cfg: { pgcryptoReady: false },
      expectedReason: /Hardened Phase 3 migration is not verified/i,
    },
  ];

  for (const s of scenarios) {
    await withEnv(
      {
        ENABLE_LIVE_AI_MUTATIONS: s.envFlag,
        WORKFLOW_APPROVAL_SECRET: TEST_SECRET,
      },
      async () => {
        const sim = createSimulatedPhase3Supabase(s.cfg);
        const gate = await checkMutationGateStatus(sim.supabase);
        assert.equal(gate.liveMutationsEnabled, false);
        assert.match(gate.reason, s.expectedReason);
      },
    );
  }
});

test("[SIMULATED RPC] Approval Security: rejects missing/invalid signatures, expired approvals, nonce replay, and tampered payloads", async () => {
  await withEnv(
    {
      ENABLE_LIVE_AI_MUTATIONS: "true",
      WORKFLOW_APPROVAL_SECRET: TEST_SECRET,
    },
    async () => {
      const actorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const sim = createSimulatedPhase3Supabase({ actorId });
      const snapshot = sim.getCurrentSnapshot();
      const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
      const plan = planShortestValidWorkflow({
        intent,
        snapshot,
        actorRole: "manager",
      });
      const rpcSteps = plan.steps.map((s) => ({
        step_order: s.stepOrder,
        action_id: s.actionId,
        input_payload: s.inputPayload,
      }));
      const approval = createWorkflowApproval(
        actorId,
        plan.snapshotDigest,
        rpcSteps,
      );

      // Missing signature
      const missingSig = await sim.supabase.rpc("create_workflow_run", {
        p_objective: plan.objective,
        p_snapshot_digest: plan.snapshotDigest,
        p_confirmed: true,
        p_steps: rpcSteps,
      });
      assert.match(missingSig.error?.message ?? "", /APPROVAL_SIGNATURE_REQUIRED/);

      // Invalid signature
      const badSig = await sim.supabase.rpc("create_workflow_run", {
        p_objective: plan.objective,
        p_snapshot_digest: plan.snapshotDigest,
        p_confirmed: true,
        ...approval,
        p_server_approval_signature: "0".repeat(64),
        p_steps: rpcSteps,
      });
      assert.match(badSig.error?.message ?? "", /INVALID_APPROVAL_SIGNATURE/);

      // Expired approval
      const expired = await sim.supabase.rpc("create_workflow_run", {
        p_objective: plan.objective,
        p_snapshot_digest: plan.snapshotDigest,
        p_confirmed: true,
        ...approval,
        p_approval_expires_at: new Date(Date.now() - 60_000).toISOString(),
        p_steps: rpcSteps,
      });
      assert.match(expired.error?.message ?? "", /APPROVAL_EXPIRED/);

      // Tampered plan payload (changed assignee)
      const tamperedSteps = rpcSteps.map((s) =>
        s.action_id === "assign_task"
          ? {
              ...s,
              input_payload: {
                ...s.input_payload,
                newAssigneeId: "22222222-2222-4222-8222-222222222203",
              },
            }
          : s,
      );
      const tampered = await sim.supabase.rpc("create_workflow_run", {
        p_objective: plan.objective,
        p_snapshot_digest: plan.snapshotDigest,
        p_confirmed: true,
        ...approval,
        p_steps: tamperedSteps,
      });
      assert.match(tampered.error?.message ?? "", /INVALID_APPROVAL_SIGNATURE/);

      // Valid first consumption succeeds
      const ok = await sim.supabase.rpc("create_workflow_run", {
        p_objective: plan.objective,
        p_snapshot_digest: plan.snapshotDigest,
        p_confirmed: true,
        ...approval,
        p_steps: rpcSteps,
      });
      assert.equal(ok.error, null);

      // Nonce replay rejected
      const replay = await sim.supabase.rpc("create_workflow_run", {
        p_objective: plan.objective,
        p_snapshot_digest: plan.snapshotDigest,
        p_confirmed: true,
        ...approval,
        p_steps: rpcSteps,
      });
      assert.match(replay.error?.message ?? "", /APPROVAL_REPLAY_DETECTED/);
    },
  );
});

test("[MOCKED UNIT] Plan Integrity: rejects missing expectedUpdatedAt and missing verify_workflow_outcomes", () => {
  const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
  const snapshot = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });
  const basePlan = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "manager",
  });
  const openGate: MutationGateStatus = {
    liveMutationsEnabled: true,
    envFlagEnabled: true,
    phase3RpcReady: true,
    reason: "Ready",
  };

  // Missing expectedUpdatedAt on mutating step
  const missingTsPlan = {
    ...basePlan,
    steps: basePlan.steps.map((s) =>
      s.actionId === "assign_task"
        ? { ...s, inputPayload: { ...s.inputPayload, expectedUpdatedAt: "" } }
        : s,
    ),
  };
  const tsCheck = validateExecutionPreconditions({
    plan: missingTsPlan,
    isAuthenticated: true,
    hasActiveProfile: true,
    actorRole: "manager",
    confirmed: true,
    confirmedPlanDigest: missingTsPlan.planDigest,
    currentSnapshot: snapshot,
    gateStatus: openGate,
  });
  assert.equal(tsCheck.ok, false);
  if (!tsCheck.ok) {
    assert.equal(tsCheck.status, "stale_state");
    assert.match(tsCheck.error, /expectedUpdatedAt/);
  }

  // Missing verify_workflow_outcomes step
  const missingVerifyPlan = {
    ...basePlan,
    steps: basePlan.steps.filter((s) => s.actionId !== "verify_workflow_outcomes"),
  };
  const verifyCheck = validateExecutionPreconditions({
    plan: missingVerifyPlan,
    isAuthenticated: true,
    hasActiveProfile: true,
    actorRole: "manager",
    confirmed: true,
    confirmedPlanDigest: missingVerifyPlan.planDigest,
    currentSnapshot: snapshot,
    gateStatus: openGate,
  });
  assert.equal(verifyCheck.ok, false);
  if (!verifyCheck.ok) {
    assert.match(verifyCheck.error, /verify_workflow_outcomes/);
  }
});

test("[SIMULATED RPC] Execution Guards: blocks out-of-order execution, fake mutation verification, and premature completion", async () => {
  await withEnv(
    {
      ENABLE_LIVE_AI_MUTATIONS: "true",
      WORKFLOW_APPROVAL_SECRET: TEST_SECRET,
    },
    async () => {
      const actorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const sim = createSimulatedPhase3Supabase({ actorId });
      const snapshot = sim.getCurrentSnapshot();
      const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
      const plan = planShortestValidWorkflow({
        intent,
        snapshot,
        actorRole: "manager",
      });
      const rpcSteps = plan.steps.map((s) => ({
        step_order: s.stepOrder,
        action_id: s.actionId,
        input_payload: s.inputPayload,
      }));
      const approval = createWorkflowApproval(
        actorId,
        plan.snapshotDigest,
        rpcSteps,
      );
      const created = await sim.supabase.rpc("create_workflow_run", {
        p_objective: plan.objective,
        p_snapshot_digest: plan.snapshotDigest,
        p_confirmed: true,
        ...approval,
        p_steps: rpcSteps,
      });
      const runId = (created.data as { run_id: string }).run_id;

      // Out-of-order assignment before query_tasks/inspect_team_capacity
      const assignStep = plan.steps.find((s) => s.actionId === "assign_task")!;
      const ooo = await sim.supabase.rpc("execute_workflow_assignment", {
        p_run_id: runId,
        p_step_order: assignStep.stepOrder,
        p_task_id: assignStep.inputPayload.taskId,
        p_new_assignee_id: assignStep.inputPayload.newAssigneeId,
        p_expected_updated_at: assignStep.inputPayload.expectedUpdatedAt,
      });
      assert.match(ooo.error?.message ?? "", /OUT_OF_ORDER_EXECUTION/);

      // Premature workflow completion while steps are pending
      const premature = await sim.supabase.rpc("finalize_workflow_run", {
        p_run_id: runId,
        p_status: "completed",
        p_verification_report: {},
      });
      assert.match(premature.error?.message ?? "", /PREMATURE_COMPLETION_DENIED/);

      // Complete prerequisites 1 & 2
      await sim.supabase.rpc("record_workflow_step_result", {
        p_run_id: runId,
        p_step_order: 1,
        p_status: "completed",
        p_output_payload: {},
      });
      const readStepRes = await sim.supabase.rpc("record_workflow_step_result", {
        p_run_id: runId,
        p_step_order: 2,
        p_status: "completed",
        p_output_payload: {},
        p_verification_result: { verified: true },
      });
      // Read-only caller verification hints must never be elevated to verified=true
      assert.equal(
        (readStepRes.data as { verification?: { verified?: boolean } })
          ?.verification?.verified,
        false,
      );

      // Fake mutation verification via generic step recorder is forbidden
      const bypass = await sim.supabase.rpc("record_workflow_step_result", {
        p_run_id: runId,
        p_step_order: assignStep.stepOrder,
        p_status: "completed",
        p_output_payload: {},
        p_verification_result: { verified: true },
      });
      assert.match(bypass.error?.message ?? "", /FORBIDDEN_MUTATION_BYPASS/);
    },
  );
});

test("[SIMULATED RPC] Partial Execution & No Auto-Retry: preserves committed mutations when a later step fails", async () => {
  await withEnv(
    {
      ENABLE_LIVE_AI_MUTATIONS: "true",
      WORKFLOW_APPROVAL_SECRET: TEST_SECRET,
    },
    async () => {
      const sim = createSimulatedPhase3Supabase({
        failOnRpc: (fn, _args, count) => {
          if (fn === "execute_workflow_assignment" && count === 2) {
            return "Simulated network timeout on second assignment";
          }
          return null;
        },
      });
      const snapshot = sim.getCurrentSnapshot();
      const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
      const plan = planShortestValidWorkflow({
        intent,
        snapshot,
        actorRole: "manager",
      });
      assert.equal(plan.plannedAssignments.length, 2);

      const res = await executeWorkflowPlan({
        supabase: sim.supabase,
        intent,
        plan,
        isAuthenticated: true,
        hasActiveProfile: true,
        actorRole: "manager",
        confirmed: true,
        confirmedPlanDigest: plan.planDigest,
        loadFreshSnapshot: async () => sim.getCurrentSnapshot(),
      });

      assert.equal(res.status, "failed");
      assert.equal(res.persistedToDatabase, true);
      // Must NOT auto-retry second assignment (total calls = 2)
      assert.equal(sim.rpcCounts.execute_workflow_assignment, 2);
      assert.equal(res.partialExecution?.hasPartialMutations, true);
      assert.equal(res.partialExecution?.committedMutationsCount, 1);
      assert.equal(res.partialExecution?.finalizationSucceeded, true);
      assert.equal(
        res.steps.filter((s) => s.status === "failed").length,
        1,
      );
      assert.ok(res.steps.some((s) => s.status === "skipped"));
      assert.deepEqual(
        res.recovery?.replanPayload.excludeTaskIds,
        [res.partialExecution!.committedMutations[0].taskId],
      );
    },
  );
});

test("[SIMULATED RPC] Failed Finalization: never reports completion or conceals committed mutations when finalization fails", async () => {
  await withEnv(
    {
      ENABLE_LIVE_AI_MUTATIONS: "true",
      WORKFLOW_APPROVAL_SECRET: TEST_SECRET,
    },
    async () => {
      const sim = createSimulatedPhase3Supabase({
        failOnRpc: (fn) =>
          fn === "finalize_workflow_run"
            ? "Simulated database connection drop during finalization"
            : null,
      });
      const snapshot = sim.getCurrentSnapshot();
      const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
      const plan = planShortestValidWorkflow({
        intent,
        snapshot,
        actorRole: "manager",
      });

      const res = await executeWorkflowPlan({
        supabase: sim.supabase,
        intent,
        plan,
        isAuthenticated: true,
        hasActiveProfile: true,
        actorRole: "manager",
        confirmed: true,
        confirmedPlanDigest: plan.planDigest,
        loadFreshSnapshot: async () => sim.getCurrentSnapshot(),
      });

      assert.equal(res.status, "failed");
      assert.equal(res.report, null);
      assert.equal(res.partialExecution?.finalizationSucceeded, false);
      assert.match(res.partialExecution?.finalizationError ?? "", /finalization/i);
      assert.equal(res.partialExecution?.committedMutationsCount, 2);
      assert.equal(res.recovery?.failureCode, "FINALIZATION_FAILED");
      assert.equal(res.recovery?.replanPayload.shouldReplan, false);
    },
  );
});

test("[SIMULATED RPC] Fake DB Verification: rejects assignment RPC whose result is not reflected in independent DB read-back", async () => {
  await withEnv(
    {
      ENABLE_LIVE_AI_MUTATIONS: "true",
      WORKFLOW_APPROVAL_SECRET: TEST_SECRET,
    },
    async () => {
      const staleSnapshot = buildWorkspaceSnapshot({
        projects: makeProjects(),
        tasks: makeTasks(),
        members: makeMembers(),
        referenceDate: REFERENCE_DATE,
      });
      const sim = createSimulatedPhase3Supabase();
      const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
      const plan = planShortestValidWorkflow({
        intent,
        snapshot: staleSnapshot,
        actorRole: "manager",
      });

      // loadFreshSnapshot returns unaltered stale tasks even after assignment RPC claims success
      const res = await executeWorkflowPlan({
        supabase: sim.supabase,
        intent,
        plan,
        isAuthenticated: true,
        hasActiveProfile: true,
        actorRole: "manager",
        confirmed: true,
        confirmedPlanDigest: plan.planDigest,
        loadFreshSnapshot: async () => staleSnapshot,
      });

      assert.equal(res.status, "failed");
      assert.match(res.error ?? "", /VERIFICATION_FAILED/);
    },
  );
});

test("[SIMULATED RPC] Read-Only Path Error Handling & Server-Only Guard", async () => {
  const sim = createSimulatedPhase3Supabase({
    failOnRpc: (fn) =>
      fn === "record_workflow_step_result"
        ? "Simulated read-only telemetry persistence failure"
        : null,
  });
  const snapshot = sim.getCurrentSnapshot();
  const intent = parseObjectiveDeterministically(
    "Find overdue high-priority tasks across all projects.",
  );
  const plan = planShortestValidWorkflow({
    intent,
    snapshot,
    actorRole: "manager",
  });

  const res = await executeWorkflowPlan({
    supabase: sim.supabase,
    intent,
    plan,
    isAuthenticated: true,
    hasActiveProfile: true,
    actorRole: "manager",
    confirmed: true,
    confirmedPlanDigest: plan.planDigest,
    loadFreshSnapshot: async () => snapshot,
  });

  assert.equal(res.status, "failed");
  assert.equal(res.persistedToDatabase, true);
  assert.equal(res.partialExecution?.finalizationSucceeded, true);
  assert.match(res.error ?? "", /Simulated read-only telemetry/);

  // Verify server-only modules guard against client-component bundling
  const approvalSrc = fs.readFileSync(
    path.join(process.cwd(), "lib/intent/approval.ts"),
    "utf-8",
  );
  const executorSrc = fs.readFileSync(
    path.join(process.cwd(), "lib/intent/executor.ts"),
    "utf-8",
  );
  assert.ok(approvalSrc.includes('import "server-only"'));
  assert.ok(executorSrc.includes('import "server-only"'));
});

test("[MOCKED UNIT] Phase 4 Recovery: detects snapshot drift, material plan changes, and prepares safe replan", () => {
  const before = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: makeMembers(),
    referenceDate: REFERENCE_DATE,
  });

  // Elena becomes unavailable and WIE-105 is still unassigned
  const afterMembers = makeMembers().map((m) =>
    m.id === "22222222-2222-4222-8222-222222222202"
      ? { ...m, availability: "unavailable" as const }
      : m,
  );
  const after = buildWorkspaceSnapshot({
    projects: makeProjects(),
    tasks: makeTasks(),
    members: afterMembers,
    referenceDate: REFERENCE_DATE,
  });

  const drifts = diffWorkspaceSnapshots(before, after);
  assert.equal(drifts.length, 1);
  assert.match(drifts[0].summary, /Elena Rostova.*unavailable/);

  const intent = parseObjectiveDeterministically(PRIMARY_OBJECTIVE);
  const prevPlan = planShortestValidWorkflow({
    intent,
    snapshot: before,
    actorRole: "manager",
  });

  const replan = defaultPhase4RecoveryAdapter.prepareReplan({
    failureContext: {
      runId: "run-1",
      failedStepOrder: 3,
      actionId: "assign_task",
      errorMessage: "STALE_STATE: Developer availability changed",
      completedStepOrders: [1, 2],
      originalIntent: intent,
      actorRole: "manager",
    },
    freshSnapshot: after,
    previousPlan: prevPlan,
  });

  assert.equal(replan.supportedInCurrentPhase, true);
  assert.equal(replan.requiresUserConfirmation, true);
  assert.equal(replan.planComparison?.materiallyChanged, true);
  assert.ok((replan.planComparison?.changedTargets.length ?? 0) > 0);
  assert.deepEqual(
    compareWorkflowPlans(prevPlan, replan.nextPlan!),
    replan.planComparison,
  );
  assert.equal(compareWorkflowPlans(prevPlan, prevPlan).materiallyChanged, false);
  // Marcus Chen (2/4 -> 4/4) takes both unassigned tasks safely without assigning Elena
  assert.equal(
    replan.nextPlan?.plannedAssignments.every(
      (a) => a.targetAssigneeName === "Marcus Chen",
    ),
    true,
  );
});
