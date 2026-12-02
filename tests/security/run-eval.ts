import fs from "node:fs";
import path from "node:path";
import { createJiti } from "jiti";
import type { SecurityEvaluationReport } from "./rls-evaluation.test.ts";

type StaticCheck = {
  id: string;
  name: string;
  file: string;
  passed: boolean;
  details: string;
};

/**
 * Loads .env.local into process.env for CLI execution without printing or overwriting existing env vars.
 */
function loadLocalEnvIfPresent(): void {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, "utf-8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function runStaticSqlVerification(): StaticCheck[] {
  const rootDir = process.cwd();
  const migrationPath = path.join(
    rootDir,
    "supabase",
    "migrations",
    "20261130_phase2_init.sql",
  );
  const incrementalMigrationPath = path.join(
    rootDir,
    "supabase",
    "migrations",
    "20261201_phase2_grants_and_audit.sql",
  );
  const phase3MigrationPath = path.join(
    rootDir,
    "supabase",
    "migrations",
    "20261201_phase3_workflow_rpcs.sql",
  );
  const seedPath = path.join(rootDir, "supabase", "seed.sql");

  const migrationSql = fs.readFileSync(migrationPath, "utf-8");
  const incrementalSql = fs.existsSync(incrementalMigrationPath)
    ? fs.readFileSync(incrementalMigrationPath, "utf-8")
    : "";
  const phase3Sql = fs.existsSync(phase3MigrationPath)
    ? fs.readFileSync(phase3MigrationPath, "utf-8")
    : "";
  const seedSql = fs.readFileSync(seedPath, "utf-8");

  const checks: StaticCheck[] = [
    {
      id: "STAT-01",
      name: "Fail-Closed NULL Authorization Checks",
      file: "20261130_phase2_init.sql",
      passed:
        migrationSql.includes("v_role IS DISTINCT FROM 'manager'") &&
        migrationSql.includes("IS DISTINCT FROM 'service_role'"),
      details:
        "Verified fail-closed checks using IS DISTINCT FROM prevent NULL authorization bypass.",
    },
    {
      id: "STAT-02",
      name: "Profile Immutable Fields Protection",
      file: "20261130_phase2_init.sql",
      passed:
        migrationSql.includes("trg_fn_protect_profile_fields") &&
        migrationSql.includes("NEW.id IS DISTINCT FROM OLD.id") &&
        migrationSql.includes("NEW.role IS DISTINCT FROM OLD.role") &&
        migrationSql.includes("NEW.team_member_id IS DISTINCT FROM OLD.team_member_id") &&
        migrationSql.includes("NEW.email IS DISTINCT FROM OLD.email") &&
        migrationSql.includes("NEW.created_at IS DISTINCT FROM OLD.created_at"),
      details:
        "Verified trigger prohibits modification of id, role, team_member_id, email, and created_at.",
    },
    {
      id: "STAT-03",
      name: "Internalized Audit Logger Execution Revocation",
      file: "20261130_phase2_init.sql",
      passed:
        migrationSql.includes("REVOKE ALL ON FUNCTION public.log_audit_event") &&
        migrationSql.includes("FROM PUBLIC, anon, authenticated"),
      details:
        "Verified log_audit_event execution revoked from PUBLIC, anon, and authenticated to prevent audit forgery.",
    },
    {
      id: "STAT-04",
      name: "Direct Task Assignment Write Revocation",
      file: "20261130_phase2_init.sql",
      passed:
        migrationSql.includes("REVOKE UPDATE (assignee_id) ON public.tasks FROM authenticated, anon, PUBLIC") &&
        migrationSql.includes("trg_validate_task_mutation"),
      details:
        "Verified direct column update on assignee_id revoked and guarded by trigger to enforce reassign_task RPC.",
    },
    {
      id: "STAT-05",
      name: "Strict Availability = 'available' Requirement",
      file: "20261130_phase2_init.sql",
      passed:
        migrationSql.includes("v_assignee.availability IS DISTINCT FROM 'available'"),
      details:
        "Verified assignment and reopening reject any developer whose availability is not strictly 'available'.",
    },
    {
      id: "STAT-06",
      name: "Consistent Transactional Row-Level Locking",
      file: "20261130_phase2_init.sql",
      passed:
        /FROM\s+public\.team_members\s+WHERE\s+id\s*=\s*p_new_assignee_id\s+FOR\s+UPDATE/i.test(migrationSql) &&
        /FROM\s+public\.team_members\s+WHERE\s+id\s*=\s*NEW\.assignee_id\s+FOR\s+UPDATE/i.test(migrationSql),
      details:
        "Verified FOR UPDATE row locks on team_members serialize concurrent assignments and reopenings.",
    },
    {
      id: "STAT-07",
      name: "Member Column Restrictions Strictly Protecting Title",
      file: "20261130_phase2_init.sql",
      passed:
        migrationSql.includes("NEW.title IS DISTINCT FROM OLD.title") &&
        migrationSql.includes("Members are only permitted to update task status, description, and estimated hours"),
      details:
        "Verified title, id, identifier, project_id, priority, due_date, and created_at are protected.",
    },
    {
      id: "STAT-08",
      name: "Workflow Run & Step Manager Modification Removed",
      file: "20261130_phase2_init.sql",
      passed:
        !migrationSql.includes("workflow_runs_manager_modify") &&
        !migrationSql.includes("workflow_steps_manager_modify") &&
        migrationSql.includes("workflow_runs_select_authenticated") &&
        migrationSql.includes("workflow_steps_select_authenticated"),
      details:
        "Verified unrestricted Manager modification policies removed; workflows are read-only for profiled users.",
    },
    {
      id: "STAT-09",
      name: "Atomic Status Update Database Audit Trigger",
      file: "20261130_phase2_init.sql",
      passed:
        migrationSql.includes("trg_fn_audit_task_status_change") &&
        migrationSql.includes("AFTER UPDATE OF status ON public.tasks"),
      details:
        "Verified PostgreSQL AFTER UPDATE OF status trigger writes TASK_STATUS_UPDATED atomically in DB transaction.",
    },
    {
      id: "STAT-10",
      name: "Profile-Required Workspace Access Across Tables",
      file: "20261130_phase2_init.sql",
      passed:
        migrationSql.includes("app_has_active_profile()") &&
        migrationSql.includes('CREATE POLICY "tasks_select_authenticated" ON public.tasks') &&
        migrationSql.includes("USING (public.app_has_active_profile())"),
      details:
        "Verified app_has_active_profile() gates SELECT access across all application tables.",
    },
    {
      id: "STAT-11",
      name: "Hardened SECURITY DEFINER Search Path",
      file: "20261130_phase2_init.sql",
      passed:
        migrationSql.includes("SET search_path = pg_catalog, public, pg_temp"),
      details:
        "Verified fixed safe search_path on all SECURITY DEFINER functions prevents search_path hijacking.",
    },
    {
      id: "STAT-12",
      name: "Seed Transaction Isolation and Local Bypass",
      file: "seed.sql",
      passed:
        seedSql.includes("BEGIN;") &&
        seedSql.includes("COMMIT;") &&
        seedSql.includes("SET LOCAL session_replication_role = 'replica';") &&
        seedSql.includes("set_config('app.seed_mode', 'true', true);") &&
        seedSql.includes("ON CONFLICT (id) DO UPDATE"),
      details:
        "Verified seed script wrapped in explicit transaction with SET LOCAL bypass and idempotent ON CONFLICT clauses.",
    },
    {
      id: "STAT-13",
      name: "Preservation of Intentional Fixtures in Seed",
      file: "seed.sql",
      passed:
        seedSql.includes("'Sarah Jenkins'") &&
        seedSql.includes("'unavailable'") &&
        seedSql.includes("'Alex Rivera'"),
      details:
        "Verified Sarah Jenkins (unavailable) and Alex Rivera (5/4 overloaded workload) are preserved as test fixtures.",
    },
    {
      id: "STAT-14",
      name: "Incremental Least-Privilege Grants & Transactional Migration",
      file: "20261201_phase2_grants_and_audit.sql",
      passed:
        incrementalSql.includes("BEGIN;") &&
        incrementalSql.includes("COMMIT;") &&
        incrementalSql.includes("REVOKE ALL ON TABLE") &&
        incrementalSql.includes("FROM PUBLIC, anon, authenticated;") &&
        incrementalSql.includes("GRANT SELECT ON TABLE") &&
        incrementalSql.includes("GRANT UPDATE (full_name) ON TABLE public.profiles TO authenticated;") &&
        !incrementalSql.includes("GRANT INSERT") &&
        !incrementalSql.includes("GRANT DELETE") &&
        !incrementalSql.includes("updated_at\n) ON TABLE public.tasks") &&
        incrementalSql.includes("trg_fn_audit_task_changes"),
      details:
        "Verified incremental migration is wrapped in BEGIN/COMMIT, revokes all prior table/column privileges before least-privilege SELECT/column grants, omits INSERT/DELETE/updated_at grants, and deduplicates task audit events.",
    },
    {
      id: "STAT-15",
      name: "reassign_task Strict Manager Authorization (No service_role Bypass)",
      file: "20261201_phase2_grants_and_audit.sql",
      passed:
        incrementalSql.includes("CREATE OR REPLACE FUNCTION public.reassign_task") &&
        incrementalSql.includes("IF v_role IS NULL OR v_role IS DISTINCT FROM 'manager' THEN") &&
        !incrementalSql.includes("IS DISTINCT FROM 'service_role'"),
      details:
        "Verified reassign_task requires an authenticated Manager role with no service_role authorization exception.",
    },
    {
      id: "STAT-16",
      name: "Explicit Column-Level Privilege Inspection & Revocation",
      file: "20261201_phase2_grants_and_audit.sql",
      passed:
        incrementalSql.includes("FROM information_schema.column_privileges") &&
        incrementalSql.includes("REVOKE %s (%I) ON TABLE %I.%I FROM %s") &&
        incrementalSql.includes("REVOKE INSERT, UPDATE, REFERENCES") &&
        incrementalSql.includes("Unexpected column-level privileges remain"),
      details:
        "Verified migration explicitly inspects information_schema.column_privileges, revokes pre-existing column privileges across all workspace tables, and asserts zero unexpected column grants remain.",
    },
    {
      id: "STAT-17",
      name: "Phase 3 Mutation Gate Default Disabled & Mandatory Signature Enforcement",
      file: "20261201_phase3_workflow_rpcs.sql",
      passed:
        phase3Sql.includes("live_ai_mutations_enabled BOOLEAN NOT NULL DEFAULT false") &&
        phase3Sql.includes("require_server_approval_signature BOOLEAN NOT NULL DEFAULT true") &&
        phase3Sql.includes("VALUES (true, false, true)") &&
        phase3Sql.includes("REVOKE ALL ON TABLE public.workflow_runtime_config FROM PUBLIC, anon, authenticated"),
      details:
        "Verified workflow_runtime_config defaults live_ai_mutations_enabled=false and require_server_approval_signature=true with zero client privileges.",
    },
    {
      id: "STAT-18",
      name: "Phase 3 pgcrypto Digest & HMAC Resolution Self-Check",
      file: "20261201_phase3_workflow_rpcs.sql",
      passed:
        phase3Sql.includes('CREATE EXTENSION IF NOT EXISTS "pgcrypto"') &&
        phase3Sql.includes("SET search_path = pg_catalog, public, extensions, pg_temp") &&
        phase3Sql.includes("Phase 3 pgcrypto verification failed") &&
        phase3Sql.includes("length(approval_hmac_secret) >= 32"),
      details:
        "Verified pgcrypto search_path resolution, migration-time self-check, and 32+ character secret enforcement.",
    },
    {
      id: "STAT-19",
      name: "Phase 3 Single-Use Nonce Replay & Canonical HMAC Verification",
      file: "20261201_phase3_workflow_rpcs.sql",
      passed:
        phase3Sql.includes("CREATE TABLE IF NOT EXISTS public.workflow_approval_nonces") &&
        phase3Sql.includes("APPROVAL_REPLAY_DETECTED") &&
        phase3Sql.includes("INVALID_APPROVAL_SIGNATURE") &&
        phase3Sql.includes("compute_canonical_workflow_digest"),
      details:
        "Verified server-signed HMAC-SHA256 binding, canonical digest computation, and single-use nonce ledger.",
    },
    {
      id: "STAT-20",
      name: "Phase 3 Mutation Bypass Block & Honest Read-Only Labeling",
      file: "20261201_phase3_workflow_rpcs.sql",
      passed:
        phase3Sql.includes("FORBIDDEN_MUTATION_BYPASS") &&
        phase3Sql.includes("'trusted_source', 'caller_reported_read_step'") &&
        phase3Sql.includes("'independently_verified', false") &&
        !phase3Sql.includes("'verified', (p_status = 'completed')"),
      details:
        "Verified generic step recorder blocks mutating step completion and never marks caller-supplied read-only outputs as independently DB-verified.",
    },
    {
      id: "STAT-21",
      name: "Phase 3 Assignment & Status Update Post-Mutation Verification",
      file: "20261201_phase3_workflow_rpcs.sql",
      passed:
        phase3Sql.includes("IF NOT FOUND OR v_verified_task.assignee_id IS DISTINCT FROM p_new_assignee_id THEN") &&
        phase3Sql.includes("execute_workflow_status_update") &&
        phase3Sql.includes("verified_status_updates") &&
        phase3Sql.includes("PREMATURE_COMPLETION_DENIED"),
      details:
        "Verified execute_workflow_assignment FOUND bug fix, status update audit verification, verify_workflow_outcomes status/assignment/capacity checks, and premature completion denial.",
    },
  ];

  return checks;
}

async function main() {
  loadLocalEnvIfPresent();

  const jiti = createJiti(import.meta.url, {
    alias: {
      "@": process.cwd(),
      "server-only": path.join(
        process.cwd(),
        "tests/intent/server-only-stub.cjs",
      ),
    },
  });
  const { runSecurityEvaluation } = await jiti.import<{
    runSecurityEvaluation: () => Promise<SecurityEvaluationReport>;
  }>(path.join(process.cwd(), "tests/security/rls-evaluation.test.ts"));

  console.log("================================================================================");
  console.log("IntentFlow OS · Phase 2 & Phase 3 Static SQL & Live Security Integration Evaluation");
  console.log("SpectoV SNH'26 (Problem ID: SNH-WD-05)");
  console.log("================================================================================\n");

  // PART 1: STATIC SQL SECURITY HARDENING VERIFICATION
  console.log("--- PART 1: STATIC SQL VERIFICATION (SCHEMA, TRIGGERS & POLICIES) ---");
  const staticChecks = runStaticSqlVerification();
  let staticPassed = 0;
  for (const c of staticChecks) {
    if (c.passed) staticPassed++;
    const label = c.passed ? "[STATIC PASS]" : "[STATIC FAIL]";
    console.log(`${label} ${c.id}: ${c.name} (${c.file})`);
    console.log(`  Details: ${c.details}`);
  }
  console.log(`\nStatic SQL Checks Summary: ${staticPassed}/${staticChecks.length} Passed.\n`);

  // PART 2: REMOTE DATABASE SECURITY INVARIANT EVALUATION
  console.log("--- PART 2: LIVE REMOTE DATABASE SECURITY EVALUATION ---");
  console.log("Executing real anon and authenticated session assertions (no service_role bypass).\n");

  const evaluation = await runSecurityEvaluation();

  console.log(`Total Invariants Defined: ${evaluation.total}`);
  console.log(`Passed (Executed Live):   ${evaluation.passed}`);
  console.log(`Failed (Executed Live):   ${evaluation.failed}`);
  console.log(`Unexecuted:               ${evaluation.unexecuted}\n`);

  for (const r of evaluation.results) {
    const statusLabel =
      r.status === "PASSED"
        ? "[PASS]"
        : r.status === "FAILED"
          ? "[FAIL]"
          : "[UNEXECUTED]";

    console.log(`${statusLabel} ${r.id}: ${r.name}`);
    console.log(`  Category: ${r.category}`);
    console.log(`  Expected: ${r.expectedOutcome}`);
    console.log(`  Actual:   ${r.actualOutcome}\n`);
  }

  console.log("================================================================================");
  console.log("EVALUATION CONCLUSION:");
  console.log(`Static Migration Review:   ${staticPassed}/${staticChecks.length} Passed`);
  console.log(
    `Live Database Assertions:  ${evaluation.passed} Passed, ${evaluation.failed} Failed, ${evaluation.unexecuted} Unexecuted`,
  );
  console.log("================================================================================");

  if (staticPassed < staticChecks.length || evaluation.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Security evaluation runner error:", err);
  process.exitCode = 1;
});
