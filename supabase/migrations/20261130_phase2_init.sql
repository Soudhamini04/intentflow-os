-- ============================================================================
-- IntentFlow OS · Phase 2 Database Schema & Security Migration
-- SpectoV SNH'26 (Problem ID: SNH-WD-05)
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ENUMS
-- ----------------------------------------------------------------------------

DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('manager', 'member', 'viewer');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE public.team_availability AS ENUM ('available', 'busy', 'unavailable');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE public.priority_level AS ENUM ('urgent', 'high', 'medium', 'low');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE public.task_status AS ENUM ('backlog', 'todo', 'in_progress', 'in_review', 'completed');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE public.workflow_status AS ENUM ('pending', 'planning', 'running', 'completed', 'failed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE public.workflow_step_status AS ENUM ('pending', 'running', 'completed', 'failed', 'skipped');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- ----------------------------------------------------------------------------
-- 2. APPLICATION TABLES
-- ----------------------------------------------------------------------------

-- Team Members Table (Workspace Assignees & Capacity)
CREATE TABLE IF NOT EXISTS public.team_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  title TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  initials VARCHAR(5) NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  department TEXT NOT NULL,
  availability public.team_availability NOT NULL DEFAULT 'available',
  max_capacity INTEGER NOT NULL DEFAULT 4 CHECK (max_capacity > 0),
  is_assignable BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Profiles Table (Auth User Identity & Authorization Roles)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role public.user_role NOT NULL DEFAULT 'viewer',
  team_member_id UUID REFERENCES public.team_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Projects Table
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  lead_id UUID REFERENCES public.team_members(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('planning', 'in_progress', 'completed')),
  priority public.priority_level NOT NULL DEFAULT 'medium',
  start_date DATE NOT NULL,
  target_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tasks Table
CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  assignee_id UUID REFERENCES public.team_members(id) ON DELETE SET NULL,
  priority public.priority_level NOT NULL DEFAULT 'medium',
  status public.task_status NOT NULL DEFAULT 'todo',
  due_date DATE NOT NULL,
  estimated_hours INTEGER NOT NULL DEFAULT 8 CHECK (estimated_hours >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Workflow Runs Table (Future Autonomous Execution Scaffolding)
CREATE TABLE IF NOT EXISTS public.workflow_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_number BIGSERIAL UNIQUE,
  objective TEXT NOT NULL,
  status public.workflow_status NOT NULL DEFAULT 'pending',
  initiated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

-- Workflow Steps Table (Multi-step DAG Trace Execution)
CREATE TABLE IF NOT EXISTS public.workflow_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.workflow_runs(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL,
  action_name TEXT NOT NULL,
  status public.workflow_step_status NOT NULL DEFAULT 'pending',
  input_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_payload JSONB,
  error_message TEXT,
  executed_at TIMESTAMPTZ
);

-- Audit Logs Table (Append-Only Event Ledger)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email TEXT,
  actor_role TEXT,
  action_type TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  payload_diff JSONB NOT NULL DEFAULT '{}'::jsonb,
  outcome_status TEXT NOT NULL DEFAULT 'SUCCESS'
);

-- ----------------------------------------------------------------------------
-- 3. INDEXES
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON public.tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee_id ON public.tasks(assignee_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON public.tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON public.tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON public.audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_workflow_steps_run_id ON public.workflow_steps(run_id);

-- ----------------------------------------------------------------------------
-- 4. VIEWS (DERIVED WORKLOAD WITH ZERO COUNTER DRIFT)
-- ----------------------------------------------------------------------------

-- Workload is defined consistently as all assigned non-completed tasks (including backlog, todo, in_progress, in_review)
CREATE OR REPLACE VIEW public.team_members_with_workload
WITH (security_invoker = true) AS
SELECT
  tm.id,
  tm.name,
  tm.title,
  tm.email,
  tm.initials,
  tm.timezone,
  tm.department,
  tm.availability,
  tm.max_capacity,
  tm.is_assignable,
  tm.created_at,
  tm.updated_at,
  COALESCE(
    COUNT(t.id) FILTER (WHERE t.status != 'completed'),
    0
  )::integer AS current_workload
FROM public.team_members tm
LEFT JOIN public.tasks t ON t.assignee_id = tm.id
GROUP BY tm.id;

-- ----------------------------------------------------------------------------
-- 5. SAFE SECURITY DEFINER ROLE HELPERS
-- ----------------------------------------------------------------------------

-- Safe helper to check if caller has an existing profile in public.profiles
CREATE OR REPLACE FUNCTION public.app_has_active_profile()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.app_has_active_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_has_active_profile() TO authenticated;

-- Safe helper to get current caller's authorization role without recursive RLS
CREATE OR REPLACE FUNCTION public.app_current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.app_current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_current_user_role() TO authenticated;

-- Safe helper to get current caller's linked team_member_id
CREATE OR REPLACE FUNCTION public.app_current_user_team_member_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT team_member_id FROM public.profiles WHERE id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.app_current_user_team_member_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_current_user_team_member_id() TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. SECURITY TRIGGERS
-- ----------------------------------------------------------------------------

-- Trigger to protect immutable profile fields and prevent role escalation
CREATE OR REPLACE FUNCTION public.trg_fn_protect_profile_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  -- Allow genuine database administrators (e.g., via direct SQL Editor/CLI without web JWT) and service_role
  IF (session_user IN ('postgres', 'supabase_admin') AND
      current_user IN ('postgres', 'supabase_admin') AND
      COALESCE(current_setting('request.jwt.claim.role', true), '') NOT IN ('authenticated', 'anon')) OR
     COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role' THEN
    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
  END IF;

  -- Block any unauthorized modification to identity (id), role, team_member_id, email, or created_at
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Profile identity (id) cannot be modified';
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Authorization role cannot be modified directly (role escalation prohibited)';
  END IF;

  IF NEW.team_member_id IS DISTINCT FROM OLD.team_member_id THEN
    RAISE EXCEPTION 'Profile team member link (team_member_id) cannot be modified directly';
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Profile email cannot be modified directly';
  END IF;

  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Profile creation timestamp (created_at) cannot be modified';
  END IF;

  -- Only full_name is user-mutable; updated_at is always database-managed
  NEW.updated_at = pg_catalog.now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_fn_protect_profile_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_profile_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_protect_profile_fields();

-- Trigger to prevent Members from modifying unauthorized columns on tasks
CREATE OR REPLACE FUNCTION public.trg_fn_enforce_task_column_permissions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_role public.user_role;
  v_member_id UUID;
  v_is_service_role BOOLEAN;
BEGIN
  -- Trusted administrators bypass column restrictions
  IF session_user IN ('postgres', 'supabase_admin') THEN
    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
  END IF;

  v_is_service_role := (COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role');
  IF v_is_service_role THEN
    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
  END IF;

  v_role := public.app_current_user_role();
  v_member_id := public.app_current_user_team_member_id();

  -- Fail-closed check: missing profile must never authorize mutations
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Authentication profile required to modify tasks';
  END IF;

  -- Managers can update task fields
  IF v_role = 'manager' THEN
    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
  END IF;

  -- Members can only update permitted fields of their own assigned tasks
  IF v_role = 'member' THEN
    IF v_member_id IS NULL OR OLD.assignee_id IS DISTINCT FROM v_member_id THEN
      RAISE EXCEPTION 'Members may only update tasks assigned directly to them';
    END IF;

    -- Strictly protect title, id, identifier, project_id, assignee_id, priority, due_date, and created_at
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.identifier IS DISTINCT FROM OLD.identifier OR
       NEW.title IS DISTINCT FROM OLD.title OR
       NEW.project_id IS DISTINCT FROM OLD.project_id OR
       NEW.assignee_id IS DISTINCT FROM OLD.assignee_id OR
       NEW.priority IS DISTINCT FROM OLD.priority OR
       NEW.due_date IS DISTINCT FROM OLD.due_date OR
       NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Members are only permitted to update task status, description, and estimated hours';
    END IF;

    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
  END IF;

  -- Viewers or unhandled roles cannot perform any updates
  RAISE EXCEPTION 'Viewers do not have permission to modify tasks';
END;
$$;

REVOKE ALL ON FUNCTION public.trg_fn_enforce_task_column_permissions() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_task_column_permissions ON public.tasks;
CREATE TRIGGER trg_enforce_task_column_permissions
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_enforce_task_column_permissions();

-- Validation Trigger for Task Mutation: Assignments, Reopening & Capacity Constraints
CREATE OR REPLACE FUNCTION public.trg_fn_validate_task_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_assignee RECORD;
  v_current_workload INTEGER;
BEGIN
  -- Restrict seed bypass strictly to trusted superusers within an explicit seed transaction
  IF session_user IN ('postgres', 'supabase_admin') AND
     current_setting('app.seed_mode', true) = 'true' THEN
    RETURN NEW;
  END IF;

  -- Service role bypass for automated background maintenance
  IF COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  -- ON INSERT: Enforce eligibility, availability = 'available', and capacity
  IF TG_OP = 'INSERT' THEN
    IF NEW.assignee_id IS NOT NULL THEN
      -- Transactional row lock on target assignee to serialize concurrent assignment operations
      SELECT * INTO v_assignee
      FROM public.team_members
      WHERE id = NEW.assignee_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Target team member not found: %', NEW.assignee_id;
      END IF;

      IF NOT v_assignee.is_assignable THEN
        RAISE EXCEPTION 'Target team member (%) is not eligible for task assignments', v_assignee.name;
      END IF;

      -- Must require availability = 'available' strictly
      IF v_assignee.availability IS DISTINCT FROM 'available' THEN
        RAISE EXCEPTION 'Cannot assign task: Developer % is not available (current status: %)',
          v_assignee.name, v_assignee.availability;
      END IF;

      -- If task is non-completed, check capacity
      IF NEW.status != 'completed' THEN
        SELECT COUNT(*) INTO v_current_workload
        FROM public.tasks
        WHERE assignee_id = NEW.assignee_id AND status != 'completed';

        IF (v_current_workload + 1) > v_assignee.max_capacity THEN
          RAISE EXCEPTION 'Cannot assign task: Developer % has reached maximum capacity (% of % tasks)',
            v_assignee.name, v_current_workload, v_assignee.max_capacity;
        END IF;
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- ON UPDATE:
  IF TG_OP = 'UPDATE' THEN
    -- Direct modification of assignee_id is strictly prohibited (must use reassign_task RPC)
    IF NEW.assignee_id IS DISTINCT FROM OLD.assignee_id THEN
      IF current_setting('app.in_controlled_reassign', true) IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'Direct modification of assignee_id is prohibited. All task assignments must use the transactional reassign_task() function.';
      END IF;
    END IF;

    -- Reopening a completed task: OLD.status = 'completed' AND NEW.status != 'completed'
    IF OLD.status = 'completed' AND NEW.status != 'completed' AND NEW.assignee_id IS NOT NULL THEN
      -- Transactional row lock on target assignee
      SELECT * INTO v_assignee
      FROM public.team_members
      WHERE id = NEW.assignee_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Target team member not found: %', NEW.assignee_id;
      END IF;

      IF NOT v_assignee.is_assignable THEN
        RAISE EXCEPTION 'Cannot reopen task: Developer % is not eligible for task assignments', v_assignee.name;
      END IF;

      -- Must require availability = 'available' strictly
      IF v_assignee.availability IS DISTINCT FROM 'available' THEN
        RAISE EXCEPTION 'Cannot reopen task: Developer % is not available (current status: %)',
          v_assignee.name, v_assignee.availability;
      END IF;

      SELECT COUNT(*) INTO v_current_workload
      FROM public.tasks
      WHERE assignee_id = NEW.assignee_id AND status != 'completed';

      -- Reopening adds 1 to active workload
      IF (v_current_workload + 1) > v_assignee.max_capacity THEN
        RAISE EXCEPTION 'Cannot reopen task: Developer % has reached maximum capacity (% of % tasks)',
          v_assignee.name, v_current_workload, v_assignee.max_capacity;
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_fn_validate_task_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validate_task_mutation ON public.tasks;
CREATE TRIGGER trg_validate_task_mutation
  BEFORE INSERT OR UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_validate_task_mutation();

-- Revoke direct column update privilege on assignee_id from client roles to ensure direct writes fail closed
REVOKE UPDATE (assignee_id) ON public.tasks FROM authenticated, anon, PUBLIC;

-- ----------------------------------------------------------------------------
-- 7. TRUSTED AUDIT LOGGER (APPEND-ONLY)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.log_audit_event(
  p_action_type TEXT,
  p_target_type TEXT,
  p_target_id TEXT,
  p_payload_diff JSONB,
  p_outcome_status TEXT DEFAULT 'SUCCESS'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_event_id UUID;
  v_actor_id UUID;
  v_actor_email TEXT;
  v_actor_role TEXT;
BEGIN
  v_actor_id := auth.uid();

  IF v_actor_id IS NOT NULL THEN
    SELECT email, role::text INTO v_actor_email, v_actor_role
    FROM public.profiles
    WHERE id = v_actor_id;
  ELSE
    -- System / service role actor
    v_actor_email := 'system@spectov.internal';
    v_actor_role := COALESCE(current_setting('request.jwt.claim.role', true), 'system');
  END IF;

  INSERT INTO public.audit_logs (
    actor_id,
    actor_email,
    actor_role,
    action_type,
    target_type,
    target_id,
    payload_diff,
    outcome_status
  ) VALUES (
    v_actor_id,
    v_actor_email,
    v_actor_role,
    p_action_type,
    p_target_type,
    p_target_id,
    p_payload_diff,
    p_outcome_status
  ) RETURNING id INTO v_event_id;

  RETURN v_event_id;
END;
$$;

-- Strictly internal: revoke execution from PUBLIC, anon, and authenticated
REVOKE ALL ON FUNCTION public.log_audit_event(TEXT, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated;

-- Trigger to automatically and atomically record task status change audit events
CREATE OR REPLACE FUNCTION public.trg_fn_audit_task_status_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  -- Do not audit during seed initialization
  IF session_user IN ('postgres', 'supabase_admin') AND
     current_setting('app.seed_mode', true) = 'true' THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.log_audit_event(
      'TASK_STATUS_UPDATED',
      'task',
      NEW.identifier,
      jsonb_build_object(
        'task_id', NEW.id,
        'previous_status', OLD.status,
        'new_status', NEW.status
      ),
      'SUCCESS'
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_fn_audit_task_status_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_task_status_change ON public.tasks;
CREATE TRIGGER trg_audit_task_status_change
  AFTER UPDATE OF status ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_audit_task_status_change();

-- ----------------------------------------------------------------------------
-- 8. TRANSACTIONAL TASK REASSIGNMENT FUNCTION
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
  -- 1. Validate caller role: must be Manager (fail-closed NULL check)
  v_role := public.app_current_user_role();
  IF (v_role IS NULL OR v_role IS DISTINCT FROM 'manager') AND
     COALESCE(current_setting('request.jwt.claim.role', true), '') IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Only workspace Managers can reassign tasks';
  END IF;

  -- 2. Lock target task for atomic update
  SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found: %', p_task_id;
  END IF;

  -- 3. If assigning to a developer, validate availability & capacity
  IF p_new_assignee_id IS NOT NULL THEN
    -- Lock target assignee row for concurrent serialization
    SELECT * INTO v_assignee FROM public.team_members WHERE id = p_new_assignee_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Target team member not found: %', p_new_assignee_id;
    END IF;

    -- Validate assignment eligibility
    IF NOT v_assignee.is_assignable THEN
      RAISE EXCEPTION 'Target team member (%) is not eligible for task assignments', v_assignee.name;
    END IF;

    -- Validate availability: must be strictly 'available'
    IF v_assignee.availability IS DISTINCT FROM 'available' THEN
      RAISE EXCEPTION 'Cannot assign task: Developer % is not available (current status: %)',
        v_assignee.name, v_assignee.availability;
    END IF;

    -- Validate remaining capacity (exclude completed tasks)
    SELECT COUNT(*) INTO v_current_workload
    FROM public.tasks
    WHERE assignee_id = p_new_assignee_id AND status != 'completed';

    -- If this task is non-completed and not already assigned to this member, adding it increases workload by 1
    IF v_task.status != 'completed' AND v_task.assignee_id IS DISTINCT FROM p_new_assignee_id THEN
      IF (v_current_workload + 1) > v_assignee.max_capacity THEN
        RAISE EXCEPTION 'Cannot assign task: Developer % has reached maximum capacity (% of % tasks)',
          v_assignee.name, v_current_workload, v_assignee.max_capacity;
      END IF;
    END IF;
  END IF;

  -- 4. Prepare audit payload diff
  v_diff := jsonb_build_object(
    'task_id', p_task_id,
    'identifier', v_task.identifier,
    'previous_assignee_id', v_task.assignee_id,
    'new_assignee_id', p_new_assignee_id
  );

  -- 5. Mark controlled reassignment context for the duration of this update
  PERFORM set_config('app.in_controlled_reassign', 'true', true);

  -- 6. Perform task update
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
-- 9. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------

-- Enable RLS on every table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Default deny for unauthenticated (anon) across all tables
-- Authenticated policies require an authorized profile:

-- PROFILES
CREATE POLICY "profiles_select_authenticated" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.app_has_active_profile());

CREATE POLICY "profiles_update_self_authenticated" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- TEAM MEMBERS
CREATE POLICY "team_members_select_authenticated" ON public.team_members
  FOR SELECT TO authenticated
  USING (public.app_has_active_profile());

CREATE POLICY "team_members_manager_modify" ON public.team_members
  FOR ALL TO authenticated
  USING (public.app_has_active_profile() AND public.app_current_user_role() = 'manager')
  WITH CHECK (public.app_has_active_profile() AND public.app_current_user_role() = 'manager');

-- PROJECTS
CREATE POLICY "projects_select_authenticated" ON public.projects
  FOR SELECT TO authenticated
  USING (public.app_has_active_profile());

CREATE POLICY "projects_manager_modify" ON public.projects
  FOR ALL TO authenticated
  USING (public.app_has_active_profile() AND public.app_current_user_role() = 'manager')
  WITH CHECK (public.app_has_active_profile() AND public.app_current_user_role() = 'manager');

-- TASKS
CREATE POLICY "tasks_select_authenticated" ON public.tasks
  FOR SELECT TO authenticated
  USING (public.app_has_active_profile());

CREATE POLICY "tasks_insert_manager" ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK (public.app_has_active_profile() AND public.app_current_user_role() = 'manager');

CREATE POLICY "tasks_update_authenticated" ON public.tasks
  FOR UPDATE TO authenticated
  USING (
    public.app_has_active_profile() AND (
      public.app_current_user_role() = 'manager' OR
      (public.app_current_user_role() = 'member' AND assignee_id = public.app_current_user_team_member_id())
    )
  )
  WITH CHECK (
    public.app_has_active_profile() AND (
      public.app_current_user_role() = 'manager' OR
      (public.app_current_user_role() = 'member' AND assignee_id = public.app_current_user_team_member_id())
    )
  );

CREATE POLICY "tasks_delete_manager" ON public.tasks
  FOR DELETE TO authenticated
  USING (public.app_has_active_profile() AND public.app_current_user_role() = 'manager');

-- WORKFLOW RUNS & STEPS (READ-ONLY FOR REGULAR PROFILED USERS, NO UNRESTRICTED MANAGER MUTATION POLICIES)
CREATE POLICY "workflow_runs_select_authenticated" ON public.workflow_runs
  FOR SELECT TO authenticated
  USING (public.app_has_active_profile());

CREATE POLICY "workflow_steps_select_authenticated" ON public.workflow_steps
  FOR SELECT TO authenticated
  USING (public.app_has_active_profile());

-- AUDIT LOGS (APPEND-ONLY VIA INTERNAL LOG_AUDIT_EVENT, READ-ONLY FOR PROFILED USERS)
CREATE POLICY "audit_logs_select_authenticated" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.app_has_active_profile());
