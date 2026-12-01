-- ============================================================================
-- IntentFlow OS · Phase 2 Incremental Least-Privilege Grants & Audit Integrity
-- SpectoV SNH'26 (Problem ID: SNH-WD-05)
-- ============================================================================
-- Idempotent incremental migration wrapped in an explicit transaction.
-- Do NOT rerun 20261130_phase2_init.sql against the live database.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. LEAST-PRIVILEGE SCHEMA, TABLE & EXPLICIT COLUMN-LEVEL GRANTS
-- ----------------------------------------------------------------------------
-- First revoke table-level privileges, then explicitly inspect and revoke any
-- independently granted column-level privileges from information_schema.column_privileges
-- before re-granting the minimum privileges required by the application.

REVOKE ALL ON TABLE
  public.profiles,
  public.team_members,
  public.team_members_with_workload,
  public.projects,
  public.tasks,
  public.workflow_runs,
  public.workflow_steps,
  public.audit_logs
FROM PUBLIC, anon, authenticated;

-- Explicitly inspect and revoke any pre-existing column-level privileges
-- across all workspace tables/views for PUBLIC, anon, and authenticated.
DO $$
DECLARE
  v_col_priv RECORD;
  v_grantee_sql TEXT;
BEGIN
  FOR v_col_priv IN
    SELECT
      table_schema,
      table_name,
      column_name,
      grantee,
      privilege_type
    FROM information_schema.column_privileges
    WHERE table_schema = 'public'
      AND table_name IN (
        'profiles',
        'team_members',
        'team_members_with_workload',
        'projects',
        'tasks',
        'workflow_runs',
        'workflow_steps',
        'audit_logs'
      )
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')
      AND privilege_type IN ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
  LOOP
    v_grantee_sql := CASE
      WHEN v_col_priv.grantee = 'PUBLIC' THEN 'PUBLIC'
      ELSE format('%I', v_col_priv.grantee)
    END;

    EXECUTE format(
      'REVOKE %s (%I) ON TABLE %I.%I FROM %s',
      v_col_priv.privilege_type,
      v_col_priv.column_name,
      v_col_priv.table_schema,
      v_col_priv.table_name,
      v_grantee_sql
    );
  END LOOP;
END
$$;

-- Defensive explicit column-level revocations on protected columns
REVOKE INSERT, UPDATE, REFERENCES (
  id,
  email,
  role,
  team_member_id,
  full_name,
  created_at,
  updated_at
) ON TABLE public.profiles FROM PUBLIC, anon, authenticated;

REVOKE INSERT, UPDATE, REFERENCES (
  id,
  identifier,
  project_id,
  assignee_id,
  created_at,
  updated_at,
  title,
  description,
  priority,
  status,
  due_date,
  estimated_hours
) ON TABLE public.tasks FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA public TO authenticated;

-- Read-only SELECT across workspace tables and derived workload view
-- (Row visibility remains gated by RLS app_has_active_profile())
GRANT SELECT ON TABLE
  public.profiles,
  public.team_members,
  public.team_members_with_workload,
  public.projects,
  public.tasks,
  public.workflow_runs,
  public.workflow_steps,
  public.audit_logs
TO authenticated;

-- Profiles: authenticated users may update only full_name on their own row
-- (RLS profiles_update_self_authenticated + trg_protect_profile_fields enforce ownership/immutability)
GRANT UPDATE (full_name) ON TABLE public.profiles TO authenticated;

-- Tasks: NO broad INSERT/DELETE grants and NO UPDATE grant on id, identifier,
-- project_id, assignee_id, created_at, or updated_at (updated_at is database-managed).
-- Role-specific column restrictions between Manager and Member are enforced by
-- RLS (tasks_update_authenticated) and trigger (trg_enforce_task_column_permissions).
GRANT UPDATE (
  title,
  description,
  priority,
  status,
  due_date,
  estimated_hours
) ON TABLE public.tasks TO authenticated;

-- Verify post-migration column-level privilege state fails closed if any unexpected grant remains
DO $$
DECLARE
  v_unexpected_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_unexpected_count
  FROM information_schema.column_privileges
  WHERE table_schema = 'public'
    AND table_name IN (
      'profiles',
      'team_members',
      'team_members_with_workload',
      'projects',
      'tasks',
      'workflow_runs',
      'workflow_steps',
      'audit_logs'
    )
    AND (
      grantee IN ('PUBLIC', 'anon')
      OR (
        grantee = 'authenticated'
        AND NOT (
          (table_name = 'profiles' AND privilege_type = 'UPDATE' AND column_name = 'full_name')
          OR (
            table_name = 'tasks'
            AND privilege_type = 'UPDATE'
            AND column_name IN ('title', 'description', 'priority', 'status', 'due_date', 'estimated_hours')
          )
          OR privilege_type = 'SELECT'
        )
      )
    );

  IF v_unexpected_count > 0 THEN
    RAISE EXCEPTION 'Unexpected column-level privileges remain after Phase 2 grant hardening (count=%)', v_unexpected_count;
  END IF;
END
$$;

-- Note: team_members, team_members_with_workload, projects, audit_logs,
-- workflow_runs, and workflow_steps remain strictly SELECT-only for authenticated.

-- ----------------------------------------------------------------------------
-- 2. HARDENED TRANSACTIONAL REASSIGNMENT RPC (NO SERVICE_ROLE BYPASS)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.reassign_task(
  p_task_id UUID,
  p_new_assignee_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_role public.user_role;
  v_task RECORD;
  v_assignee RECORD;
  v_current_workload INTEGER;
  v_audit_id UUID;
  v_diff JSONB;
BEGIN
  -- 1. Strict authenticated Manager authorization (fail-closed NULL check, no service_role exception)
  v_role := public.app_current_user_role();
  IF v_role IS NULL OR v_role IS DISTINCT FROM 'manager' THEN
    RAISE EXCEPTION 'Only workspace Managers can reassign tasks';
  END IF;

  -- 2. Lock target task for atomic update
  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found: %', p_task_id;
  END IF;

  -- 3. If assigning to a developer, validate eligibility, availability & capacity
  IF p_new_assignee_id IS NOT NULL THEN
    SELECT * INTO v_assignee FROM public.team_members WHERE id = p_new_assignee_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Target team member not found: %', p_new_assignee_id;
    END IF;

    IF NOT v_assignee.is_assignable THEN
      RAISE EXCEPTION 'Target team member (%) is not eligible for task assignments', v_assignee.name;
    END IF;

    IF v_assignee.availability IS DISTINCT FROM 'available' THEN
      RAISE EXCEPTION 'Cannot assign task: Developer % is not available (current status: %)',
        v_assignee.name, v_assignee.availability;
    END IF;

    SELECT COUNT(*) INTO v_current_workload
    FROM public.tasks
    WHERE assignee_id = p_new_assignee_id AND status != 'completed';

    IF v_task.status != 'completed' AND v_task.assignee_id IS DISTINCT FROM p_new_assignee_id THEN
      IF (v_current_workload + 1) > v_assignee.max_capacity THEN
        RAISE EXCEPTION 'Cannot assign task: Developer % has reached maximum capacity (% of % tasks)',
          v_assignee.name, v_current_workload, v_assignee.max_capacity;
      END IF;
    END IF;
  END IF;

  -- 4. Prepare trusted before/after audit payload diff
  v_diff := jsonb_build_object(
    'task_id', p_task_id,
    'identifier', v_task.identifier,
    'previous_assignee_id', v_task.assignee_id,
    'new_assignee_id', p_new_assignee_id,
    'before', jsonb_build_object('assignee_id', v_task.assignee_id),
    'after', jsonb_build_object('assignee_id', p_new_assignee_id)
  );

  -- 5. Mark controlled reassignment context for the duration of this update
  PERFORM set_config('app.in_controlled_reassign', 'true', true);

  -- 6. Perform task update with database-controlled updated_at
  UPDATE public.tasks
  SET assignee_id = p_new_assignee_id,
      updated_at = pg_catalog.now()
  WHERE id = p_task_id;

  -- Reset controlled reassignment context flag
  PERFORM set_config('app.in_controlled_reassign', 'false', true);

  -- 7. Record audit log in the same atomic transaction
  v_audit_id := public.log_audit_event(
    'TASK_REASSIGNED',
    'task',
    v_task.identifier,
    v_diff,
    'SUCCESS'
  );

  RETURN jsonb_build_object(
    'success', true,
    'task_id', p_task_id,
    'identifier', v_task.identifier,
    'new_assignee_id', p_new_assignee_id,
    'audit_event_id', v_audit_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reassign_task(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reassign_task(UUID, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. TRUSTED BEFORE/AFTER TASK AUDIT TRAIL (NO DUPLICATE EVENTS)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trg_fn_audit_task_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_before JSONB := '{}'::jsonb;
  v_after JSONB := '{}'::jsonb;
  v_action_type TEXT;
  v_payload JSONB;
BEGIN
  -- Do not audit during seed initialization
  IF session_user IN ('postgres', 'supabase_admin') AND
     current_setting('app.seed_mode', true) = 'true' THEN
    RETURN NEW;
  END IF;

  -- Reassignments are audited atomically by reassign_task(); avoid duplicate audit entries
  IF current_setting('app.in_controlled_reassign', true) = 'true' THEN
    RETURN NEW;
  END IF;

  IF NEW.title IS DISTINCT FROM OLD.title THEN
    v_before := v_before || jsonb_build_object('title', OLD.title);
    v_after := v_after || jsonb_build_object('title', NEW.title);
  END IF;

  IF NEW.description IS DISTINCT FROM OLD.description THEN
    v_before := v_before || jsonb_build_object('description', OLD.description);
    v_after := v_after || jsonb_build_object('description', NEW.description);
  END IF;

  IF NEW.priority IS DISTINCT FROM OLD.priority THEN
    v_before := v_before || jsonb_build_object('priority', OLD.priority);
    v_after := v_after || jsonb_build_object('priority', NEW.priority);
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_before := v_before || jsonb_build_object('status', OLD.status);
    v_after := v_after || jsonb_build_object('status', NEW.status);
  END IF;

  IF NEW.due_date IS DISTINCT FROM OLD.due_date THEN
    v_before := v_before || jsonb_build_object('due_date', OLD.due_date);
    v_after := v_after || jsonb_build_object('due_date', NEW.due_date);
  END IF;

  IF NEW.estimated_hours IS DISTINCT FROM OLD.estimated_hours THEN
    v_before := v_before || jsonb_build_object('estimated_hours', OLD.estimated_hours);
    v_after := v_after || jsonb_build_object('estimated_hours', NEW.estimated_hours);
  END IF;

  -- Skip if no audited business field changed
  IF v_before = '{}'::jsonb THEN
    RETURN NEW;
  END IF;

  -- Preserve TASK_STATUS_UPDATED action type for status-only updates
  IF v_before = jsonb_build_object('status', OLD.status) THEN
    v_action_type := 'TASK_STATUS_UPDATED';
    v_payload := jsonb_build_object(
      'task_id', NEW.id,
      'identifier', NEW.identifier,
      'previous_status', OLD.status,
      'new_status', NEW.status,
      'before', v_before,
      'after', v_after
    );
  ELSE
    v_action_type := 'TASK_UPDATED';
    v_payload := jsonb_build_object(
      'task_id', NEW.id,
      'identifier', NEW.identifier,
      'before', v_before,
      'after', v_after
    );
  END IF;

  PERFORM public.log_audit_event(
    v_action_type,
    'task',
    NEW.identifier,
    v_payload,
    'SUCCESS'
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_fn_audit_task_changes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_task_status_change ON public.tasks;
DROP TRIGGER IF EXISTS trg_audit_task_changes ON public.tasks;
CREATE TRIGGER trg_audit_task_changes
  AFTER UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_audit_task_changes();

COMMIT;
