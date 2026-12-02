/**
 * ============================================================================
 * IntentFlow OS · Phase 2 & Phase 3 Security Integration & RLS Evaluation Suite
 * SpectoV SNH'26 (Problem ID: SNH-WD-05)
 * ============================================================================
 *
 * Executes live PostgreSQL / Supabase security assertions using real anon and
 * authenticated sessions (Manager, Member, Viewer) — never service_role bypass
 * and never weakening production least-privilege permissions.
 *
 * Credentials are read strictly from environment variables:
 *   EVAL_MANAGER_EMAIL / EVAL_MANAGER_PASSWORD
 *   EVAL_MEMBER_EMAIL  / EVAL_MEMBER_PASSWORD
 *   EVAL_VIEWER_EMAIL  / EVAL_VIEWER_PASSWORD
 *   (Optional) EVAL_NO_PROFILE_EMAIL / EVAL_NO_PROFILE_PASSWORD
 *
 * Tests without required credentials or requiring privileged fault injection
 * are reported explicitly as UNEXECUTED (never fabricated as PASSED).
 */

import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createWorkflowApproval } from "../../lib/intent/approval.ts";

export type TestStatus = "PASSED" | "FAILED" | "UNEXECUTED";

export type TestResult = {
  id: string;
  name: string;
  category: "RLS" | "TRANSACTION" | "AUDIT" | "AUTH";
  status: TestStatus;
  expectedOutcome: string;
  actualOutcome: string;
  details?: string;
};

export type SecurityEvaluationReport = {
  total: number;
  passed: number;
  failed: number;
  unexecuted: number;
  results: TestResult[];
};

type SessionContext = {
  client: SupabaseClient;
  userId: string;
  teamMemberId: string | null;
  role: string | null;
};

function isNetworkOrTransportError(
  err: { message?: string } | null | undefined,
): boolean {
  const msg = (err?.message ?? "").toLowerCase();
  return (
    msg.includes("fetch failed") ||
    msg.includes("enotfound") ||
    msg.includes("econnrefused") ||
    msg.includes("etimedout") ||
    msg.includes("network") ||
    msg.includes("abort") ||
    msg.includes("socket")
  );
}

async function checkSupabaseReachability(
  url: string,
  key: string,
): Promise<{ reachable: boolean; reason?: string }> {
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/`, {
      method: "GET",
      headers: {
        apikey: key,
      },
      signal: AbortSignal.timeout(5000),
    });
    return { reachable: res.status > 0 };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Network probe failed";
    return {
      reachable: false,
      reason: `Remote Supabase endpoint is unreachable (${msg}).`,
    };
  }
}

function makeAnonClient(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function signInSession(
  url: string,
  key: string,
  email: string | undefined,
  password: string | undefined,
  roleLabel: string,
): Promise<{ session?: SessionContext; skipReason?: string; error?: string }> {
  if (!email || !password) {
    return {
      skipReason: `Credentials not configured for ${roleLabel} session.`,
    };
  }

  const client = makeAnonClient(url, key);
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data.user) {
    return {
      error: `Authentication failed for ${roleLabel}: ${error?.message ?? "No user returned"}`,
    };
  }

  const { data: profile } = await client
    .from("profiles")
    .select("role, team_member_id")
    .eq("id", data.user.id)
    .maybeSingle();

  return {
    session: {
      client,
      userId: data.user.id,
      teamMemberId: profile?.team_member_id ?? null,
      role: profile?.role ?? null,
    },
  };
}

function unexecuted(
  id: string,
  name: string,
  category: TestResult["category"],
  expectedOutcome: string,
  reason: string,
): TestResult {
  return {
    id,
    name,
    category,
    status: "UNEXECUTED",
    expectedOutcome,
    actualOutcome: reason,
  };
}

function passed(
  id: string,
  name: string,
  category: TestResult["category"],
  expectedOutcome: string,
  actualOutcome: string,
): TestResult {
  return {
    id,
    name,
    category,
    status: "PASSED",
    expectedOutcome,
    actualOutcome,
  };
}

function failed(
  id: string,
  name: string,
  category: TestResult["category"],
  expectedOutcome: string,
  actualOutcome: string,
): TestResult {
  return {
    id,
    name,
    category,
    status: "FAILED",
    expectedOutcome,
    actualOutcome,
  };
}

function buildAllUnexecuted(reason: string): SecurityEvaluationReport {
  const unexecutedResults: TestResult[] = [
    unexecuted("SEC-01", "Manager Task Reassignment", "RLS", "Managers can reassign tasks within capacity.", reason),
    unexecuted("SEC-02", "Member Permitted Field Updates", "RLS", "Members can update status, description, and estimated_hours on own tasks.", reason),
    unexecuted("SEC-03", "Member Unauthorized Column Rejection", "RLS", "Trigger and grants block Member updates to Manager-only fields or other tasks.", reason),
    unexecuted("SEC-04", "Viewer Direct Mutation Rejection", "RLS", "Viewers are blocked from INSERT/UPDATE/DELETE and reassign_task.", reason),
    unexecuted("SEC-05", "Role Escalation Prohibited", "AUTH", "Authenticated users cannot modify profiles.role.", reason),
    unexecuted("SEC-06", "Unauthenticated Database Access Blocked", "AUTH", "Anon queries across application tables return 0 rows or error.", reason),
    unexecuted("SEC-07", "Direct Audit Forgery Blocked", "AUDIT", "log_audit_event RPC and direct audit_logs INSERT are rejected.", reason),
    unexecuted("SEC-08", "Audit Event Modification and Deletion Blocked", "AUDIT", "UPDATE and DELETE on audit_logs are rejected.", reason),
    unexecuted("SEC-09", "Assignment to Non-Available / Non-Assignable Developer Blocked", "TRANSACTION", "reassign_task rejects unavailable or non-assignable developers.", reason),
    unexecuted("SEC-10", "Assignment Beyond Maximum Capacity Blocked", "TRANSACTION", "reassign_task rejects assignment exceeding max_capacity.", reason),
    unexecuted("SEC-11", "Atomic Rollback on Audit Failure", "TRANSACTION", "Task update rolls back if audit insert fails.", reason),
    unexecuted("SEC-12", "Missing Profile Workspace Isolation", "RLS", "Accounts without profiles receive 0 rows.", reason),
    unexecuted("SEC-13", "Fail-Closed NULL Authorization Checks", "AUTH", "Unauthenticated RPC call fails closed.", reason),
    unexecuted("SEC-14", "Profile Identity & Link Immutability", "AUTH", "Authenticated users cannot modify team_member_id or email.", reason),
    unexecuted("SEC-15", "Direct Assignment & Timestamp Spoofing Prohibited", "TRANSACTION", "Direct UPDATE on tasks.assignee_id and tasks.updated_at is blocked.", reason),
    unexecuted("SEC-16", "Reopening Completed Task Capacity & Availability Enforcement", "TRANSACTION", "Reopening completed task enforces availability and capacity.", reason),
    unexecuted("SEC-17", "Least-Privilege Table DML Restrictions Enforced", "RLS", "Direct INSERT/DELETE on tasks and DML on projects/team_members are blocked.", reason),
    unexecuted("SEC-18", "Workflow Run & Step Mutations Restricted", "RLS", "Managers and members cannot directly write workflow_runs or workflow_steps.", reason),
    unexecuted("SEC-19", "Atomic Task Status Change Audit Logging", "AUDIT", "Updating task status records TASK_STATUS_UPDATED atomically with before/after diff.", reason),
    unexecuted("SEC-20", "Phase 3 Readiness & Approval Signature Enforcement", "AUTH", "check_phase3_migration_ready reports pgcrypto readiness and mandatory server approval signature enforcement.", reason),
    unexecuted("SEC-21", "Phase 3 Viewer Workflow Creation Blocked", "RLS", "Viewers are rejected by create_workflow_run RPC.", reason),
    unexecuted("SEC-22", "Phase 3 Mutating Workflow Signature & Gate Enforcement", "AUTH", "create_workflow_run rejects unconfirmed/unsigned mutating workflows.", reason),
    unexecuted("SEC-23", "Phase 3 Step Recorder Mutation Bypass Blocked", "TRANSACTION", "record_workflow_step_result rejects falsely marking a pending mutating step completed without mutating task state.", reason),
  ];

  return {
    total: unexecutedResults.length,
    passed: 0,
    failed: 0,
    unexecuted: unexecutedResults.length,
    results: unexecutedResults,
  };
}

export async function runSecurityEvaluation(): Promise<SecurityEvaluationReport> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return buildAllUnexecuted(
      "UNEXECUTED: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/ANON_KEY are not configured.",
    );
  }

  const probe = await checkSupabaseReachability(supabaseUrl, supabaseKey);
  if (!probe.reachable) {
    return buildAllUnexecuted(
      probe.reason ?? "Remote Supabase endpoint is unreachable.",
    );
  }

  const results: TestResult[] = [];
  const anonClient = makeAnonClient(supabaseUrl, supabaseKey);

  // Sign in configured evaluation accounts
  const [managerAuth, memberAuth, viewerAuth, noProfileAuth] = await Promise.all([
    signInSession(
      supabaseUrl,
      supabaseKey,
      process.env.EVAL_MANAGER_EMAIL,
      process.env.EVAL_MANAGER_PASSWORD,
      "EVAL_MANAGER",
    ),
    signInSession(
      supabaseUrl,
      supabaseKey,
      process.env.EVAL_MEMBER_EMAIL,
      process.env.EVAL_MEMBER_PASSWORD,
      "EVAL_MEMBER",
    ),
    signInSession(
      supabaseUrl,
      supabaseKey,
      process.env.EVAL_VIEWER_EMAIL,
      process.env.EVAL_VIEWER_PASSWORD,
      "EVAL_VIEWER",
    ),
    signInSession(
      supabaseUrl,
      supabaseKey,
      process.env.EVAL_NO_PROFILE_EMAIL,
      process.env.EVAL_NO_PROFILE_PASSWORD,
      "EVAL_NO_PROFILE",
    ),
  ]);

  const manager = managerAuth.session;
  const member = memberAuth.session;
  const viewer = viewerAuth.session;
  const noProfile = noProfileAuth.session;

  // --------------------------------------------------------------------------
  // SEC-06: Unauthenticated Database Access Blocked
  // --------------------------------------------------------------------------
  {
    const tables = [
      "profiles",
      "team_members",
      "team_members_with_workload",
      "projects",
      "tasks",
      "audit_logs",
      "workflow_runs",
      "workflow_steps",
    ];
    const leaks: string[] = [];
    const transportErrors: string[] = [];
    for (const table of tables) {
      const { data, error } = await anonClient.from(table).select("*").limit(1);
      if (error && isNetworkOrTransportError(error)) {
        transportErrors.push(`${table}: ${error.message}`);
      } else if (!error && Array.isArray(data) && data.length > 0) {
        leaks.push(`${table} returned ${data.length} row(s) to anon`);
      }
    }
    if (transportErrors.length > 0) {
      results.push(
        unexecuted(
          "SEC-06",
          "Unauthenticated Database Access Blocked",
          "AUTH",
          "Anonymous client requests return 0 rows or permission error across all tables.",
          `Network/transport error prevented verification: ${transportErrors[0]}`,
        ),
      );
    } else if (leaks.length === 0) {
      results.push(
        passed(
          "SEC-06",
          "Unauthenticated Database Access Blocked",
          "AUTH",
          "Anonymous client requests return 0 rows or permission error across all tables.",
          "Verified anon SELECT returned 0 rows or permission denied across all 8 tables/views.",
        ),
      );
    } else {
      results.push(
        failed(
          "SEC-06",
          "Unauthenticated Database Access Blocked",
          "AUTH",
          "Anonymous client requests return 0 rows or permission error across all tables.",
          `Data leak detected: ${leaks.join("; ")}`,
        ),
      );
    }
  }

  // --------------------------------------------------------------------------
  // SEC-13: Fail-Closed NULL Authorization Checks
  // --------------------------------------------------------------------------
  {
    const { error } = await anonClient.rpc("reassign_task", {
      p_task_id: "b1011010-0005-4000-8000-000000000105",
      p_new_assignee_id: null,
    });
    if (error && isNetworkOrTransportError(error)) {
      results.push(
        unexecuted(
          "SEC-13",
          "Fail-Closed NULL Authorization Checks",
          "AUTH",
          "Unauthenticated RPC invocation fails closed.",
          `Network/transport error prevented verification: ${error.message}`,
        ),
      );
    } else if (error) {
      results.push(
        passed(
          "SEC-13",
          "Fail-Closed NULL Authorization Checks",
          "AUTH",
          "Unauthenticated RPC invocation fails closed.",
          `Rejected with: ${error.message}`,
        ),
      );
    } else {
      results.push(
        failed(
          "SEC-13",
          "Fail-Closed NULL Authorization Checks",
          "AUTH",
          "Unauthenticated RPC invocation fails closed.",
          "Anon reassign_task RPC succeeded unexpectedly.",
        ),
      );
    }
  }

  // --------------------------------------------------------------------------
  // SEC-12: Missing Profile Workspace Isolation
  // --------------------------------------------------------------------------
  if (!noProfile) {
    results.push(
      unexecuted(
        "SEC-12",
        "Missing Profile Workspace Isolation",
        "RLS",
        "Authenticated accounts without public.profiles row receive 0 rows.",
        noProfileAuth.error ??
          noProfileAuth.skipReason ??
          "EVAL_NO_PROFILE_EMAIL/PASSWORD not configured.",
      ),
    );
  } else {
    const tables = ["projects", "tasks", "team_members", "audit_logs"];
    const leaks: string[] = [];
    for (const table of tables) {
      const { data, error } = await noProfile.client.from(table).select("id").limit(1);
      if (!error && Array.isArray(data) && data.length > 0) {
        leaks.push(`${table} returned rows without profile`);
      }
    }
    if (leaks.length === 0) {
      results.push(
        passed(
          "SEC-12",
          "Missing Profile Workspace Isolation",
          "RLS",
          "Authenticated accounts without public.profiles row receive 0 rows.",
          "Verified 0 rows returned across workspace tables for profile-less user.",
        ),
      );
    } else {
      results.push(
        failed(
          "SEC-12",
          "Missing Profile Workspace Isolation",
          "RLS",
          "Authenticated accounts without public.profiles row receive 0 rows.",
          leaks.join("; "),
        ),
      );
    }
  }

  // --------------------------------------------------------------------------
  // Manager-session tests (least-privilege compatible; reversible fixtures)
  // --------------------------------------------------------------------------
  if (!manager) {
    const reason =
      managerAuth.error ??
      managerAuth.skipReason ??
      "EVAL_MANAGER_EMAIL/PASSWORD not configured.";
    for (const [id, name, cat, exp] of [
      ["SEC-01", "Manager Task Reassignment", "RLS", "Managers can reassign tasks within capacity."],
      ["SEC-07", "Direct Audit Forgery Blocked", "AUDIT", "log_audit_event RPC and direct audit_logs INSERT rejected."],
      ["SEC-08", "Audit Event Modification and Deletion Blocked", "AUDIT", "UPDATE and DELETE on audit_logs rejected."],
      ["SEC-09", "Assignment to Non-Available / Non-Assignable Developer Blocked", "TRANSACTION", "reassign_task rejects unavailable/non-assignable developers."],
      ["SEC-10", "Assignment Beyond Maximum Capacity Blocked", "TRANSACTION", "reassign_task rejects capacity overflow."],
      ["SEC-15", "Direct Assignment & Timestamp Spoofing Prohibited", "TRANSACTION", "Direct UPDATE on tasks.assignee_id and tasks.updated_at blocked."],
      ["SEC-16", "Reopening Completed Task Capacity & Availability Enforcement", "TRANSACTION", "Reopening completed task enforces availability and capacity."],
      ["SEC-17", "Least-Privilege Table DML Restrictions Enforced", "RLS", "Direct INSERT/DELETE on tasks and DML on projects/team_members blocked."],
      ["SEC-18", "Workflow Run & Step Mutations Restricted", "RLS", "Direct writes to workflow_runs/workflow_steps rejected."],
      ["SEC-19", "Atomic Task Status Change Audit Logging", "AUDIT", "Task status update records TASK_STATUS_UPDATED atomically."],
    ] as const) {
      results.push(unexecuted(id, name, cat, exp, reason));
    }
  } else {
    const { data: members } = await manager.client
      .from("team_members_with_workload")
      .select("id, name, availability, max_capacity, current_workload, is_assignable");
    const { data: allTasks } = await manager.client
      .from("tasks")
      .select("id, identifier, status, assignee_id, project_id")
      .order("identifier", { ascending: true });

    const activeTasks = allTasks ?? [];
    const unassignedActiveTasks = activeTasks.filter(
      (t) => t.assignee_id === null && t.status !== "completed",
    );
    const availableEligible = (members ?? []).find(
      (m) =>
        m.availability === "available" &&
        m.is_assignable === true &&
        (m.current_workload ?? 0) < m.max_capacity,
    );
    const unavailableMember = (members ?? []).find(
      (m) => m.availability === "unavailable",
    );
    const nonAssignableMember = (members ?? []).find(
      (m) => m.is_assignable === false,
    );

    // SEC-01: Manager Task Reassignment (reversible on existing unassigned task)
    if (unassignedActiveTasks.length === 0 || !availableEligible) {
      results.push(
        unexecuted(
          "SEC-01",
          "Manager Task Reassignment",
          "RLS",
          "Managers can reassign tasks within capacity.",
          `Missing fixture without altering assigned tasks: found ${unassignedActiveTasks.length} unassigned active task(s) and ${availableEligible ? "1+" : "0"} available developer(s) with remaining capacity.`,
        ),
      );
    } else {
      const targetTask = unassignedActiveTasks[0];
      try {
        const { error: rpcError } = await manager.client.rpc("reassign_task", {
          p_task_id: targetTask.id,
          p_new_assignee_id: availableEligible.id,
        });
        const { data: updated } = await manager.client
          .from("tasks")
          .select("assignee_id")
          .eq("id", targetTask.id)
          .single();
        const { data: auditRows } = await manager.client
          .from("audit_logs")
          .select("id, action_type, payload_diff")
          .eq("target_id", targetTask.identifier)
          .eq("action_type", "TASK_REASSIGNED")
          .order("timestamp", { ascending: false })
          .limit(1);

        const diff = (auditRows?.[0]?.payload_diff ?? {}) as Record<string, unknown>;
        if (
          !rpcError &&
          updated?.assignee_id === availableEligible.id &&
          auditRows?.length === 1 &&
          diff.new_assignee_id === availableEligible.id
        ) {
          results.push(
            passed(
              "SEC-01",
              "Manager Task Reassignment",
              "RLS",
              "Managers can reassign tasks within capacity.",
              `Reassigned ${targetTask.identifier} to ${availableEligible.name}, verified TASK_REASSIGNED audit diff, and restored original state.`,
            ),
          );
        } else {
          results.push(
            failed(
              "SEC-01",
              "Manager Task Reassignment",
              "RLS",
              "Managers can reassign tasks within capacity.",
              rpcError?.message ?? "Task assignee or audit log verification failed.",
            ),
          );
        }
      } finally {
        await manager.client.rpc("reassign_task", {
          p_task_id: targetTask.id,
          p_new_assignee_id: targetTask.assignee_id,
        });
      }
    }

    // SEC-09: Assignment to Non-Available / Non-Assignable Developer Blocked
    {
      const probeTask = unassignedActiveTasks[0] ?? activeTasks[0];
      if (!probeTask || (!unavailableMember && !nonAssignableMember)) {
        results.push(
          unexecuted(
            "SEC-09",
            "Assignment to Non-Available / Non-Assignable Developer Blocked",
            "TRANSACTION",
            "reassign_task rejects unavailable and non-assignable developers.",
            "Missing task or unavailable/non-assignable member fixture.",
          ),
        );
      } else {
        const failures: string[] = [];
        if (unavailableMember) {
          const { error } = await manager.client.rpc("reassign_task", {
            p_task_id: probeTask.id,
            p_new_assignee_id: unavailableMember.id,
          });
          if (!error || !error.message.toLowerCase().includes("not available")) {
            failures.push(
              `Unavailable assignment not blocked: ${error?.message ?? "succeeded"}`,
            );
          }
        }
        if (nonAssignableMember) {
          const { error } = await manager.client.rpc("reassign_task", {
            p_task_id: probeTask.id,
            p_new_assignee_id: nonAssignableMember.id,
          });
          if (!error || !error.message.toLowerCase().includes("not eligible")) {
            failures.push(
              `Non-assignable assignment not blocked: ${error?.message ?? "succeeded"}`,
            );
          }
        }
        if (failures.length === 0) {
          results.push(
            passed(
              "SEC-09",
              "Assignment to Non-Available / Non-Assignable Developer Blocked",
              "TRANSACTION",
              "reassign_task rejects unavailable and non-assignable developers.",
              "Verified reassign_task rejected both unavailable and non-assignable developer fixtures.",
            ),
          );
        } else {
          results.push(
            failed(
              "SEC-09",
              "Assignment to Non-Available / Non-Assignable Developer Blocked",
              "TRANSACTION",
              "reassign_task rejects unavailable and non-assignable developers.",
              failures.join("; "),
            ),
          );
        }
      }
    }

    // SEC-10 & SEC-16: Capacity Overflow & Reopening Completed Task Enforcement
    {
      const { data: freshMembers } = await manager.client
        .from("team_members_with_workload")
        .select("id, name, availability, max_capacity, current_workload, is_assignable");

      const targetDev = (freshMembers ?? []).find(
        (m) => m.availability === "available" && m.is_assignable === true,
      );
      const completedForDev = targetDev
        ? activeTasks.find(
            (t) => t.status === "completed" && t.assignee_id === targetDev.id,
          )
        : undefined;
      const completedNonAvail = activeTasks.find((t) => {
        if (t.status !== "completed" || !t.assignee_id) return false;
        const owner = (freshMembers ?? []).find((m) => m.id === t.assignee_id);
        return owner && owner.availability !== "available";
      });

      if (!targetDev) {
        results.push(
          unexecuted("SEC-10", "Assignment Beyond Maximum Capacity Blocked", "TRANSACTION", "reassign_task rejects assignment exceeding max_capacity.", "No available assignable developer found."),
          unexecuted("SEC-16", "Reopening Completed Task Capacity & Availability Enforcement", "TRANSACTION", "Reopening completed task enforces availability and capacity.", "No available assignable developer found."),
        );
      } else {
        const slotsToFill = Math.max(
          0,
          targetDev.max_capacity - (targetDev.current_workload ?? 0),
        );
        const reassignPool = activeTasks.filter(
          (t) => t.status !== "completed" && t.assignee_id === null,
        );

        if (reassignPool.length < slotsToFill + 1) {
          results.push(
            unexecuted(
              "SEC-10",
              "Assignment Beyond Maximum Capacity Blocked",
              "TRANSACTION",
              "reassign_task rejects assignment exceeding max_capacity.",
              `Need ${slotsToFill + 1} unassigned active tasks to test overflow cleanly without altering assigned tasks; found ${reassignPool.length}.`,
            ),
          );
          if (completedNonAvail) {
            const { error: reopenNonAvailErr } = await manager.client
              .from("tasks")
              .update({ status: "in_progress" })
              .eq("id", completedNonAvail.id);
            if (reopenNonAvailErr) {
              results.push(
                passed(
                  "SEC-16",
                  "Reopening Completed Task Capacity & Availability Enforcement",
                  "TRANSACTION",
                  "Reopening completed task enforces availability and capacity.",
                  `Rejected reopening for non-available assignee: ${reopenNonAvailErr.message}`,
                ),
              );
            } else {
              await manager.client
                .from("tasks")
                .update({ status: "completed" })
                .eq("id", completedNonAvail.id);
              results.push(
                failed(
                  "SEC-16",
                  "Reopening Completed Task Capacity & Availability Enforcement",
                  "TRANSACTION",
                  "Reopening completed task enforces availability and capacity.",
                  "Reopening completed task for non-available assignee succeeded unexpectedly.",
                ),
              );
            }
          } else {
            results.push(
              unexecuted(
                "SEC-16",
                "Reopening Completed Task Capacity & Availability Enforcement",
                "TRANSACTION",
                "Reopening completed task enforces availability and capacity.",
                "Insufficient unassigned active tasks to saturate capacity cleanly and no completed task with non-available assignee found.",
              ),
            );
          }
        } else {
          const tempAssigned: Array<{ id: string; originalAssignee: string | null }> = [];
          try {
            for (let i = 0; i < slotsToFill; i++) {
              const t = reassignPool[i];
              const { error: fillErr } = await manager.client.rpc("reassign_task", {
                p_task_id: t.id,
                p_new_assignee_id: targetDev.id,
              });
              if (fillErr) {
                throw new Error(`Failed filling capacity slot: ${fillErr.message}`);
              }
              tempAssigned.push({ id: t.id, originalAssignee: t.assignee_id });
            }

            const overflowTask = reassignPool[slotsToFill];
            const { error: capErr } = await manager.client.rpc("reassign_task", {
              p_task_id: overflowTask.id,
              p_new_assignee_id: targetDev.id,
            });
            if (capErr && capErr.message.toLowerCase().includes("maximum capacity")) {
              results.push(
                passed(
                  "SEC-10",
                  "Assignment Beyond Maximum Capacity Blocked",
                  "TRANSACTION",
                  "reassign_task rejects assignment exceeding max_capacity.",
                  `Rejected as expected: ${capErr.message}`,
                ),
              );
            } else {
              results.push(
                failed(
                  "SEC-10",
                  "Assignment Beyond Maximum Capacity Blocked",
                  "TRANSACTION",
                  "reassign_task rejects assignment exceeding max_capacity.",
                  capErr?.message ?? "Capacity overflow assignment succeeded unexpectedly.",
                ),
              );
            }

            // SEC-16: attempt reopening completed task while developer is at max capacity
            const reopenErrors: string[] = [];
            if (completedForDev) {
              const { error: reopenErr } = await manager.client
                .from("tasks")
                .update({ status: "in_progress" })
                .eq("id", completedForDev.id);
              if (!reopenErr || !reopenErr.message.toLowerCase().includes("maximum capacity")) {
                if (!reopenErr) {
                  await manager.client
                    .from("tasks")
                    .update({ status: "completed" })
                    .eq("id", completedForDev.id);
                }
                reopenErrors.push(
                  `At-capacity reopen not blocked: ${reopenErr?.message ?? "succeeded"}`,
                );
              }
            }
            if (completedNonAvail) {
              const { error: reopenNonAvailErr } = await manager.client
                .from("tasks")
                .update({ status: "in_progress" })
                .eq("id", completedNonAvail.id);
              if (!reopenNonAvailErr) {
                await manager.client
                  .from("tasks")
                  .update({ status: "completed" })
                  .eq("id", completedNonAvail.id);
                reopenErrors.push("Non-available reopen succeeded unexpectedly");
              }
            }

            if (!completedForDev && !completedNonAvail) {
              results.push(
                unexecuted(
                  "SEC-16",
                  "Reopening Completed Task Capacity & Availability Enforcement",
                  "TRANSACTION",
                  "Reopening completed task enforces availability and capacity.",
                  "No completed task fixture found for test.",
                ),
              );
            } else if (reopenErrors.length === 0) {
              results.push(
                passed(
                  "SEC-16",
                  "Reopening Completed Task Capacity & Availability Enforcement",
                  "TRANSACTION",
                  "Reopening completed task enforces availability and capacity.",
                  "Verified reopening completed tasks failed closed on capacity and non-available fixtures.",
                ),
              );
            } else {
              results.push(
                failed(
                  "SEC-16",
                  "Reopening Completed Task Capacity & Availability Enforcement",
                  "TRANSACTION",
                  "Reopening completed task enforces availability and capacity.",
                  reopenErrors.join("; "),
                ),
              );
            }
          } finally {
            for (const item of tempAssigned) {
              await manager.client.rpc("reassign_task", {
                p_task_id: item.id,
                p_new_assignee_id: item.originalAssignee,
              });
            }
          }
        }
      }
    }

    // SEC-15: Direct Task Assignment Bypass & Client updated_at Spoofing Prohibited
    {
      const sampleTask = activeTasks[0];
      if (!sampleTask || !availableEligible) {
        results.push(
          unexecuted(
            "SEC-15",
            "Direct Assignment & Timestamp Spoofing Prohibited",
            "TRANSACTION",
            "Direct UPDATE on tasks.assignee_id and tasks.updated_at is blocked.",
            "Missing sample task or eligible developer.",
          ),
        );
      } else {
        const { error: assignErr } = await manager.client
          .from("tasks")
          .update({ assignee_id: availableEligible.id })
          .eq("id", sampleTask.id);
        const { error: tsErr } = await manager.client
          .from("tasks")
          .update({ updated_at: "2020-01-01T00:00:00.000Z" })
          .eq("id", sampleTask.id);

        if (assignErr && tsErr) {
          results.push(
            passed(
              "SEC-15",
              "Direct Assignment & Timestamp Spoofing Prohibited",
              "TRANSACTION",
              "Direct UPDATE on tasks.assignee_id and tasks.updated_at is blocked.",
              `Blocked: assignee_id (${assignErr.message}); updated_at (${tsErr.message}).`,
            ),
          );
        } else {
          results.push(
            failed(
              "SEC-15",
              "Direct Assignment & Timestamp Spoofing Prohibited",
              "TRANSACTION",
              "Direct UPDATE on tasks.assignee_id and tasks.updated_at is blocked.",
              `assignErr=${assignErr?.message ?? "NONE"}, tsErr=${tsErr?.message ?? "NONE"}`,
            ),
          );
        }
      }
    }

    // SEC-17: Least-Privilege Table DML Restrictions Enforced
    {
      const sampleTask = activeTasks[0];
      const firstProjectId = sampleTask?.project_id ?? "a1111111-1111-4111-8111-111111111111";
      const failures: string[] = [];

      const { error: insErr } = await manager.client.from("tasks").insert({
        identifier: `SEC-LP-${Date.now().toString().slice(-5)}`,
        title: "Should fail under least privilege",
        description: "No INSERT grant",
        project_id: firstProjectId,
        priority: "low",
        status: "todo",
        due_date: "2026-12-25",
        estimated_hours: 1,
      });
      if (!insErr) failures.push("Manager inserted task despite revoked INSERT grant");

      if (sampleTask) {
        const { error: delErr } = await manager.client
          .from("tasks")
          .delete()
          .eq("id", sampleTask.id);
        if (!delErr) failures.push("Manager deleted task despite revoked DELETE grant");
      }

      const { error: projErr } = await manager.client
        .from("projects")
        .update({ name: "Unauthorized Project Rename" })
        .eq("id", firstProjectId);
      if (!projErr) failures.push("Manager updated projects despite SELECT-only grant");

      if (members && members[0]) {
        const { error: teamErr } = await manager.client
          .from("team_members")
          .update({ max_capacity: 99 })
          .eq("id", members[0].id);
        if (!teamErr) failures.push("Manager updated team_members despite SELECT-only grant");
      }

      if (failures.length === 0) {
        results.push(
          passed(
            "SEC-17",
            "Least-Privilege Table DML Restrictions Enforced",
            "RLS",
            "Direct INSERT/DELETE on tasks and DML on projects/team_members are rejected for authenticated clients.",
            "Verified PostgreSQL rejected tasks INSERT/DELETE and projects/team_members UPDATE under least-privilege grants.",
          ),
        );
      } else {
        results.push(
          failed(
            "SEC-17",
            "Least-Privilege Table DML Restrictions Enforced",
            "RLS",
            "Direct INSERT/DELETE on tasks and DML on projects/team_members are rejected for authenticated clients.",
            failures.join("; "),
          ),
        );
      }
    }

    // SEC-19: Atomic Task Status Change Audit Logging (reversible status toggle)
    {
      const targetTask =
        unassignedActiveTasks[0] ??
        activeTasks.find((t) => t.status !== "completed");
      if (!targetTask) {
        results.push(
          unexecuted(
            "SEC-19",
            "Atomic Task Status Change Audit Logging",
            "AUDIT",
            "Updating task status records TASK_STATUS_UPDATED atomically.",
            "No active task found for reversible status test.",
          ),
        );
      } else {
        const originalStatus = targetTask.status as string;
        const nextStatus = originalStatus === "todo" ? "in_progress" : "todo";
        try {
          const { error: updErr } = await manager.client
            .from("tasks")
            .update({ status: nextStatus })
            .eq("id", targetTask.id);
          const { data: auditRows } = await manager.client
            .from("audit_logs")
            .select("action_type, payload_diff, actor_id")
            .eq("target_id", targetTask.identifier)
            .eq("action_type", "TASK_STATUS_UPDATED")
            .order("timestamp", { ascending: false })
            .limit(1);

          const diff = (auditRows?.[0]?.payload_diff ?? {}) as Record<string, unknown>;
          if (
            !updErr &&
            auditRows?.length === 1 &&
            diff.previous_status === originalStatus &&
            diff.new_status === nextStatus &&
            auditRows[0].actor_id === manager.userId
          ) {
            results.push(
              passed(
                "SEC-19",
                "Atomic Task Status Change Audit Logging",
                "AUDIT",
                "Updating task status records TASK_STATUS_UPDATED atomically with before/after diff.",
                `Verified TASK_STATUS_UPDATED audit entry for ${targetTask.identifier} (${originalStatus} -> ${nextStatus}) and restored status.`,
              ),
            );
          } else {
            results.push(
              failed(
                "SEC-19",
                "Atomic Task Status Change Audit Logging",
                "AUDIT",
                "Updating task status records TASK_STATUS_UPDATED atomically with before/after diff.",
                updErr?.message ?? "Matching TASK_STATUS_UPDATED audit row not found.",
              ),
            );
          }
        } finally {
          await manager.client
            .from("tasks")
            .update({ status: originalStatus })
            .eq("id", targetTask.id);
        }
      }
    }

    // SEC-07: Direct Audit Forgery Blocked
    {
      const { error: rpcErr } = await manager.client.rpc("log_audit_event", {
        p_action_type: "FORGED_EVENT",
        p_target_type: "task",
        p_target_id: "WIE-101",
        p_payload_diff: {},
        p_outcome_status: "SUCCESS",
      });
      const { error: insertErr } = await manager.client.from("audit_logs").insert({
        action_type: "FORGED_DIRECT",
        target_type: "task",
        target_id: "WIE-101",
        payload_diff: {},
        outcome_status: "SUCCESS",
      });

      if (rpcErr && insertErr) {
        results.push(
          passed(
            "SEC-07",
            "Direct Audit Forgery Blocked",
            "AUDIT",
            "log_audit_event RPC and direct audit_logs INSERT are rejected.",
            `RPC blocked (${rpcErr.message}); direct INSERT blocked (${insertErr.message}).`,
          ),
        );
      } else {
        results.push(
          failed(
            "SEC-07",
            "Direct Audit Forgery Blocked",
            "AUDIT",
            "log_audit_event RPC and direct audit_logs INSERT are rejected.",
            `rpcErr=${rpcErr?.message ?? "NONE"}, insertErr=${insertErr?.message ?? "NONE"}`,
          ),
        );
      }
    }

    // SEC-08: Audit Event Modification and Deletion Blocked
    {
      const { data: sampleLog } = await manager.client
        .from("audit_logs")
        .select("id")
        .limit(1)
        .maybeSingle();

      const targetId = sampleLog?.id ?? "00000000-0000-0000-0000-000000000000";
      const { data: updData, error: updErr } = await manager.client
        .from("audit_logs")
        .update({ outcome_status: "TAMPERED" })
        .eq("id", targetId)
        .select("id");
      const { data: delData, error: delErr } = await manager.client
        .from("audit_logs")
        .delete()
        .eq("id", targetId)
        .select("id");

      const updateBlocked = Boolean(updErr) || !updData || updData.length === 0;
      const deleteBlocked = Boolean(delErr) || !delData || delData.length === 0;

      if (updateBlocked && deleteBlocked) {
        results.push(
          passed(
            "SEC-08",
            "Audit Event Modification and Deletion Blocked",
            "AUDIT",
            "UPDATE and DELETE on audit_logs are completely rejected.",
            `UPDATE blocked (${updErr?.message ?? "0 rows"}); DELETE blocked (${delErr?.message ?? "0 rows"}).`,
          ),
        );
      } else {
        results.push(
          failed(
            "SEC-08",
            "Audit Event Modification and Deletion Blocked",
            "AUDIT",
            "UPDATE and DELETE on audit_logs are completely rejected.",
            "Audit log UPDATE or DELETE modified rows unexpectedly.",
          ),
        );
      }
    }

    // SEC-18: Workflow Run & Step Mutations Restricted
    {
      const { error: runInsertErr } = await manager.client
        .from("workflow_runs")
        .insert({ objective: "Unauthorized direct workflow insert" });
      const { error: stepInsertErr } = await manager.client
        .from("workflow_steps")
        .insert({
          run_id: "00000000-0000-0000-0000-000000000000",
          step_order: 1,
          action_name: "forged_step",
        });

      if (runInsertErr && stepInsertErr) {
        results.push(
          passed(
            "SEC-18",
            "Workflow Run & Step Mutations Restricted",
            "RLS",
            "Managers and members cannot directly INSERT/UPDATE/DELETE workflow_runs or workflow_steps.",
            `Direct inserts blocked: workflow_runs (${runInsertErr.message}); workflow_steps (${stepInsertErr.message}).`,
          ),
        );
      } else {
        results.push(
          failed(
            "SEC-18",
            "Workflow Run & Step Mutations Restricted",
            "RLS",
            "Managers and members cannot directly INSERT/UPDATE/DELETE workflow_runs or workflow_steps.",
            `runInsertErr=${runInsertErr?.message ?? "NONE"}, stepInsertErr=${stepInsertErr?.message ?? "NONE"}`,
          ),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // Member-session tests (SEC-02, SEC-03, SEC-05, SEC-14)
  // --------------------------------------------------------------------------
  if (!member) {
    const reason =
      memberAuth.error ??
      memberAuth.skipReason ??
      "EVAL_MEMBER_EMAIL/PASSWORD not configured.";
    results.push(
      unexecuted("SEC-02", "Member Permitted Field Updates", "RLS", "Members can update permitted fields on own tasks.", reason),
      unexecuted("SEC-03", "Member Unauthorized Column Rejection", "RLS", "Trigger and grants block Member updates to Manager-only fields or other tasks.", reason),
      unexecuted("SEC-05", "Role Escalation Prohibited", "AUTH", "Authenticated users cannot modify profiles.role.", reason),
      unexecuted("SEC-14", "Profile Identity & Link Immutability", "AUTH", "Authenticated users cannot modify team_member_id or email.", reason),
    );
  } else {
    if (!member.teamMemberId) {
      const reason = "Member evaluation profile has null team_member_id.";
      results.push(
        unexecuted("SEC-02", "Member Permitted Field Updates", "RLS", "Members can update permitted fields on own tasks.", reason),
        unexecuted("SEC-03", "Member Unauthorized Column Rejection", "RLS", "Trigger and grants block Member updates to Manager-only fields or other tasks.", reason),
      );
    } else {
      const { data: ownTask } = await member.client
        .from("tasks")
        .select("id, description, estimated_hours")
        .eq("assignee_id", member.teamMemberId)
        .limit(1)
        .maybeSingle();

      const { data: otherTask } = await member.client
        .from("tasks")
        .select("id")
        .neq("assignee_id", member.teamMemberId)
        .limit(1)
        .maybeSingle();

      if (!ownTask) {
        results.push(
          unexecuted("SEC-02", "Member Permitted Field Updates", "RLS", "Members can update permitted fields on own tasks.", "No existing task assigned to EVAL_MEMBER team_member_id."),
          unexecuted("SEC-03", "Member Unauthorized Column Rejection", "RLS", "Trigger and grants block Member updates to Manager-only fields or other tasks.", "No existing task assigned to EVAL_MEMBER team_member_id."),
        );
      } else {
        // SEC-02: Reversible description update on own task
        const originalDescription = ownTask.description as string;
        const markerDesc = `${originalDescription} [sec-eval]`;
        try {
          const { data: updOwn, error: updOwnErr } = await member.client
            .from("tasks")
            .update({ description: markerDesc })
            .eq("id", ownTask.id)
            .select("id, description")
            .single();

          if (!updOwnErr && updOwn?.description === markerDesc) {
            results.push(
              passed(
                "SEC-02",
                "Member Permitted Field Updates",
                "RLS",
                "Members can update permitted fields on their own assigned tasks.",
                "Updated description on own assigned task and restored original value.",
              ),
            );
          } else {
            results.push(
              failed(
                "SEC-02",
                "Member Permitted Field Updates",
                "RLS",
                "Members can update permitted fields on their own assigned tasks.",
                updOwnErr?.message ?? "Permitted description update did not persist.",
              ),
            );
          }
        } finally {
          await member.client
            .from("tasks")
            .update({ description: originalDescription })
            .eq("id", ownTask.id);
        }

        // SEC-03: Direct API updates to ALL Manager-only fields & other tasks & reassign_task RPC
        const failures: string[] = [];
        const managerOnlyUpdates: Array<[string, Record<string, unknown>]> = [
          ["title", { title: "Unauthorized Title Override" }],
          ["priority", { priority: "urgent" }],
          ["due_date", { due_date: "2027-01-01" }],
          ["project_id", { project_id: "a1111111-1111-4111-8111-111111111111" }],
          ["identifier", { identifier: "HACK-999" }],
          ["assignee_id", { assignee_id: member.teamMemberId }],
          ["updated_at", { updated_at: "2020-01-01T00:00:00.000Z" }],
        ];

        for (const [col, patch] of managerOnlyUpdates) {
          const { error: colErr } = await member.client
            .from("tasks")
            .update(patch)
            .eq("id", ownTask.id);
          if (!colErr) {
            failures.push(`Member updated Manager-only column ${col} on own task`);
          }
        }

        const { error: memberRpcErr } = await member.client.rpc("reassign_task", {
          p_task_id: ownTask.id,
          p_new_assignee_id: member.teamMemberId,
        });
        if (!memberRpcErr) failures.push("Member invoked reassign_task RPC");

        if (otherTask) {
          const { data: otherUpd, error: otherErr } = await member.client
            .from("tasks")
            .update({ description: "Unauthorized cross-member edit" })
            .eq("id", otherTask.id)
            .select("id");
          if (!otherErr && otherUpd && otherUpd.length > 0) {
            failures.push("Member updated another member's task");
          }
        }

        if (failures.length === 0) {
          results.push(
            passed(
              "SEC-03",
              "Member Unauthorized Column Rejection",
              "RLS",
              "Trigger and grants block Member updates to Manager-only fields, other tasks, and reassign_task RPC.",
              "Verified direct Supabase API rejections for title, priority, due_date, project_id, identifier, assignee_id, updated_at, reassign_task RPC, and cross-member updates.",
            ),
          );
        } else {
          results.push(
            failed(
              "SEC-03",
              "Member Unauthorized Column Rejection",
              "RLS",
              "Trigger and grants block Member updates to Manager-only fields, other tasks, and reassign_task RPC.",
              failures.join("; "),
            ),
          );
        }
      }
    }

    // SEC-05: Role Escalation Prohibited
    {
      const { error: roleErr } = await member.client
        .from("profiles")
        .update({ role: "manager" })
        .eq("id", member.userId);
      if (roleErr) {
        results.push(
          passed(
            "SEC-05",
            "Role Escalation Prohibited",
            "AUTH",
            "Direct UPDATE on profiles.role is rejected.",
            `Blocked as expected: ${roleErr.message}`,
          ),
        );
      } else {
        results.push(
          failed(
            "SEC-05",
            "Role Escalation Prohibited",
            "AUTH",
            "Direct UPDATE on profiles.role is rejected.",
            "Member role escalation update succeeded unexpectedly.",
          ),
        );
      }
    }

    // SEC-14: Profile Identity & Link Immutability
    {
      const { error: linkErr } = await member.client
        .from("profiles")
        .update({ team_member_id: "11111111-1111-4111-a111-111111111111" })
        .eq("id", member.userId);
      const { error: emailErr } = await member.client
        .from("profiles")
        .update({ email: "spoofed@spectov.internal" })
        .eq("id", member.userId);

      if (linkErr && emailErr) {
        results.push(
          passed(
            "SEC-14",
            "Profile Identity & Link Immutability",
            "AUTH",
            "Authenticated users cannot modify team_member_id or email on profiles.",
            `Blocked: team_member_id (${linkErr.message}); email (${emailErr.message}).`,
          ),
        );
      } else {
        results.push(
          failed(
            "SEC-14",
            "Profile Identity & Link Immutability",
            "AUTH",
            "Authenticated users cannot modify team_member_id or email on profiles.",
            `linkErr=${linkErr?.message ?? "NONE"}, emailErr=${emailErr?.message ?? "NONE"}`,
          ),
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // SEC-04: Viewer Direct Mutation Rejection
  // --------------------------------------------------------------------------
  if (!viewer) {
    results.push(
      unexecuted(
        "SEC-04",
        "Viewer Direct Mutation Rejection",
        "RLS",
        "Viewers are blocked from INSERT/UPDATE/DELETE and reassign_task.",
        viewerAuth.error ??
          viewerAuth.skipReason ??
          "EVAL_VIEWER_EMAIL/PASSWORD not configured.",
      ),
    );
  } else {
    const violations: string[] = [];
    const { data: sampleTask } = await viewer.client
      .from("tasks")
      .select("id")
      .limit(1)
      .maybeSingle();

    const { error: insErr } = await viewer.client.from("tasks").insert({
      identifier: `SEC-V-${Date.now().toString().slice(-5)}`,
      title: "Viewer forged task",
      description: "Should fail",
      project_id: "a1111111-1111-4111-8111-111111111111",
      priority: "low",
      status: "todo",
      due_date: "2026-12-25",
      estimated_hours: 1,
    });
    if (!insErr) violations.push("Viewer inserted task");

    if (sampleTask) {
      const { data: updData, error: updErr } = await viewer.client
        .from("tasks")
        .update({ status: "completed" })
        .eq("id", sampleTask.id)
        .select("id");
      if (!updErr && updData && updData.length > 0) {
        violations.push("Viewer updated task");
      }

      const { data: delData, error: delErr } = await viewer.client
        .from("tasks")
        .delete()
        .eq("id", sampleTask.id)
        .select("id");
      if (!delErr && delData && delData.length > 0) {
        violations.push("Viewer deleted task");
      }

      const { error: rpcErr } = await viewer.client.rpc("reassign_task", {
        p_task_id: sampleTask.id,
        p_new_assignee_id: null,
      });
      if (!rpcErr) violations.push("Viewer executed reassign_task RPC");
    }

    if (violations.length === 0) {
      results.push(
        passed(
          "SEC-04",
          "Viewer Direct Mutation Rejection",
          "RLS",
          "Viewers are blocked from INSERT, UPDATE, DELETE, and reassign_task RPC.",
          "Verified all Viewer write and RPC attempts were rejected.",
        ),
      );
    } else {
      results.push(
        failed(
          "SEC-04",
          "Viewer Direct Mutation Rejection",
          "RLS",
          "Viewers are blocked from INSERT, UPDATE, DELETE, and reassign_task RPC.",
          violations.join("; "),
        ),
      );
    }
  }

  // --------------------------------------------------------------------------
  // SEC-20 .. SEC-23: Phase 3 Live Authenticated Workflow RPC Evaluation
  // --------------------------------------------------------------------------
  if (!manager) {
    const reason =
      managerAuth.error ??
      managerAuth.skipReason ??
      "EVAL_MANAGER_EMAIL/PASSWORD not configured.";
    results.push(
      unexecuted("SEC-20", "Phase 3 Readiness & Approval Signature Enforcement", "AUTH", "check_phase3_migration_ready reports pgcrypto readiness and mandatory server approval signature enforcement.", reason),
      unexecuted("SEC-22", "Phase 3 Mutating Workflow Signature & Gate Enforcement", "AUTH", "create_workflow_run rejects unconfirmed/unsigned mutating workflows.", reason),
      unexecuted("SEC-23", "Phase 3 Step Recorder Mutation Bypass Blocked", "TRANSACTION", "record_workflow_step_result rejects falsely marking a pending mutating step completed without mutating task state.", reason),
    );
  } else {
    const { data: readyData, error: readyErr } = await manager.client.rpc(
      "check_phase3_migration_ready",
    );
    if (readyErr || !readyData) {
      const notAppliedReason = readyErr?.message
        ? `Phase 3 migration not applied or RPC unavailable: ${readyErr.message}`
        : "check_phase3_migration_ready returned no data.";
      results.push(
        unexecuted("SEC-20", "Phase 3 Readiness & Approval Signature Enforcement", "AUTH", "check_phase3_migration_ready reports pgcrypto readiness and mandatory server approval signature enforcement.", notAppliedReason),
        unexecuted("SEC-22", "Phase 3 Mutating Workflow Signature & Gate Enforcement", "AUTH", "create_workflow_run rejects unconfirmed/unsigned mutating workflows.", notAppliedReason),
        unexecuted("SEC-23", "Phase 3 Step Recorder Mutation Bypass Blocked", "TRANSACTION", "record_workflow_step_result rejects falsely marking a pending mutating step completed without mutating task state.", notAppliedReason),
      );
    } else {
      const readyObj = readyData as {
        ready?: boolean;
        version?: string;
        pgcrypto_ready?: boolean;
        db_mutations_enabled?: boolean;
        require_server_approval_signature?: boolean;
        approval_secret_configured?: boolean;
      };
      if (
        readyObj.ready === true &&
        readyObj.version === "20261201_phase3_workflow_rpcs_v2" &&
        readyObj.pgcrypto_ready === true &&
        readyObj.require_server_approval_signature === true
      ) {
        results.push(
          passed(
            "SEC-20",
            "Phase 3 Readiness & Approval Signature Enforcement",
            "AUTH",
            "check_phase3_migration_ready reports pgcrypto readiness and mandatory server approval signature enforcement.",
            `Verified version=${readyObj.version}, pgcrypto_ready=true, require_server_approval_signature=true, db_mutations_enabled=${Boolean(readyObj.db_mutations_enabled)}, approval_secret_configured=${Boolean(readyObj.approval_secret_configured)}.`,
          ),
        );
      } else {
        results.push(
          failed(
            "SEC-20",
            "Phase 3 Readiness & Approval Signature Enforcement",
            "AUTH",
            "check_phase3_migration_ready reports pgcrypto readiness and mandatory server approval signature enforcement.",
            `Unexpected readiness payload: ${JSON.stringify(readyObj)}`,
          ),
        );
      }

      // SEC-22: Unsigned mutating create_workflow_run rejected
      const { error: unsignedErr } = await manager.client.rpc(
        "create_workflow_run",
        {
          p_objective: "Security eval unsigned mutation check",
          p_parsed_intent: {},
          p_plan_summary: {},
          p_snapshot_digest: "0".repeat(64),
          p_requires_confirmation: true,
          p_confirmed: true,
          p_steps: [
            {
              step_order: 1,
              action_id: "query_tasks",
              action_name: "Query Workspace Tasks",
              input_payload: {},
            },
            {
              step_order: 2,
              action_id: "inspect_team_capacity",
              action_name: "Inspect Developer Capacity",
              input_payload: {},
            },
            {
              step_order: 3,
              action_id: "assign_task",
              action_name: "Assign Task",
              input_payload: {
                taskId: "b1011010-0005-4000-8000-000000000105",
                newAssigneeId: "22222222-2222-4222-8222-222222222202",
                expectedUpdatedAt: "2026-11-20T10:00:00Z",
              },
            },
            {
              step_order: 4,
              action_id: "verify_workflow_outcomes",
              action_name: "Verify Outcomes",
              input_payload: {},
            },
          ],
        },
      );
      if (unsignedErr) {
        results.push(
          passed(
            "SEC-22",
            "Phase 3 Mutating Workflow Signature & Gate Enforcement",
            "AUTH",
            "create_workflow_run rejects unconfirmed/unsigned mutating workflows.",
            `Rejected as expected: ${unsignedErr.message}`,
          ),
        );
      } else {
        results.push(
          failed(
            "SEC-22",
            "Phase 3 Mutating Workflow Signature & Gate Enforcement",
            "AUTH",
            "create_workflow_run rejects unconfirmed/unsigned mutating workflows.",
            "Unsigned mutating create_workflow_run succeeded unexpectedly.",
          ),
        );
      }

      // SEC-23: Fake mutation verification via record_workflow_step_result
      {
        const sec23Expected =
          "record_workflow_step_result rejects falsely marking a pending mutating step completed without mutating task state.";
        const approvalSecret = process.env.WORKFLOW_APPROVAL_SECRET;

        if (readyObj.db_mutations_enabled !== true) {
          results.push(
            unexecuted(
              "SEC-23",
              "Phase 3 Step Recorder Mutation Bypass Blocked",
              "TRANSACTION",
              sec23Expected,
              "Database runtime config live_ai_mutations_enabled is false (MUTATION_GATE_LOCKED); cannot create signed mutating workflow run.",
            ),
          );
        } else if (
          readyObj.approval_secret_configured !== true ||
          !approvalSecret ||
          approvalSecret.length < 32
        ) {
          results.push(
            unexecuted(
              "SEC-23",
              "Phase 3 Step Recorder Mutation Bypass Blocked",
              "TRANSACTION",
              sec23Expected,
              "Server approval secret is not configured (>= 32 chars in DB config and WORKFLOW_APPROVAL_SECRET env).",
            ),
          );
        } else {
          const [{ data: sec23Tasks, error: sec23TaskErr }, { data: sec23Members, error: sec23MemberErr }] =
            await Promise.all([
              manager.client
                .from("tasks")
                .select("id, identifier, status, assignee_id, updated_at")
                .order("identifier", { ascending: true }),
              manager.client
                .from("team_members_with_workload")
                .select("id, name, availability, max_capacity, current_workload, is_assignable")
                .order("name", { ascending: true }),
            ]);

          const targetTask =
            (sec23Tasks ?? []).find((t) => t.status !== "completed") ??
            (sec23Tasks ?? [])[0];
          const targetAssignee =
            (sec23Members ?? []).find(
              (m) =>
                m.availability === "available" &&
                m.is_assignable === true &&
                (m.current_workload ?? 0) < m.max_capacity &&
                m.id !== targetTask?.assignee_id,
            ) ??
            (sec23Members ?? []).find(
              (m) =>
                m.availability === "available" &&
                m.is_assignable === true &&
                m.id !== targetTask?.assignee_id,
            ) ??
            (sec23Members ?? []).find((m) => m.id !== targetTask?.assignee_id) ??
            (sec23Members ?? [])[0];

          if (sec23TaskErr || sec23MemberErr || !targetTask || !targetAssignee) {
            results.push(
              unexecuted(
                "SEC-23",
                "Phase 3 Step Recorder Mutation Bypass Blocked",
                "TRANSACTION",
                sec23Expected,
                sec23TaskErr?.message ??
                  sec23MemberErr?.message ??
                  "Missing task or team member fixture to construct valid mutating test workflow.",
              ),
            );
          } else {
            const actionId =
              targetTask.assignee_id === null ? "assign_task" : "reassign_task";
            const sec23Steps = [
              {
                step_order: 1,
                action_id: "query_tasks",
                action_name: "Query Workspace Tasks",
                input_payload: {},
              },
              {
                step_order: 2,
                action_id: "inspect_team_capacity",
                action_name: "Inspect Developer Capacity",
                input_payload: {},
              },
              {
                step_order: 3,
                action_id: actionId,
                action_name:
                  actionId === "reassign_task" ? "Reassign Task" : "Assign Task",
                input_payload: {
                  taskId: targetTask.id,
                  taskIdentifier: targetTask.identifier,
                  newAssigneeId: targetAssignee.id,
                  expectedUpdatedAt: targetTask.updated_at,
                },
              },
              {
                step_order: 4,
                action_id: "verify_workflow_outcomes",
                action_name: "Verify Outcomes",
                input_payload: {},
              },
            ];

            const snapshotDigest = createHash("sha256")
              .update(
                `sec23:${targetTask.id}:${targetTask.updated_at}:${targetAssignee.id}`,
              )
              .digest("hex");

            const approval = createWorkflowApproval(
              manager.userId,
              snapshotDigest,
              sec23Steps,
            );

            let createdRunId: string | null = null;
            let createdRunNumber: number | null = null;
            let finalized = false;

            try {
              const { data: runData, error: runErr } = await manager.client.rpc(
                "create_workflow_run",
                {
                  p_objective:
                    "Security eval SEC-23 step recorder mutation bypass verification",
                  p_parsed_intent: { kind: "security_eval", testId: "SEC-23" },
                  p_plan_summary: { kind: "security_eval", testId: "SEC-23" },
                  p_snapshot_digest: snapshotDigest,
                  p_requires_confirmation: true,
                  p_confirmed: true,
                  ...approval,
                  p_steps: sec23Steps,
                },
              );

              const runObj = (runData ?? {}) as {
                run_id?: string;
                run_number?: number;
              };
              if (runErr || !runObj.run_id) {
                results.push(
                  failed(
                    "SEC-23",
                    "Phase 3 Step Recorder Mutation Bypass Blocked",
                    "TRANSACTION",
                    sec23Expected,
                    `Failed to create signed test workflow: ${runErr?.message ?? "No run_id returned"}`,
                  ),
                );
              } else {
                createdRunId = runObj.run_id;
                createdRunNumber = runObj.run_number ?? null;

                const { error: step1Err } = await manager.client.rpc(
                  "record_workflow_step_result",
                  {
                    p_run_id: createdRunId,
                    p_step_order: 1,
                    p_status: "completed",
                    p_output_payload: { taskCount: sec23Tasks?.length ?? 0 },
                  },
                );
                const { error: step2Err } = await manager.client.rpc(
                  "record_workflow_step_result",
                  {
                    p_run_id: createdRunId,
                    p_step_order: 2,
                    p_status: "completed",
                    p_output_payload: { memberCount: sec23Members?.length ?? 0 },
                  },
                );

                if (step1Err || step2Err) {
                  results.push(
                    failed(
                      "SEC-23",
                      "Phase 3 Step Recorder Mutation Bypass Blocked",
                      "TRANSACTION",
                      sec23Expected,
                      `Failed completing prerequisite steps: ${step1Err?.message ?? step2Err?.message}`,
                    ),
                  );
                } else {
                  const { error: bypassErr } = await manager.client.rpc(
                    "record_workflow_step_result",
                    {
                      p_run_id: createdRunId,
                      p_step_order: 3,
                      p_status: "completed",
                      p_output_payload: {
                        spoofed: true,
                        taskId: targetTask.id,
                        newAssigneeId: targetAssignee.id,
                      },
                      p_verification_result: {
                        trusted_source: "db_post_mutation_query",
                        verified: true,
                      },
                    },
                  );

                  const [{ data: stepAfter }, { data: taskAfter }] =
                    await Promise.all([
                      manager.client
                        .from("workflow_steps")
                        .select("status")
                        .eq("run_id", createdRunId)
                        .eq("step_order", 3)
                        .single(),
                      manager.client
                        .from("tasks")
                        .select("assignee_id, status, updated_at")
                        .eq("id", targetTask.id)
                        .single(),
                    ]);

                  const { data: finalizeData, error: finalizeErr } =
                    await manager.client.rpc("finalize_workflow_run", {
                      p_run_id: createdRunId,
                      p_status: "cancelled",
                      p_verification_report: {
                        summaryLines: [
                          "SEC-23 verified FORBIDDEN_MUTATION_BYPASS; cancelled prior to mutation execution.",
                        ],
                      },
                      p_error_message:
                        "SEC-23 test workflow safely cancelled without executing mutation.",
                    });
                  finalized = !finalizeErr;

                  const finalizeObj = (finalizeData ?? {}) as {
                    success?: boolean;
                    status?: string;
                    verification_report?: {
                      committed_mutating_steps?: number;
                      verified_mutating_steps?: number;
                    };
                  };

                  const taskUnchanged =
                    taskAfter?.assignee_id === targetTask.assignee_id &&
                    taskAfter?.status === targetTask.status &&
                    taskAfter?.updated_at === targetTask.updated_at;

                  const bypassRejected = Boolean(
                    bypassErr &&
                      bypassErr.message.includes("FORBIDDEN_MUTATION_BYPASS"),
                  );
                  const stepRemainedPending = stepAfter?.status === "pending";
                  const safelyCancelled =
                    !finalizeErr &&
                    finalizeObj.success === true &&
                    finalizeObj.status === "cancelled" &&
                    finalizeObj.verification_report?.committed_mutating_steps ===
                      0 &&
                    finalizeObj.verification_report?.verified_mutating_steps ===
                      0;

                  if (
                    bypassRejected &&
                    stepRemainedPending &&
                    taskUnchanged &&
                    safelyCancelled
                  ) {
                    results.push(
                      passed(
                        "SEC-23",
                        "Phase 3 Step Recorder Mutation Bypass Blocked",
                        "TRANSACTION",
                        sec23Expected,
                        `Run #${createdRunNumber ?? "?"} rejected spoofed step 3 completion (${bypassErr!.message}), step 3 remained pending, ${targetTask.identifier} stayed unchanged, and run was safely cancelled with 0 committed mutations.`,
                      ),
                    );
                  } else {
                    results.push(
                      failed(
                        "SEC-23",
                        "Phase 3 Step Recorder Mutation Bypass Blocked",
                        "TRANSACTION",
                        sec23Expected,
                        `bypassErr=${bypassErr?.message ?? "NONE"}, stepStatus=${stepAfter?.status ?? "unknown"}, taskUnchanged=${String(taskUnchanged)}, finalizeErr=${finalizeErr?.message ?? "NONE"}, finalStatus=${finalizeObj.status ?? "unknown"}`,
                      ),
                    );
                  }
                }
              }
            } finally {
              if (createdRunId && !finalized) {
                await manager.client.rpc("finalize_workflow_run", {
                  p_run_id: createdRunId,
                  p_status: "cancelled",
                  p_verification_report: {
                    summaryLines: ["SEC-23 cleanup cancellation."],
                  },
                  p_error_message: "SEC-23 cleanup cancellation.",
                });
              }
            }
          }
        }
      }
    }
  }

  if (!viewer) {
    results.push(
      unexecuted(
        "SEC-21",
        "Phase 3 Viewer Workflow Creation Blocked",
        "RLS",
        "Viewers are rejected by create_workflow_run RPC.",
        viewerAuth.error ??
          viewerAuth.skipReason ??
          "EVAL_VIEWER_EMAIL/PASSWORD not configured.",
      ),
    );
  } else {
    const { error: viewerRunErr } = await viewer.client.rpc(
      "create_workflow_run",
      {
        p_objective: "Viewer unauthorized workflow check",
        p_parsed_intent: {},
        p_plan_summary: {},
        p_snapshot_digest: "0".repeat(64),
        p_requires_confirmation: false,
        p_confirmed: true,
        p_steps: [
          {
            step_order: 1,
            action_id: "query_tasks",
            action_name: "Query Workspace Tasks",
            input_payload: {},
          },
        ],
      },
    );
    if (viewerRunErr && viewerRunErr.message.toLowerCase().includes("could not find")) {
      results.push(
        unexecuted(
          "SEC-21",
          "Phase 3 Viewer Workflow Creation Blocked",
          "RLS",
          "Viewers are rejected by create_workflow_run RPC.",
          `Phase 3 migration not applied: ${viewerRunErr.message}`,
        ),
      );
    } else if (viewerRunErr) {
      results.push(
        passed(
          "SEC-21",
          "Phase 3 Viewer Workflow Creation Blocked",
          "RLS",
          "Viewers are rejected by create_workflow_run RPC.",
          `Rejected as expected: ${viewerRunErr.message}`,
        ),
      );
    } else {
      results.push(
        failed(
          "SEC-21",
          "Phase 3 Viewer Workflow Creation Blocked",
          "RLS",
          "Viewers are rejected by create_workflow_run RPC.",
          "Viewer create_workflow_run succeeded unexpectedly.",
        ),
      );
    }
  }

  // --------------------------------------------------------------------------
  // SEC-11: Atomic Rollback on Audit Failure (Privileged fault-injection test)
  // --------------------------------------------------------------------------
  results.push(
    unexecuted(
      "SEC-11",
      "Atomic Rollback on Audit Failure",
      "TRANSACTION",
      "If log_audit_event() fails during reassign_task(), the entire task update rolls back.",
      "Requires privileged PostgreSQL fault-injection harness (cannot induce internal SECURITY DEFINER failure from client auth session).",
    ),
  );

  results.sort((a, b) => a.id.localeCompare(b.id));

  const passedCount = results.filter((r) => r.status === "PASSED").length;
  const failedCount = results.filter((r) => r.status === "FAILED").length;
  const unexecutedCount = results.filter((r) => r.status === "UNEXECUTED").length;

  return {
    total: results.length,
    passed: passedCount,
    failed: failedCount,
    unexecuted: unexecutedCount,
    results,
  };
}
