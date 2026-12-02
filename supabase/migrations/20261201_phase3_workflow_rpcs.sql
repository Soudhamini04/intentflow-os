-- ============================================================================
-- IntentFlow OS · Phase 3 Hardened Workflow Execution RPCs
-- SpectoV SNH'26 (Problem ID: SNH-WD-05)
-- ============================================================================
-- Incremental migration wrapped in an explicit transaction.
-- Preserves strict SELECT-only table grants on workflow_runs and workflow_steps
-- and leaves Phase 2 objects untouched.
--
-- Security Architecture:
--   1. Database-enforced mutation gate via public.workflow_runtime_config
--      (inaccessible to PUBLIC/anon/authenticated; defaults to false).
--   2. Server-signed single-use approval binding (HMAC-SHA256 + nonce table)
--      binding actor, canonical step plan digest, snapshot digest, and expiry.
--   3. Strict database action allowlist ignoring caller mutates_state flags.
--   4. Locked step validation (pending, matching payload, sequential order,
--      prerequisite completeness, non-null expected_updated_at, and post-RPC
--      persistence verification) before recording any mutation success.
--   5. Fail-closed step & run finalization deriving trusted verification from
--      persisted database evidence rather than caller-supplied claims.
--
-- Do NOT apply automatically from application code; review and run in SQL Editor.
-- ============================================================================

BEGIN;

-- Ensure pgcrypto extension is enabled (available in public or extensions schema on Supabase)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. INCREMENTAL WORKFLOW SCHEMA & INTERNAL RUNTIME CONFIG TABLES
-- ----------------------------------------------------------------------------

ALTER TABLE public.workflow_runs
  ADD COLUMN IF NOT EXISTS parsed_intent JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS plan_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS plan_digest TEXT,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verification_report JSONB,
  ADD COLUMN IF NOT EXISTS snapshot_digest TEXT,
  ADD COLUMN IF NOT EXISTS requires_confirmation BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;

ALTER TABLE public.workflow_steps
  ADD COLUMN IF NOT EXISTS action_id TEXT,
  ADD COLUMN IF NOT EXISTS mutates_state BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS expected_postcondition TEXT,
  ADD COLUMN IF NOT EXISTS verification_result JSONB,
  ADD COLUMN IF NOT EXISTS cost INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_steps_run_order
  ON public.workflow_steps(run_id, step_order);

-- Re-assert strict SELECT-only grants on workflow tables (no direct DML for clients)
REVOKE ALL ON TABLE public.workflow_runs, public.workflow_steps FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.workflow_runs, public.workflow_steps TO authenticated;

-- Internal runtime configuration (DBA/superuser controlled only; zero client access)
CREATE TABLE IF NOT EXISTS public.workflow_runtime_config (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
  live_ai_mutations_enabled BOOLEAN NOT NULL DEFAULT false,
  require_server_approval_signature BOOLEAN NOT NULL DEFAULT true,
  approval_hmac_secret TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.workflow_runtime_config (id, live_ai_mutations_enabled, require_server_approval_signature)
VALUES (true, false, true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.workflow_runtime_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workflow_runtime_config FROM PUBLIC, anon, authenticated;

-- Single-use approval nonce ledger to prevent approval replay attacks
CREATE TABLE IF NOT EXISTS public.workflow_approval_nonces (
  actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nonce TEXT NOT NULL,
  plan_digest TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, nonce)
);

ALTER TABLE public.workflow_approval_nonces ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workflow_approval_nonces FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. INTERNAL CANONICAL DIGEST & READINESS PROBE
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.compute_canonical_workflow_digest(
  p_snapshot_digest TEXT,
  p_steps JSONB
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, extensions, pg_temp
AS $$
  SELECT encode(
    digest(
      COALESCE(p_snapshot_digest, '') || '||' || COALESCE(
        (
          SELECT string_agg(
            (elem->>'step_order') || ':' ||
            COALESCE(elem->>'action_id', '') || ':' ||
            COALESCE(elem->'input_payload'->>'taskId', '') || ':' ||
            COALESCE(elem->'input_payload'->>'newAssigneeId', '') || ':' ||
            COALESCE(elem->'input_payload'->>'newStatus', '') || ':' ||
            COALESCE(elem->'input_payload'->>'expectedUpdatedAt', ''),
            '|' ORDER BY (elem->>'step_order')::integer
          )
          FROM jsonb_array_elements(p_steps) AS elem
        ),
        ''
      ),
      'sha256'
    ),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION public.compute_canonical_workflow_digest(TEXT, JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.check_phase3_migration_ready()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $$
DECLARE
  v_cfg RECORD;
  v_pgcrypto_ready BOOLEAN := false;
BEGIN
  BEGIN
    v_pgcrypto_ready := (
      digest('phase3_probe'::text, 'sha256'::text) IS NOT NULL AND
      hmac('phase3_probe'::text, 'phase3_probe_secret'::text, 'sha256'::text) IS NOT NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_pgcrypto_ready := false;
  END;

  SELECT
    live_ai_mutations_enabled,
    require_server_approval_signature,
    (approval_hmac_secret IS NOT NULL AND length(approval_hmac_secret) >= 32) AS has_secret
  INTO v_cfg
  FROM public.workflow_runtime_config
  WHERE id = true;

  RETURN jsonb_build_object(
    'ready', v_pgcrypto_ready,
    'version', '20261201_phase3_workflow_rpcs_v2',
    'workflow_rpcs', true,
    'pgcrypto_ready', v_pgcrypto_ready,
    'db_mutations_enabled', COALESCE(v_cfg.live_ai_mutations_enabled, false),
    'require_server_approval_signature', COALESCE(v_cfg.require_server_approval_signature, true),
    'approval_secret_configured', COALESCE(v_cfg.has_secret, false)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_phase3_migration_ready() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_phase3_migration_ready() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. HARDENED WORKFLOW RUN CREATION RPC
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_workflow_run(
  p_objective TEXT,
  p_parsed_intent JSONB,
  p_plan_summary JSONB,
  p_snapshot_digest TEXT,
  p_requires_confirmation BOOLEAN,
  p_confirmed BOOLEAN,
  p_steps JSONB,
  p_confirmation_nonce TEXT DEFAULT NULL,
  p_approval_expires_at TIMESTAMPTZ DEFAULT NULL,
  p_server_approval_signature TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_role public.user_role;
  v_step_count INTEGER;
  v_idx INTEGER := 0;
  v_step JSONB;
  v_step_order INTEGER;
  v_action_id TEXT;
  v_step_mutates BOOLEAN;
  v_step_cost INTEGER;
  v_input JSONB;
  v_task_id UUID;
  v_assignee_id UUID;
  v_expected_updated_at TIMESTAMPTZ;
  v_new_status public.task_status;
  v_has_mutation BOOLEAN := false;
  v_has_query_tasks BOOLEAN := false;
  v_has_capacity_inspect BOOLEAN := false;
  v_has_overload_check BOOLEAN := false;
  v_last_mutation_order INTEGER := 0;
  v_verify_order INTEGER := 0;
  v_report_order INTEGER := 0;
  v_canonical_digest TEXT;
  v_cfg RECORD;
  v_signing_payload TEXT;
  v_expected_hmac TEXT;
  v_run_id UUID;
  v_run_number BIGINT;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL OR NOT public.app_has_active_profile() THEN
    RAISE EXCEPTION 'Authentication with an active workspace profile is required';
  END IF;

  v_role := public.app_current_user_role();
  IF v_role IS NULL OR v_role = 'viewer' THEN
    RAISE EXCEPTION 'Viewers cannot initiate persisted workflow runs';
  END IF;

  IF p_objective IS NULL OR length(btrim(p_objective)) < 3 THEN
    RAISE EXCEPTION 'Workflow objective must be at least 3 characters';
  END IF;

  IF p_snapshot_digest IS NULL OR length(btrim(p_snapshot_digest)) < 16 THEN
    RAISE EXCEPTION 'Valid snapshot_digest is required';
  END IF;

  IF jsonb_typeof(p_steps) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Workflow steps must be a JSON array';
  END IF;

  v_step_count := jsonb_array_length(p_steps);
  IF v_step_count < 1 OR v_step_count > 14 THEN
    RAISE EXCEPTION 'Workflow step count must be between 1 and 14 (got %)', v_step_count;
  END IF;

  -- Strictly validate every step using DB-authoritative action allowlist
  FOR v_step IN
    SELECT * FROM jsonb_array_elements(p_steps)
  LOOP
    v_idx := v_idx + 1;
    IF jsonb_typeof(v_step) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Step % must be a JSON object', v_idx;
    END IF;

    BEGIN
      v_step_order := (v_step->>'step_order')::integer;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Step % has invalid step_order', v_idx;
    END;

    IF v_step_order IS DISTINCT FROM v_idx THEN
      RAISE EXCEPTION 'Steps must be sequentially numbered 1..N (expected %, got %)', v_idx, v_step_order;
    END IF;

    v_action_id := v_step->>'action_id';
    IF v_action_id IS NULL OR v_action_id NOT IN (
      'query_tasks',
      'inspect_team_capacity',
      'check_overloaded_members',
      'assign_task',
      'reassign_task',
      'update_task_status',
      'verify_workflow_outcomes',
      'generate_verified_report'
    ) THEN
      RAISE EXCEPTION 'Unauthorized or unknown action_id in step %: %', v_step_order, COALESCE(v_action_id, 'NULL');
    END IF;

    -- Derive mutation status and canonical cost exclusively from DB allowlist
    v_step_mutates := v_action_id IN ('assign_task', 'reassign_task', 'update_task_status');
    v_step_cost := CASE v_action_id
      WHEN 'assign_task' THEN 3
      WHEN 'reassign_task' THEN 4
      WHEN 'update_task_status' THEN 2
      ELSE 1
    END;

    v_input := COALESCE(v_step->'input_payload', '{}'::jsonb);
    IF jsonb_typeof(v_input) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Step % input_payload must be a JSON object', v_step_order;
    END IF;

    IF v_action_id = 'query_tasks' THEN
      IF v_has_query_tasks THEN
        RAISE EXCEPTION 'Duplicate query_tasks step at step %', v_step_order;
      END IF;
      v_has_query_tasks := true;
    ELSIF v_action_id = 'inspect_team_capacity' THEN
      IF v_has_capacity_inspect THEN
        RAISE EXCEPTION 'Duplicate inspect_team_capacity step at step %', v_step_order;
      END IF;
      v_has_capacity_inspect := true;
    ELSIF v_action_id = 'check_overloaded_members' THEN
      IF NOT v_has_capacity_inspect THEN
        RAISE EXCEPTION 'Step % (check_overloaded_members) requires inspect_team_capacity prerequisite', v_step_order;
      END IF;
      IF v_has_overload_check THEN
        RAISE EXCEPTION 'Duplicate check_overloaded_members step at step %', v_step_order;
      END IF;
      v_has_overload_check := true;
    ELSIF v_action_id IN ('assign_task', 'reassign_task') THEN
      IF NOT v_has_query_tasks OR NOT v_has_capacity_inspect THEN
        RAISE EXCEPTION 'Step % (%) requires query_tasks and inspect_team_capacity prerequisites', v_step_order, v_action_id;
      END IF;
      BEGIN
        v_task_id := (v_input->>'taskId')::uuid;
        v_assignee_id := (v_input->>'newAssigneeId')::uuid;
        v_expected_updated_at := (v_input->>'expectedUpdatedAt')::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Step % (%) has invalid taskId, newAssigneeId, or expectedUpdatedAt', v_step_order, v_action_id;
      END;
      IF v_task_id IS NULL OR v_assignee_id IS NULL OR v_expected_updated_at IS NULL THEN
        RAISE EXCEPTION 'Step % (%) requires non-null taskId, newAssigneeId, and expectedUpdatedAt', v_step_order, v_action_id;
      END IF;
      v_has_mutation := true;
      v_last_mutation_order := v_step_order;
    ELSIF v_action_id = 'update_task_status' THEN
      IF NOT v_has_query_tasks THEN
        RAISE EXCEPTION 'Step % (update_task_status) requires query_tasks prerequisite', v_step_order;
      END IF;
      BEGIN
        v_task_id := (v_input->>'taskId')::uuid;
        v_new_status := (v_input->>'newStatus')::public.task_status;
        v_expected_updated_at := (v_input->>'expectedUpdatedAt')::timestamptz;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Step % (update_task_status) has invalid taskId, newStatus, or expectedUpdatedAt', v_step_order;
      END;
      IF v_task_id IS NULL OR v_new_status IS NULL OR v_expected_updated_at IS NULL THEN
        RAISE EXCEPTION 'Step % (update_task_status) requires non-null taskId, newStatus, and expectedUpdatedAt', v_step_order;
      END IF;
      v_has_mutation := true;
      v_last_mutation_order := v_step_order;
    ELSIF v_action_id = 'verify_workflow_outcomes' THEN
      IF NOT v_has_query_tasks THEN
        RAISE EXCEPTION 'Step % (verify_workflow_outcomes) requires query_tasks prerequisite', v_step_order;
      END IF;
      IF v_verify_order > 0 THEN
        RAISE EXCEPTION 'Duplicate verify_workflow_outcomes step at step %', v_step_order;
      END IF;
      v_verify_order := v_step_order;
    ELSIF v_action_id = 'generate_verified_report' THEN
      IF NOT v_has_query_tasks AND NOT v_has_capacity_inspect THEN
        RAISE EXCEPTION 'Step % (generate_verified_report) requires query_tasks or inspect_team_capacity prerequisite', v_step_order;
      END IF;
      IF v_report_order > 0 THEN
        RAISE EXCEPTION 'Duplicate generate_verified_report step at step %', v_step_order;
      END IF;
      v_report_order := v_step_order;
    END IF;
  END LOOP;

  IF v_has_mutation THEN
    IF v_verify_order = 0 OR v_verify_order <= v_last_mutation_order THEN
      RAISE EXCEPTION 'Mutating workflows must include verify_workflow_outcomes after all mutation steps';
    END IF;
    IF v_report_order > 0 AND v_report_order <= v_verify_order THEN
      RAISE EXCEPTION 'generate_verified_report must execute after verify_workflow_outcomes';
    END IF;
  END IF;

  -- Compute canonical plan digest inside PostgreSQL from verified steps & snapshot
  v_canonical_digest := public.compute_canonical_workflow_digest(p_snapshot_digest, p_steps);

  -- Database-enforced role, mutation gate, and server-signed approval binding
  IF v_has_mutation THEN
    IF v_role IS DISTINCT FROM 'manager' THEN
      -- Allow member only if every mutating step is update_task_status (never assign/reassign)
      IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_steps) AS elem
        WHERE elem->>'action_id' IN ('assign_task', 'reassign_task')
      ) OR v_role IS DISTINCT FROM 'member' THEN
        RAISE EXCEPTION 'Only workspace Managers can execute task assignment workflows';
      END IF;
    END IF;

    SELECT * INTO v_cfg
    FROM public.workflow_runtime_config
    WHERE id = true
    FOR SHARE;

    IF NOT FOUND OR v_cfg.live_ai_mutations_enabled IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'MUTATION_GATE_LOCKED: Live AI workflow mutations are disabled in database runtime config';
    END IF;

    IF p_confirmed IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'CONFIRMATION_REQUIRED: Explicit confirmation is required before executing mutating workflows';
    END IF;

    IF COALESCE(v_cfg.require_server_approval_signature, true) THEN
      IF v_cfg.approval_hmac_secret IS NULL OR length(v_cfg.approval_hmac_secret) < 32 THEN
        RAISE EXCEPTION 'SERVER_APPROVAL_UNCONFIGURED: Database approval_hmac_secret must be at least 32 characters';
      END IF;

      IF p_confirmation_nonce IS NULL OR length(btrim(p_confirmation_nonce)) < 12 OR
         p_approval_expires_at IS NULL OR p_server_approval_signature IS NULL THEN
        RAISE EXCEPTION 'APPROVAL_SIGNATURE_REQUIRED: Signed server approval token is required for mutating workflows';
      END IF;

      IF p_approval_expires_at <= pg_catalog.now() OR
         p_approval_expires_at > pg_catalog.now() + interval '15 minutes' THEN
        RAISE EXCEPTION 'APPROVAL_EXPIRED: Server approval token is expired or has invalid TTL';
      END IF;

      v_signing_payload := v_user_id::text || '|' || v_canonical_digest || '|' ||
        p_snapshot_digest || '|' || p_confirmation_nonce || '|' ||
        floor(extract(epoch FROM p_approval_expires_at))::bigint::text;

      v_expected_hmac := encode(
        hmac(v_signing_payload, v_cfg.approval_hmac_secret, 'sha256'),
        'hex'
      );

      IF v_expected_hmac IS DISTINCT FROM lower(p_server_approval_signature) THEN
        RAISE EXCEPTION 'INVALID_APPROVAL_SIGNATURE: Server approval signature does not match actor, plan, and snapshot';
      END IF;

      -- Single-use nonce enforcement (blocks replay of previously approved requests)
      BEGIN
        INSERT INTO public.workflow_approval_nonces (actor_id, nonce, plan_digest, expires_at)
        VALUES (v_user_id, p_confirmation_nonce, v_canonical_digest, p_approval_expires_at);
      EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'APPROVAL_REPLAY_DETECTED: Confirmation nonce has already been consumed';
      END;
    END IF;
  END IF;

  INSERT INTO public.workflow_runs (
    objective,
    status,
    initiated_by,
    parsed_intent,
    plan_summary,
    plan_digest,
    approved_by,
    snapshot_digest,
    requires_confirmation,
    confirmed_at
  ) VALUES (
    btrim(p_objective),
    'running',
    v_user_id,
    COALESCE(p_parsed_intent, '{}'::jsonb),
    COALESCE(p_plan_summary, '{}'::jsonb) || jsonb_build_object(
      'canonical_plan_digest', v_canonical_digest,
      'has_mutations', v_has_mutation,
      'step_count', v_step_count
    ),
    v_canonical_digest,
    CASE WHEN v_has_mutation THEN v_user_id ELSE NULL END,
    p_snapshot_digest,
    v_has_mutation,
    CASE WHEN v_has_mutation THEN pg_catalog.now() ELSE NULL END
  )
  RETURNING id, run_number INTO v_run_id, v_run_number;

  FOR v_step IN
    SELECT * FROM jsonb_array_elements(p_steps)
  LOOP
    v_action_id := v_step->>'action_id';
    v_step_mutates := v_action_id IN ('assign_task', 'reassign_task', 'update_task_status');
    v_step_cost := CASE v_action_id
      WHEN 'assign_task' THEN 3
      WHEN 'reassign_task' THEN 4
      WHEN 'update_task_status' THEN 2
      ELSE 1
    END;

    INSERT INTO public.workflow_steps (
      run_id,
      step_order,
      action_name,
      action_id,
      mutates_state,
      status,
      input_payload,
      expected_postcondition,
      cost
    ) VALUES (
      v_run_id,
      (v_step->>'step_order')::integer,
      COALESCE(v_step->>'action_name', v_action_id),
      v_action_id,
      v_step_mutates,
      'pending',
      COALESCE(v_step->'input_payload', '{}'::jsonb),
      v_step->>'expected_postcondition',
      v_step_cost
    );
  END LOOP;

  PERFORM public.log_audit_event(
    'WORKFLOW_RUN_STARTED',
    'workflow_run',
    v_run_number::text,
    jsonb_build_object(
      'run_id', v_run_id,
      'run_number', v_run_number,
      'objective', btrim(p_objective),
      'step_count', v_step_count,
      'has_mutations', v_has_mutation,
      'canonical_plan_digest', v_canonical_digest,
      'snapshot_digest', p_snapshot_digest
    ),
    'SUCCESS'
  );

  RETURN jsonb_build_object(
    'run_id', v_run_id,
    'run_number', v_run_number,
    'canonical_plan_digest', v_canonical_digest,
    'has_mutations', v_has_mutation
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_workflow_run(TEXT, JSONB, JSONB, TEXT, BOOLEAN, BOOLEAN, JSONB, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_workflow_run(TEXT, JSONB, JSONB, TEXT, BOOLEAN, BOOLEAN, JSONB, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. HARDENED WORKFLOW ASSIGNMENT RPC (LOCKED STEP + STALE CHECK + VERIFY)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.execute_workflow_assignment(
  p_run_id UUID,
  p_step_order INTEGER,
  p_task_id UUID,
  p_new_assignee_id UUID,
  p_expected_updated_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_role public.user_role;
  v_cfg RECORD;
  v_run RECORD;
  v_step RECORD;
  v_incomplete_prereq INTEGER;
  v_planned_task_id UUID;
  v_planned_assignee_id UUID;
  v_planned_expected_ts TIMESTAMPTZ;
  v_task RECORD;
  v_reassign_result JSONB;
  v_verified_task RECORD;
  v_verified_member RECORD;
  v_audit_exists BOOLEAN := false;
  v_verification JSONB;
BEGIN
  v_user_id := auth.uid();
  v_role := public.app_current_user_role();

  IF v_user_id IS NULL OR NOT public.app_has_active_profile() OR v_role IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Only authenticated workspace Managers can execute workflow task assignments';
  END IF;

  -- Database-enforced mutation gate check
  SELECT * INTO v_cfg FROM public.workflow_runtime_config WHERE id = true;
  IF NOT FOUND OR v_cfg.live_ai_mutations_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'MUTATION_GATE_LOCKED: Live AI workflow mutations are disabled in database runtime config';
  END IF;

  IF p_expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'STALE_STATE: Non-null expected_updated_at is required for workflow task assignment';
  END IF;

  -- Lock run row and verify ownership, running state, and confirmation
  SELECT * INTO v_run
  FROM public.workflow_runs
  WHERE id = p_run_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workflow run not found: %', p_run_id;
  END IF;

  IF v_run.initiated_by IS DISTINCT FROM v_user_id OR v_run.approved_by IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Workflow run ownership/approval mismatch';
  END IF;

  IF v_run.status IS DISTINCT FROM 'running' THEN
    RAISE EXCEPTION 'Workflow run is not in running state (current: %)', v_run.status;
  END IF;

  IF v_run.requires_confirmation IS DISTINCT FROM true OR v_run.confirmed_at IS NULL OR v_run.plan_digest IS NULL THEN
    RAISE EXCEPTION 'CONFIRMATION_REQUIRED: Workflow run lacks trusted confirmation metadata';
  END IF;

  -- Lock target step row before validating prerequisites or mutating task
  SELECT * INTO v_step
  FROM public.workflow_steps
  WHERE run_id = p_run_id AND step_order = p_step_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workflow step % not found for run %', p_step_order, p_run_id;
  END IF;

  IF v_step.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'DUPLICATE_OR_INVALID_STEP: Step % is already % and cannot execute again', p_step_order, v_step.status;
  END IF;

  IF v_step.action_id IS NULL OR v_step.action_id NOT IN ('assign_task', 'reassign_task') THEN
    RAISE EXCEPTION 'INVALID_STEP_ACTION: Step % action_id (%) is not an authorized assignment action', p_step_order, COALESCE(v_step.action_id, 'NULL');
  END IF;

  -- Reject out-of-order execution when prerequisite steps are not completed
  SELECT COUNT(*) INTO v_incomplete_prereq
  FROM public.workflow_steps
  WHERE run_id = p_run_id
    AND step_order < p_step_order
    AND status IS DISTINCT FROM 'completed';

  IF v_incomplete_prereq > 0 THEN
    RAISE EXCEPTION 'OUT_OF_ORDER_EXECUTION: % prerequisite step(s) before step % are incomplete', v_incomplete_prereq, p_step_order;
  END IF;

  -- Validate arguments strictly against stored approved step payload
  BEGIN
    v_planned_task_id := (v_step.input_payload->>'taskId')::uuid;
    v_planned_assignee_id := (v_step.input_payload->>'newAssigneeId')::uuid;
    v_planned_expected_ts := (v_step.input_payload->>'expectedUpdatedAt')::timestamptz;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Stored step payload contains malformed assignment identifiers';
  END;

  IF p_task_id IS DISTINCT FROM v_planned_task_id THEN
    RAISE EXCEPTION 'PAYLOAD_MISMATCH: Task ID (%) does not match approved step payload (%)', p_task_id, v_planned_task_id;
  END IF;

  IF p_new_assignee_id IS NULL OR p_new_assignee_id IS DISTINCT FROM v_planned_assignee_id THEN
    RAISE EXCEPTION 'PAYLOAD_MISMATCH: Assignee ID (%) does not match approved step payload (%)', p_new_assignee_id, v_planned_assignee_id;
  END IF;

  IF v_planned_expected_ts IS NULL OR p_expected_updated_at IS DISTINCT FROM v_planned_expected_ts THEN
    RAISE EXCEPTION 'STALE_STATE: expected_updated_at (%) does not match approved step payload (%)', p_expected_updated_at, v_planned_expected_ts;
  END IF;

  -- Lock task row and verify actual DB updated_at matches expected_updated_at
  SELECT * INTO v_task
  FROM public.tasks
  WHERE id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found: %', p_task_id;
  END IF;

  IF v_task.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'STALE_STATE: Task % was modified since planning (expected %, actual %)',
      v_task.identifier, p_expected_updated_at, v_task.updated_at;
  END IF;

  -- Delegate assignment to hardened Phase 2 transactional RPC
  v_reassign_result := public.reassign_task(p_task_id, p_new_assignee_id);

  IF v_reassign_result IS NULL OR (v_reassign_result->>'success')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'POST_MUTATION_VERIFICATION_FAILED: reassign_task did not return success for task %', v_task.identifier;
  END IF;

  -- Verify persisted assignment, member capacity/availability, and audit event inside the same transaction
  SELECT id, assignee_id, updated_at INTO v_verified_task
  FROM public.tasks
  WHERE id = p_task_id;

  IF NOT FOUND OR v_verified_task.assignee_id IS DISTINCT FROM p_new_assignee_id THEN
    RAISE EXCEPTION 'POST_MUTATION_VERIFICATION_FAILED: Persisted assignee could not be verified for task %', v_task.identifier;
  END IF;

  SELECT id, availability, is_assignable, max_capacity, current_workload INTO v_verified_member
  FROM public.team_members_with_workload
  WHERE id = p_new_assignee_id;

  IF NOT FOUND OR
     v_verified_member.availability IS DISTINCT FROM 'available' OR
     v_verified_member.is_assignable IS DISTINCT FROM true OR
     v_verified_member.current_workload > v_verified_member.max_capacity THEN
    RAISE EXCEPTION 'POST_MUTATION_VERIFICATION_FAILED: Target developer capacity or availability invariant failed for task %', v_task.identifier;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.audit_logs
    WHERE id = (v_reassign_result->>'audit_event_id')::uuid
      AND action_type = 'TASK_REASSIGNED'
  ) INTO v_audit_exists;

  IF NOT v_audit_exists THEN
    RAISE EXCEPTION 'POST_MUTATION_VERIFICATION_FAILED: Atomic TASK_REASSIGNED audit log could not be verified for task %', v_task.identifier;
  END IF;

  v_verification := jsonb_build_object(
    'trusted_source', 'db_post_mutation_query',
    'verified', true,
    'task_id', p_task_id,
    'identifier', v_task.identifier,
    'persisted_assignee_id', v_verified_task.assignee_id,
    'persisted_updated_at', v_verified_task.updated_at,
    'member_workload_after', v_verified_member.current_workload,
    'member_max_capacity', v_verified_member.max_capacity,
    'audit_event_id', v_reassign_result->'audit_event_id'
  );

  UPDATE public.workflow_steps
  SET status = 'completed',
      output_payload = v_reassign_result,
      verification_result = v_verification,
      executed_at = pg_catalog.now()
  WHERE id = v_step.id;

  RETURN v_reassign_result || jsonb_build_object('verification', v_verification);
END;
$$;

REVOKE ALL ON FUNCTION public.execute_workflow_assignment(UUID, INTEGER, UUID, UUID, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.execute_workflow_assignment(UUID, INTEGER, UUID, UUID, TIMESTAMPTZ) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. HARDENED WORKFLOW STATUS UPDATE RPC (CONTROLLED MUTATION PATH)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.execute_workflow_status_update(
  p_run_id UUID,
  p_step_order INTEGER,
  p_task_id UUID,
  p_new_status public.task_status,
  p_expected_updated_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_role public.user_role;
  v_member_id UUID;
  v_cfg RECORD;
  v_run RECORD;
  v_step RECORD;
  v_incomplete_prereq INTEGER;
  v_planned_task_id UUID;
  v_planned_status public.task_status;
  v_planned_expected_ts TIMESTAMPTZ;
  v_task RECORD;
  v_verified_task RECORD;
  v_audit_id UUID;
  v_verification JSONB;
BEGIN
  v_user_id := auth.uid();
  v_role := public.app_current_user_role();
  v_member_id := public.app_current_user_team_member_id();

  IF v_user_id IS NULL OR NOT public.app_has_active_profile() OR v_role IS NULL OR v_role NOT IN ('manager', 'member') THEN
    RAISE EXCEPTION 'Unauthorized workflow status update';
  END IF;

  SELECT * INTO v_cfg FROM public.workflow_runtime_config WHERE id = true;
  IF NOT FOUND OR v_cfg.live_ai_mutations_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'MUTATION_GATE_LOCKED: Live AI workflow mutations are disabled in database runtime config';
  END IF;

  IF p_task_id IS NULL OR p_new_status IS NULL OR p_expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'STALE_STATE: Non-null task_id, new_status, and expected_updated_at are required';
  END IF;

  SELECT * INTO v_run FROM public.workflow_runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workflow run not found: %', p_run_id;
  END IF;

  IF v_run.initiated_by IS DISTINCT FROM v_user_id OR v_run.approved_by IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Workflow run ownership/approval mismatch';
  END IF;

  IF v_run.status IS DISTINCT FROM 'running' OR
     v_run.requires_confirmation IS DISTINCT FROM true OR
     v_run.confirmed_at IS NULL OR
     v_run.plan_digest IS NULL THEN
    RAISE EXCEPTION 'CONFIRMATION_REQUIRED: Workflow run is not running, confirmed, and bound to a plan digest';
  END IF;

  SELECT * INTO v_step
  FROM public.workflow_steps
  WHERE run_id = p_run_id AND step_order = p_step_order
  FOR UPDATE;

  IF NOT FOUND OR v_step.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'DUPLICATE_OR_INVALID_STEP: Workflow step % is missing or not pending', p_step_order;
  END IF;

  IF v_step.action_id IS DISTINCT FROM 'update_task_status' THEN
    RAISE EXCEPTION 'INVALID_STEP_ACTION: Step % is not an update_task_status action', p_step_order;
  END IF;

  SELECT COUNT(*) INTO v_incomplete_prereq
  FROM public.workflow_steps
  WHERE run_id = p_run_id AND step_order < p_step_order AND status IS DISTINCT FROM 'completed';

  IF v_incomplete_prereq > 0 THEN
    RAISE EXCEPTION 'OUT_OF_ORDER_EXECUTION: Prerequisite steps before step % are incomplete', p_step_order;
  END IF;

  BEGIN
    v_planned_task_id := (v_step.input_payload->>'taskId')::uuid;
    v_planned_status := (v_step.input_payload->>'newStatus')::public.task_status;
    v_planned_expected_ts := (v_step.input_payload->>'expectedUpdatedAt')::timestamptz;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Stored step payload contains malformed status update identifiers';
  END;

  IF v_planned_task_id IS NULL OR v_planned_status IS NULL OR v_planned_expected_ts IS NULL THEN
    RAISE EXCEPTION 'Stored step payload lacks required taskId, newStatus, or expectedUpdatedAt';
  END IF;

  IF p_task_id IS DISTINCT FROM v_planned_task_id OR
     p_new_status IS DISTINCT FROM v_planned_status OR
     p_expected_updated_at IS DISTINCT FROM v_planned_expected_ts THEN
    RAISE EXCEPTION 'PAYLOAD_MISMATCH: Status update arguments do not match approved step payload';
  END IF;

  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found: %', p_task_id;
  END IF;

  IF v_role = 'member' AND (v_member_id IS NULL OR v_task.assignee_id IS DISTINCT FROM v_member_id) THEN
    RAISE EXCEPTION 'Members may only update status on their own assigned tasks';
  END IF;

  IF v_task.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'STALE_STATE: Task % was modified since planning (expected %, actual %)',
      v_task.identifier, p_expected_updated_at, v_task.updated_at;
  END IF;

  IF v_task.status = p_new_status THEN
    RAISE EXCEPTION 'NOOP_STATUS_UPDATE: Task % already has status %', v_task.identifier, p_new_status;
  END IF;

  UPDATE public.tasks
  SET status = p_new_status
  WHERE id = p_task_id;

  SELECT id, status, updated_at INTO v_verified_task FROM public.tasks WHERE id = p_task_id;
  IF NOT FOUND OR v_verified_task.status IS DISTINCT FROM p_new_status THEN
    RAISE EXCEPTION 'POST_MUTATION_VERIFICATION_FAILED: Status update did not persist';
  END IF;

  SELECT id INTO v_audit_id
  FROM public.audit_logs
  WHERE actor_id = v_user_id
    AND action_type = 'TASK_STATUS_UPDATED'
    AND target_id = v_task.identifier
    AND payload_diff->>'task_id' = p_task_id::text
    AND payload_diff->>'new_status' = p_new_status::text
    AND timestamp >= pg_catalog.now()
  ORDER BY timestamp DESC
  LIMIT 1;

  IF v_audit_id IS NULL THEN
    RAISE EXCEPTION 'POST_MUTATION_VERIFICATION_FAILED: Atomic TASK_STATUS_UPDATED audit log could not be verified for task %', v_task.identifier;
  END IF;

  v_verification := jsonb_build_object(
    'trusted_source', 'db_post_mutation_query',
    'verified', true,
    'task_id', p_task_id,
    'identifier', v_task.identifier,
    'previous_status', v_task.status,
    'persisted_status', v_verified_task.status,
    'persisted_updated_at', v_verified_task.updated_at,
    'audit_event_id', v_audit_id
  );

  UPDATE public.workflow_steps
  SET status = 'completed',
      output_payload = jsonb_build_object(
        'id', p_task_id,
        'identifier', v_task.identifier,
        'previous_status', v_task.status,
        'status', v_verified_task.status,
        'audit_event_id', v_audit_id
      ),
      verification_result = v_verification,
      executed_at = pg_catalog.now()
  WHERE id = v_step.id;

  RETURN jsonb_build_object(
    'success', true,
    'task_id', p_task_id,
    'identifier', v_task.identifier,
    'status', v_verified_task.status,
    'audit_event_id', v_audit_id,
    'verification', v_verification
  );
END;
$$;

REVOKE ALL ON FUNCTION public.execute_workflow_status_update(UUID, INTEGER, UUID, public.task_status, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.execute_workflow_status_update(UUID, INTEGER, UUID, public.task_status, TIMESTAMPTZ) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. HARDENED STEP RESULT & VERIFICATION RECORDER (NO MUTATION BYPASS)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_workflow_step_result(
  p_run_id UUID,
  p_step_order INTEGER,
  p_status public.workflow_step_status,
  p_output_payload JSONB,
  p_verification_result JSONB DEFAULT NULL,
  p_error_message TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_role public.user_role;
  v_run RECORD;
  v_step RECORD;
  v_incomplete_prereq INTEGER;
  v_mut_step RECORD;
  v_live_task RECORD;
  v_live_member RECORD;
  v_unverified_mutations INTEGER := 0;
  v_verified_assignments INTEGER := 0;
  v_verified_status_updates INTEGER := 0;
  v_step_audit_exists BOOLEAN := false;
  v_trusted_verification JSONB;
BEGIN
  v_user_id := auth.uid();
  v_role := public.app_current_user_role();

  IF v_user_id IS NULL OR NOT public.app_has_active_profile() OR v_role IS NULL OR v_role = 'viewer' THEN
    RAISE EXCEPTION 'Unauthorized workflow step update';
  END IF;

  IF p_status NOT IN ('completed', 'failed', 'skipped') THEN
    RAISE EXCEPTION 'INVALID_STEP_TRANSITION: Target status must be completed, failed, or skipped';
  END IF;

  SELECT * INTO v_run FROM public.workflow_runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workflow run not found: %', p_run_id;
  END IF;

  IF v_run.initiated_by IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Workflow run step update denied for non-owner';
  END IF;

  IF v_run.status IS DISTINCT FROM 'running' THEN
    RAISE EXCEPTION 'Workflow run is not in running state (current: %)', v_run.status;
  END IF;

  SELECT * INTO v_step
  FROM public.workflow_steps
  WHERE run_id = p_run_id AND step_order = p_step_order
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workflow step % not found for run %', p_step_order, p_run_id;
  END IF;

  IF v_step.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'INVALID_STEP_TRANSITION: Step % is already % and cannot be modified', p_step_order, v_step.status;
  END IF;

  -- Enforce sequential prerequisite completion before completing/skipping a step
  IF p_status IN ('completed', 'skipped') THEN
    SELECT COUNT(*) INTO v_incomplete_prereq
    FROM public.workflow_steps
    WHERE run_id = p_run_id
      AND step_order < p_step_order
      AND status IS DISTINCT FROM 'completed';

    IF v_incomplete_prereq > 0 THEN
      RAISE EXCEPTION 'OUT_OF_ORDER_EXECUTION: % prerequisite step(s) before step % are incomplete', v_incomplete_prereq, p_step_order;
    END IF;
  END IF;

  -- Block generic step completion/overwriting on mutating actions
  IF v_step.mutates_state OR v_step.action_id IN ('assign_task', 'reassign_task', 'update_task_status') THEN
    IF p_status IS DISTINCT FROM 'failed' THEN
      RAISE EXCEPTION 'FORBIDDEN_MUTATION_BYPASS: Mutating step % (%) cannot be marked % via record_workflow_step_result', p_step_order, v_step.action_id, p_status;
    END IF;
    v_trusted_verification := jsonb_build_object(
      'trusted_source', 'db_step_failure_recorder',
      'verified', false,
      'error_message', p_error_message
    );
  ELSIF v_step.action_id = 'verify_workflow_outcomes' AND p_status = 'completed' THEN
    -- Authoritative database-side verification: ignore caller verification claims
    SELECT COUNT(*) INTO v_unverified_mutations
    FROM public.workflow_steps
    WHERE run_id = p_run_id
      AND (mutates_state = true OR action_id IN ('assign_task', 'reassign_task', 'update_task_status'))
      AND (
        status IS DISTINCT FROM 'completed'
        OR verification_result->>'trusted_source' IS DISTINCT FROM 'db_post_mutation_query'
        OR COALESCE((verification_result->>'verified')::boolean, false) IS DISTINCT FROM true
      );

    IF v_unverified_mutations > 0 THEN
      RAISE EXCEPTION 'VERIFICATION_FAILED: % mutating step(s) in run % are incomplete or lack trusted DB verification', v_unverified_mutations, p_run_id;
    END IF;

    FOR v_mut_step IN
      SELECT * FROM public.workflow_steps
      WHERE run_id = p_run_id AND action_id IN ('assign_task', 'reassign_task')
    LOOP
      SELECT id, assignee_id INTO v_live_task
      FROM public.tasks
      WHERE id = (v_mut_step.input_payload->>'taskId')::uuid;

      IF NOT FOUND OR v_live_task.assignee_id IS DISTINCT FROM (v_mut_step.input_payload->>'newAssigneeId')::uuid THEN
        RAISE EXCEPTION 'VERIFICATION_FAILED: Persisted task assignee does not match step % expectation', v_mut_step.step_order;
      END IF;

      SELECT id, availability, is_assignable, max_capacity, current_workload INTO v_live_member
      FROM public.team_members_with_workload
      WHERE id = v_live_task.assignee_id;

      IF NOT FOUND OR
         v_live_member.availability IS DISTINCT FROM 'available' OR
         v_live_member.is_assignable IS DISTINCT FROM true OR
         v_live_member.current_workload > v_live_member.max_capacity THEN
        RAISE EXCEPTION 'VERIFICATION_FAILED: Target developer capacity or availability invariant failed for step %', v_mut_step.step_order;
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.audit_logs
        WHERE id = (v_mut_step.verification_result->>'audit_event_id')::uuid
          AND action_type = 'TASK_REASSIGNED'
      ) INTO v_step_audit_exists;

      IF NOT v_step_audit_exists THEN
        RAISE EXCEPTION 'VERIFICATION_FAILED: Assignment audit event missing for step %', v_mut_step.step_order;
      END IF;

      v_verified_assignments := v_verified_assignments + 1;
    END LOOP;

    FOR v_mut_step IN
      SELECT * FROM public.workflow_steps
      WHERE run_id = p_run_id AND action_id = 'update_task_status'
    LOOP
      SELECT id, status, assignee_id INTO v_live_task
      FROM public.tasks
      WHERE id = (v_mut_step.input_payload->>'taskId')::uuid;

      IF NOT FOUND OR v_live_task.status IS DISTINCT FROM (v_mut_step.input_payload->>'newStatus')::public.task_status THEN
        RAISE EXCEPTION 'VERIFICATION_FAILED: Persisted task status does not match step % expectation', v_mut_step.step_order;
      END IF;

      IF (v_mut_step.input_payload->>'previousStatus') = 'completed' AND
         v_live_task.status IS DISTINCT FROM 'completed' AND
         v_live_task.assignee_id IS NOT NULL THEN
        SELECT id, availability, is_assignable, max_capacity, current_workload INTO v_live_member
        FROM public.team_members_with_workload
        WHERE id = v_live_task.assignee_id;

        IF NOT FOUND OR
           v_live_member.availability IS DISTINCT FROM 'available' OR
           v_live_member.is_assignable IS DISTINCT FROM true OR
           v_live_member.current_workload > v_live_member.max_capacity THEN
          RAISE EXCEPTION 'VERIFICATION_FAILED: Reopened task assignee capacity or availability invariant failed for step %', v_mut_step.step_order;
        END IF;
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.audit_logs
        WHERE id = (v_mut_step.verification_result->>'audit_event_id')::uuid
          AND action_type = 'TASK_STATUS_UPDATED'
      ) INTO v_step_audit_exists;

      IF NOT v_step_audit_exists THEN
        RAISE EXCEPTION 'VERIFICATION_FAILED: Status update audit event missing for step %', v_mut_step.step_order;
      END IF;

      v_verified_status_updates := v_verified_status_updates + 1;
    END LOOP;

    v_trusted_verification := jsonb_build_object(
      'trusted_source', 'db_sql_verifier',
      'verified', true,
      'verified_assignments', v_verified_assignments,
      'verified_status_updates', v_verified_status_updates,
      'verified_at', pg_catalog.now()
    );
  ELSE
    -- Read/report step: caller-supplied outputs are never elevated to DB-verified facts
    v_trusted_verification := jsonb_build_object(
      'trusted_source', 'caller_reported_read_step',
      'independently_verified', false,
      'verified', false,
      'recorded_status', p_status,
      'recorded_at', pg_catalog.now(),
      'caller_notes_ignored_for_trust', true
    );
  END IF;

  UPDATE public.workflow_steps
  SET status = p_status,
      output_payload = COALESCE(p_output_payload, '{}'::jsonb),
      verification_result = v_trusted_verification,
      error_message = p_error_message,
      executed_at = pg_catalog.now()
  WHERE id = v_step.id;

  RETURN jsonb_build_object(
    'success', true,
    'run_id', p_run_id,
    'step_order', p_step_order,
    'status', p_status,
    'verification', v_trusted_verification
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_workflow_step_result(UUID, INTEGER, public.workflow_step_status, JSONB, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_workflow_step_result(UUID, INTEGER, public.workflow_step_status, JSONB, JSONB, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. HARDENED RUN FINALIZATION RPC (DERIVED DB EVIDENCE, SINGLE TERMINAL AUDIT)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.finalize_workflow_run(
  p_run_id UUID,
  p_status public.workflow_status,
  p_verification_report JSONB,
  p_error_message TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_role public.user_role;
  v_run RECORD;
  v_total_steps INTEGER := 0;
  v_completed_steps INTEGER := 0;
  v_failed_steps INTEGER := 0;
  v_skipped_steps INTEGER := 0;
  v_pending_steps INTEGER := 0;
  v_mutating_steps INTEGER := 0;
  v_verified_mutating_steps INTEGER := 0;
  v_max_mutation_order INTEGER := 0;
  v_verifier_order INTEGER := 0;
  v_has_trusted_verifier BOOLEAN := false;
  v_audit_ids JSONB;
  v_trusted_report JSONB;
  v_audit_id UUID;
BEGIN
  v_user_id := auth.uid();
  v_role := public.app_current_user_role();

  IF v_user_id IS NULL OR NOT public.app_has_active_profile() OR v_role IS NULL OR v_role = 'viewer' THEN
    RAISE EXCEPTION 'Unauthorized workflow run finalization';
  END IF;

  IF p_status NOT IN ('completed', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'INVALID_TERMINAL_STATUS: Final status must be completed, failed, or cancelled (got %)', p_status;
  END IF;

  SELECT * INTO v_run FROM public.workflow_runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workflow run not found: %', p_run_id;
  END IF;

  IF v_run.initiated_by IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Workflow run finalization denied for non-owner';
  END IF;

  IF v_run.status IS DISTINCT FROM 'running' OR v_run.completed_at IS NOT NULL THEN
    RAISE EXCEPTION 'ALREADY_FINALIZED: Workflow run % is already finalized with status %', p_run_id, v_run.status;
  END IF;

  -- On failed/cancelled runs, explicitly transition unexecuted pending/running steps to skipped
  -- while preserving already-completed (committed) and failed steps for accurate partial-execution reporting.
  IF p_status IN ('failed', 'cancelled') THEN
    UPDATE public.workflow_steps
    SET status = 'skipped',
        error_message = COALESCE(error_message, 'Halted prior to execution due to terminal workflow status: ' || p_status::text),
        executed_at = COALESCE(executed_at, pg_catalog.now())
    WHERE run_id = p_run_id
      AND status IN ('pending', 'running');
  END IF;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE status = 'completed'),
    COUNT(*) FILTER (WHERE status = 'failed'),
    COUNT(*) FILTER (WHERE status = 'skipped'),
    COUNT(*) FILTER (WHERE status IN ('pending', 'running')),
    COUNT(*) FILTER (WHERE mutates_state = true OR action_id IN ('assign_task', 'reassign_task', 'update_task_status')),
    COUNT(*) FILTER (
      WHERE (mutates_state = true OR action_id IN ('assign_task', 'reassign_task', 'update_task_status'))
        AND status = 'completed'
        AND verification_result->>'trusted_source' = 'db_post_mutation_query'
        AND COALESCE((verification_result->>'verified')::boolean, false) = true
    ),
    COALESCE(MAX(step_order) FILTER (WHERE mutates_state = true OR action_id IN ('assign_task', 'reassign_task', 'update_task_status')), 0),
    COALESCE(MAX(step_order) FILTER (WHERE action_id = 'verify_workflow_outcomes'), 0),
    EXISTS (
      SELECT 1 FROM public.workflow_steps vs
      WHERE vs.run_id = p_run_id
        AND vs.action_id = 'verify_workflow_outcomes'
        AND vs.status = 'completed'
        AND vs.verification_result->>'trusted_source' = 'db_sql_verifier'
        AND COALESCE((vs.verification_result->>'verified')::boolean, false) = true
    )
  INTO
    v_total_steps,
    v_completed_steps,
    v_failed_steps,
    v_skipped_steps,
    v_pending_steps,
    v_mutating_steps,
    v_verified_mutating_steps,
    v_max_mutation_order,
    v_verifier_order,
    v_has_trusted_verifier
  FROM public.workflow_steps
  WHERE run_id = p_run_id;

  IF p_status = 'completed' THEN
    IF v_total_steps = 0 OR v_pending_steps > 0 OR v_failed_steps > 0 OR v_skipped_steps > 0 OR v_completed_steps IS DISTINCT FROM v_total_steps THEN
      RAISE EXCEPTION 'PREMATURE_COMPLETION_DENIED: Cannot finalize run as completed (%/% completed, % pending, % failed, % skipped)',
        v_completed_steps, v_total_steps, v_pending_steps, v_failed_steps, v_skipped_steps;
    END IF;

    IF v_mutating_steps > 0 THEN
      IF v_run.requires_confirmation IS DISTINCT FROM true OR
         v_run.confirmed_at IS NULL OR
         v_run.approved_by IS DISTINCT FROM v_user_id OR
         v_run.plan_digest IS NULL THEN
        RAISE EXCEPTION 'CONFIRMATION_REQUIRED: Mutating workflow lacks trusted confirmation metadata';
      END IF;

      IF v_verified_mutating_steps IS DISTINCT FROM v_mutating_steps OR
         NOT v_has_trusted_verifier OR
         v_verifier_order <= v_max_mutation_order THEN
        RAISE EXCEPTION 'UNVERIFIED_MUTATION_COMPLETION_DENIED: Mutating run lacks trusted DB post-mutation or ordered SQL verifier evidence';
      END IF;
    END IF;
  END IF;

  SELECT COALESCE(jsonb_agg(verification_result->'audit_event_id') FILTER (WHERE verification_result ? 'audit_event_id'), '[]'::jsonb)
  INTO v_audit_ids
  FROM public.workflow_steps
  WHERE run_id = p_run_id;

  -- Derive authoritative verification report from persisted DB evidence
  v_trusted_report := jsonb_build_object(
    'trusted_source', 'db_finalize_workflow_run',
    'run_id', p_run_id,
    'run_number', v_run.run_number,
    'terminal_status', p_status,
    'canonical_plan_digest', v_run.plan_digest,
    'snapshot_digest', v_run.snapshot_digest,
    'total_steps', v_total_steps,
    'completed_steps', v_completed_steps,
    'failed_steps', v_failed_steps,
    'skipped_steps', v_skipped_steps,
    'pending_steps', v_pending_steps,
    'mutating_steps', v_mutating_steps,
    'committed_mutating_steps', v_verified_mutating_steps,
    'verified_mutating_steps', v_verified_mutating_steps,
    'trusted_sql_verifier_passed', v_has_trusted_verifier,
    'independent_db_verification_scope', CASE
      WHEN v_mutating_steps > 0 AND v_verified_mutating_steps = v_mutating_steps AND v_has_trusted_verifier THEN 'mutations_and_post_state_verified'
      WHEN v_mutating_steps > 0 AND v_verified_mutating_steps > 0 THEN 'partial_mutations_committed_before_halt'
      WHEN v_mutating_steps > 0 THEN 'unverified_or_halted_mutations'
      ELSE 'caller_reported_read_only_no_db_mutations'
    END,
    'audit_event_ids', v_audit_ids,
    'finalized_at', pg_catalog.now(),
    'client_report_summary', CASE
      WHEN jsonb_typeof(p_verification_report) = 'object' THEN p_verification_report->'summaryLines'
      ELSE NULL
    END
  );

  UPDATE public.workflow_runs
  SET status = p_status,
      verification_report = v_trusted_report,
      error_message = p_error_message,
      completed_at = pg_catalog.now()
  WHERE id = p_run_id;

  v_audit_id := public.log_audit_event(
    CASE
      WHEN p_status = 'completed' THEN 'WORKFLOW_RUN_COMPLETED'
      WHEN p_status = 'cancelled' THEN 'WORKFLOW_RUN_CANCELLED'
      ELSE 'WORKFLOW_RUN_FAILED'
    END,
    'workflow_run',
    v_run.run_number::text,
    jsonb_build_object(
      'run_id', p_run_id,
      'run_number', v_run.run_number,
      'status', p_status,
      'completed_steps', v_completed_steps,
      'total_steps', v_total_steps,
      'verified_mutating_steps', v_verified_mutating_steps,
      'error_message', p_error_message
    ),
    CASE WHEN p_status = 'completed' THEN 'SUCCESS' ELSE 'FAILED' END
  );

  RETURN jsonb_build_object(
    'success', true,
    'run_id', p_run_id,
    'run_number', v_run.run_number,
    'status', p_status,
    'verification_report', v_trusted_report,
    'audit_event_id', v_audit_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_workflow_run(UUID, public.workflow_status, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_workflow_run(UUID, public.workflow_status, JSONB, TEXT) TO authenticated;

-- Migration-time self-check verifying pgcrypto digest() and hmac() resolve cleanly
DO $$
DECLARE
  v_digest TEXT;
  v_hmac TEXT;
BEGIN
  SET LOCAL search_path = pg_catalog, public, extensions, pg_temp;
  v_digest := public.compute_canonical_workflow_digest(
    '0000000000000000',
    '[{"step_order":1,"action_id":"query_tasks","input_payload":{}}]'::jsonb
  );
  v_hmac := encode(hmac('self-check'::text, '0123456789abcdef0123456789abcdef'::text, 'sha256'::text), 'hex');
  IF length(v_digest) <> 64 OR length(v_hmac) <> 64 THEN
    RAISE EXCEPTION 'Phase 3 pgcrypto verification failed';
  END IF;
END
$$;

COMMIT;
