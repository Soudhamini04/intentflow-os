-- ============================================================================
-- IntentFlow OS · Deterministic Seed Dataset
-- SpectoV SNH'26 (Problem ID: SNH-WD-05)
-- ============================================================================
--
-- PURPOSE & USAGE:
-- 1. This script is intended SOLELY for initial database initialization or
--    controlled demo reset by trusted database administrators (e.g. via
--    Supabase CLI 'supabase db reset' or SQL Editor as superuser 'postgres').
-- 2. It is wrapped in an explicit transaction (BEGIN ... COMMIT).
-- 3. Bypass settings ('app.seed_mode' and 'session_replication_role') are
--    applied strictly locally via SET LOCAL and cannot persist beyond this transaction.
-- 4. Rerunning this script is fully supported, idempotent, and non-destructive
--    via ON CONFLICT (id) DO UPDATE clauses across all tables.
-- 5. INTENTIONAL DEMO FIXTURES (PRESERVED):
--    - Sarah Jenkins: availability = 'unavailable' (fixtures boundary rejection testing)
--    - Alex Rivera: 5 assigned active tasks with max_capacity = 4 (overloaded 5/4 workload)
--    - Tariq Al-Mansoor: is_assignable = false (assignment ineligibility testing)
-- ============================================================================

BEGIN;

-- Apply transaction-local bypass restricted to trusted database administrators
SET LOCAL session_replication_role = 'replica';
SELECT set_config('app.seed_mode', 'true', true);

-- 1. TEAM MEMBERS
INSERT INTO public.team_members (id, name, title, email, initials, timezone, department, availability, max_capacity, is_assignable)
VALUES
  ('11111111-1111-4111-a111-111111111111', 'Alex Rivera', 'Staff Systems Architect', 'alex.rivera@spectov.internal', 'AR', 'UTC-5', 'Core Architecture', 'busy', 4, true),
  ('22222222-2222-4222-a222-222222222222', 'Elena Rostova', 'Senior Protocol Engineer', 'elena.rostova@spectov.internal', 'ER', 'UTC+1', 'Agent Protocols', 'available', 4, true),
  ('33333333-3333-4333-a333-333333333333', 'Marcus Chen', 'Security & Verification Lead', 'marcus.chen@spectov.internal', 'MC', 'UTC-8', 'Security Runtime', 'available', 4, true),
  ('44444444-4444-4444-a444-444444444444', 'Sarah Jenkins', 'Full-Stack Integrations Engineer', 'sarah.jenkins@spectov.internal', 'SJ', 'UTC-5', 'Integrations', 'unavailable', 4, true),
  ('55555555-5555-4555-a555-555555555555', 'Tariq Al-Mansoor', 'Product & Runtime Designer', 'tariq.mansoor@spectov.internal', 'TM', 'UTC+4', 'Product Design', 'available', 3, false)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  title = EXCLUDED.title,
  email = EXCLUDED.email,
  initials = EXCLUDED.initials,
  availability = EXCLUDED.availability,
  max_capacity = EXCLUDED.max_capacity,
  is_assignable = EXCLUDED.is_assignable;

-- 2. PROJECTS
INSERT INTO public.projects (id, key, name, description, lead_id, status, priority, start_date, target_date)
VALUES
  (
    'a1111111-1111-4111-8111-111111111111',
    'WIE',
    'WebIntent Engine Core',
    'Autonomous intent-to-action compiler with semantic DOM tree normalization and selector recovery.',
    '11111111-1111-4111-a111-111111111111',
    'in_progress',
    'urgent',
    '2026-10-01',
    '2026-12-15'
  ),
  (
    'a2222222-2222-4222-8222-222222222222',
    'SAT',
    'SpectoV Agent Adapter & Tooling',
    'Bi-directional protocol adapter bridging browser action schemas with Gemini tool declarations.',
    '22222222-2222-4222-a222-222222222222',
    'in_progress',
    'high',
    '2026-10-15',
    '2026-12-28'
  ),
  (
    'a3333333-3333-4333-8333-333333333333',
    'DAV',
    'Deterministic Action Verifier',
    'Runtime assertion pipeline verifying UI state transitions and outcome guarantees post-execution.',
    '33333333-3333-4333-a333-333333333333',
    'planning',
    'medium',
    '2026-11-10',
    '2027-01-20'
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  lead_id = EXCLUDED.lead_id,
  status = EXCLUDED.status,
  priority = EXCLUDED.priority;

-- 3. TASKS
INSERT INTO public.tasks (id, identifier, title, description, project_id, assignee_id, priority, status, due_date, estimated_hours)
VALUES
  -- WIE Tasks
  (
    'b1011010-0001-4000-8000-000000000101',
    'WIE-101',
    'Implement semantic DOM serializer for intent mapping',
    'Serialize active browser view into compact semantic trees pruned of non-interactive nodes.',
    'a1111111-1111-4111-8111-111111111111',
    '11111111-1111-4111-a111-111111111111',
    'urgent',
    'in_progress',
    '2026-11-22',
    16
  ),
  (
    'b1011010-0002-4000-8000-000000000102',
    'WIE-102',
    'Add resilient CSS/XPath fallback selector generator',
    'Generate prioritized selector candidate cascades to recover gracefully when DOM IDs shift.',
    'a1111111-1111-4111-8111-111111111111',
    '11111111-1111-4111-a111-111111111111',
    'high',
    'in_progress',
    '2026-11-26',
    12
  ),
  (
    'b1011010-0003-4000-8000-000000000103',
    'WIE-103',
    'Calibrate mutation observer debounce threshold for SPAs',
    'Prevent intent loop thrashing on micro-state updates in heavy React/Next.js client applications.',
    'a1111111-1111-4111-8111-111111111111',
    '11111111-1111-4111-a111-111111111111',
    'urgent',
    'in_review',
    '2026-11-25',
    8
  ),
  (
    'b1011010-0004-4000-8000-000000000104',
    'WIE-104',
    'Normalize keyboard event dispatching for modal traps',
    'Emulate Tab, Shift+Tab, and Escape keypresses according to WAI-ARIA authoring practices.',
    'a1111111-1111-4111-8111-111111111111',
    '44444444-4444-4444-a444-444444444444',
    'high',
    'todo',
    '2026-11-27',
    6
  ),
  (
    'b1011010-0005-4000-8000-000000000105',
    'WIE-105',
    'Triage unhandled shadow root traversal exceptions',
    'Pierce open shadow DOM boundaries during intent element discovery without crashing.',
    'a1111111-1111-4111-8111-111111111111',
    NULL,
    'urgent',
    'todo',
    '2026-11-28',
    10
  ),
  (
    'b1011010-0006-4000-8000-000000000106',
    'WIE-106',
    'Benchmark action latency across multi-frame layouts',
    'Measure and optimize round-trip intent conversion times under synthetic network throttling.',
    'a1111111-1111-4111-8111-111111111111',
    '11111111-1111-4111-a111-111111111111',
    'medium',
    'in_progress',
    '2026-12-05',
    14
  ),
  (
    'b1011010-0007-4000-8000-000000000107',
    'WIE-107',
    'Define core intent tokenization and parameter grammar',
    'Establish strict schemas for navigation verbs, targeting parameters, and assertion criteria.',
    'a1111111-1111-4111-8111-111111111111',
    '11111111-1111-4111-a111-111111111111',
    'high',
    'completed',
    '2026-11-18',
    20
  ),
  (
    'b1011010-0008-4000-8000-000000000108',
    'WIE-108',
    'Architecture review for sandboxed iframe execution',
    'Isolate untrusted browser context scripting inside restricted worker contexts.',
    'a1111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-a222-222222222222',
    'medium',
    'completed',
    '2026-11-20',
    8
  ),

  -- SAT Tasks
  (
    'b2012010-0001-4000-8000-000000000201',
    'SAT-201',
    'Draft OpenAPI schema for agent tool declaration bridge',
    'Convert SpectoV action signatures into Gemini-compatible function call specifications.',
    'a2222222-2222-4222-8222-222222222222',
    '22222222-2222-4222-a222-222222222222',
    'high',
    'in_progress',
    '2026-12-04',
    16
  ),
  (
    'b2012010-0002-4000-8000-000000000202',
    'SAT-202',
    'Implement bi-directional streaming for execution telemetry',
    'Stream step-level progress events back to dashboard via server-sent event protocols.',
    'a2222222-2222-4222-8222-222222222222',
    '22222222-2222-4222-a222-222222222222',
    'medium',
    'in_review',
    '2026-12-08',
    12
  ),
  (
    'b2012010-0003-4000-8000-000000000203',
    'SAT-203',
    'Build parameter validator for navigation route payloads',
    'Sanitize target URLs, query strings, and auth cookies before triggering browser navigation.',
    'a2222222-2222-4222-8222-222222222222',
    '44444444-4444-4444-a444-444444444444',
    'high',
    'in_progress',
    '2026-11-29',
    10
  ),
  (
    'b2012010-0004-4000-8000-000000000204',
    'SAT-204',
    'Configure fallback proxy for geo-restricted test endpoints',
    'Ensure automated verification suites can resolve localized multi-tenant web application routes.',
    'a2222222-2222-4222-8222-222222222222',
    NULL,
    'medium',
    'backlog',
    '2026-12-18',
    8
  ),
  (
    'b2012010-0005-4000-8000-000000000205',
    'SAT-205',
    'Setup CLI test harness for simulated agent commands',
    'Provide command-line testing harness to dry-run intent instructions without launching headless Chrome.',
    'a2222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-a333-333333333333',
    'low',
    'in_review',
    '2026-12-10',
    6
  ),
  (
    'b2012010-0006-4000-8000-000000000206',
    'SAT-206',
    'Initial SpectoV protocol adapter boilerplate and types',
    'Setup repository workspace packages and typed RPC contracts between agent and host browser.',
    'a2222222-2222-4222-8222-222222222222',
    '22222222-2222-4222-a222-222222222222',
    'medium',
    'completed',
    '2026-11-12',
    14
  ),

  -- DAV Tasks
  (
    'b3013010-0001-4000-8000-000000000301',
    'DAV-301',
    'Design multi-point assertion engine for post-action verification',
    'Verify URL pathname, network request status, and DOM snapshot assertions before marking intent verified.',
    'a3333333-3333-4333-8333-333333333333',
    '33333333-3333-4333-a333-333333333333',
    'urgent',
    'in_progress',
    '2026-11-27',
    18
  ),
  (
    'b3013010-0002-4000-8000-000000000302',
    'DAV-302',
    'Define structured error categorization and retry matrix',
    'Map element detached, navigation timeout, and permission denied states to recovery strategies.',
    'a3333333-3333-4333-8333-333333333333',
    '44444444-4444-4444-a444-444444444444',
    'high',
    'todo',
    '2026-12-02',
    8
  ),
  (
    'b3013010-0003-4000-8000-000000000303',
    'DAV-303',
    'Specify schema for append-only execution audit entries',
    'Structure audit record payloads including timestamp, actor, input intent, and verified action diffs.',
    'a3333333-3333-4333-8333-333333333333',
    '55555555-5555-4555-a555-555555555555',
    'medium',
    'in_progress',
    '2026-12-06',
    10
  ),
  (
    'b3013010-0004-4000-8000-000000000304',
    'DAV-304',
    'Formulate differential visual regression check for critical modals',
    'Evaluate lightweight canvas diffing to detect unexpected dialog overlays blocking navigation.',
    'a3333333-3333-4333-8333-333333333333',
    NULL,
    'low',
    'backlog',
    '2026-12-22',
    12
  ),
  (
    'b3013010-0005-4000-8000-000000000305',
    'DAV-305',
    'Draft specification document for verified action guarantees',
    'Formalize mathematical preconditions and postconditions for browser workflow state changes.',
    'a3333333-3333-4333-8333-333333333333',
    '33333333-3333-4333-a333-333333333333',
    'medium',
    'completed',
    '2026-11-19',
    16
  ),
  (
    'b3013010-0006-4000-8000-000000000306',
    'DAV-306',
    'Implement execution trace recorder for replayable telemetry',
    'Capture granular browser interaction timelines for debugging and verification playback.',
    'a3333333-3333-4333-8333-333333333333',
    '11111111-1111-4111-a111-111111111111',
    'high',
    'in_progress',
    '2026-12-09',
    14
  )
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  assignee_id = EXCLUDED.assignee_id,
  priority = EXCLUDED.priority,
  status = EXCLUDED.status,
  due_date = EXCLUDED.due_date;

COMMIT;
