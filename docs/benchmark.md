# IntentFlow OS · Manual vs. Intent-Driven Workflow Benchmark

This document defines a reproducible, controlled comparison between **manual project-management execution** and **IntentFlow OS intent-driven execution** using the live workspace application.

> **Measurement Integrity Rule:** Do **not** populate result fields with estimated, simulated, or assumed numbers. Record only directly observed timings, interaction counts, and database outcomes from live runs.

---

## 1. Benchmark Objective

Both methods must complete the exact same operational objective:

> **"Find overdue high-priority tasks, assign unassigned ones to available developers without exceeding their capacity, and generate a verified report."**

---

## 2. Identical Starting Conditions

Both approaches must start from the same authenticated Manager account and the same persisted database fixture state:

1. **Authentication:** Signed in as an authorized **Manager** account (`role = 'manager'`) at `/`.
2. **Runtime Gate:** `live_ai_mutations_enabled = true` and `require_server_approval_signature = true` in `workflow_runtime_config` (verified via `/intent` status banner).
3. **Workspace Fixture Baseline (20 tasks, 3 projects, 5 team members):**
   - **Unassigned active tasks (3):**
     - `WIE-105` — `todo`, priority `urgent`, due `2026-11-28` (overdue)
     - `SAT-204` — `backlog`, priority `medium`, due `2026-12-18` (not overdue, not high-priority)
     - `DAV-304` — `backlog`, priority `low`, due `2026-12-22` (not overdue, not high-priority)
   - **Team member baseline:**
     - **Alex Rivera** (`busy`, `5/4` active, `is_assignable = true`) — ineligible (`busy` and already overloaded)
     - **Elena Rostova** (`available`, `2/4` active, `is_assignable = true`) — eligible (`2` free capacity slots)
     - **Marcus Chen** (`available`, `2/4` active, `is_assignable = true`) — eligible (`2` free capacity slots)
     - **Sarah Jenkins** (`unavailable`, `3/4` active, `is_assignable = true`) — ineligible (`unavailable`)
     - **Tariq Al-Mansoor** (`available`, `1/3` active, `is_assignable = false`) — ineligible (`is_assignable = false`)
4. **Target Scope Equivalence:**
   - Under workspace priority convention (`Urgent + High`), verify whether any overdue `urgent` or `high` tasks are unassigned. In the baseline fixture above, `WIE-105` (`urgent`, overdue, unassigned) must be identified and assigned to an eligible available developer within capacity (e.g., Elena Rostova or Marcus Chen), while already-assigned overdue `urgent`/`high` tasks (`WIE-101`, `WIE-102`, `WIE-103`, `WIE-104`, `SAT-203`, `DAV-301`) must **not** be reassigned.
   - A report listing matched overdue high/urgent tasks, assignment outcomes, capacity compliance, and verification status must be produced.
5. **Pre-Run Verification & Between-Trial Reset:**
   - Before each trial, confirm `WIE-105`, `SAT-204`, and `DAV-304` are unassigned (`assignee_id IS NULL`) and Elena (`2/4`) and Marcus (`2/4`) have `2` remaining slots.
   - Between trials, revert only the task(s) assigned during the trial using the Manager `reassign_task` action (`Unassigned`) in the UI or authenticated Manager RPC so all audit history and workflow runs remain preserved without resetting or reseeding the database.

---

## 3. Consistent Counting Rules

Apply identical counting rules across both workflows:

### 3.1 User Interactions (`1` interaction per discrete UI action)
Count every intentional user input event required to complete the workflow:
- **Mouse click / tap:** `1` interaction per click on a link, button, preset pill, filter `<select>`, table row, checkbox, or drawer close button.
  - Note: Selecting an option in a native `<select>` counts as **`2`** interactions if opened and selected separately, OR standardize on **`1` interaction per `<select>` value change** (opening + choosing an option counts as one logical control change). Use the same convention for both methods and state which convention is used in the trial notes; the template below uses **`1` interaction per control change / click**.
- **Text input:**
  - Typing/pasting into a search box or textarea counts as **`1` interaction** per contiguous text entry into a field (not per keystroke), **or** record keystroke count separately if benchmarking typing overhead.
  - Clicking an example preset button counts as **`1` interaction**.
- **Scrolling / visual reading:** `0` interactions (measured in **Time to Complete**).

### 3.2 Page Navigations
- Count `1` navigation for each Next.js route transition (e.g., `/` -> `/tasks`, `/tasks` -> `/team`, `/` -> `/intent`, `/intent` -> `/audit`).
- Opening an in-page drawer (`TaskDrawer`) counts as `1` **User Interaction** and `0` **Page Navigations**.
- Submitting the Command Center bar on `/` to route to `/intent?objective=...` counts as `1` **Page Navigation** (plus `1` interaction for staging).

### 3.3 Time to Complete
- Start timer (`t = 0.0s`) from the steady-state `/` Overview page immediately before the first interaction.
- Stop timer (`t_end`) only when:
  1. All required database mutations are persisted, **and**
  2. Capacity compliance has been confirmed, **and**
  3. The final report is generated and available for review.

---

## 4. Measurement Procedures

### 4.1 Approach A — Manual Workspace Execution

1. **Start at `/`** (Overview). Start timer.
2. **Identify overdue high-priority tasks:**
   - Navigate to `/tasks` (`1` navigation) or inspect the Overview overdue table.
   - Filter by Priority (`High` / `Urgent` — note: `/tasks` priority filter selects one priority at a time, so checking both `Urgent` and `High` requires switching the Priority dropdown or sorting by Priority + Deadline).
   - Identify overdue tasks (`dueDate < referenceDate` and `status !== "completed"`) and note which are `Unassigned` (`WIE-105`).
3. **Check team capacity & eligibility:**
   - Navigate to `/team` (`1` navigation) or open the `TaskDrawer` assignee dropdown on `/tasks`.
   - Visually inspect each developer's `availability`, `is_assignable` / role constraints, and `active / maxCapacity` ratio to confirm an eligible developer (`Elena Rostova` or `Marcus Chen` at `2/4`).
   - *(Note: On `/team`, `is_assignable` ineligibility for Tariq Al-Mansoor or capacity limits must be checked carefully; `TaskDrawer`'s assignee dropdown labels `non-assignable` and `unavailable` inline.)*
4. **Assign unassigned overdue high-priority task(s):**
   - On `/tasks`, click `WIE-105` to open `TaskDrawer` (`1` interaction).
   - Select eligible developer (`Elena Rostova` or `Marcus Chen`) in the **Assignee** `<select>` (`1` interaction).
   - Wait for `"Task reassigned successfully."` confirmation banner and close the drawer (`1` interaction).
5. **Inspect updated state & compile manual report:**
   - Manually verify on `/tasks` or `/team` (or `/audit`) that the assignment persisted and workload stayed `<= maxCapacity`.
   - Manually write/copy a summary report listing matched overdue urgent/high tasks, the assignment made, and updated developer capacity. Stop timer.

### 4.2 Approach B — IntentFlow OS Intent-Driven Execution

1. **Start at `/`** (Overview). Start timer.
2. **Navigate to `/intent`** via sidebar (`1` navigation) — *or* select/enter the objective in the Overview Intent Command Center bar and click `Stage Intent` (`1` navigation to `/intent?objective=...`, which auto-plans on load).
3. **Enter objective & plan** (if navigating directly to `/intent`):
   - Click `Primary Demo: Triage & Assign Overdue` preset (or paste objective into the textarea) (`1` interaction — note: `PRIMARY_DEMO_OBJECTIVE` is pre-populated by default, or count `1` interaction to confirm/select).
   - Click **Interpret & Plan** (`1` interaction).
4. **Inspect plan & projections:**
   - Review Stage 1 (Structured Intent Interpretation, including `Urgent + High` priority clarification if needed), Stage 2 (Shortest-Valid-Workflow Plan steps, Matched Workspace Tasks, and Developer Capacity Projections showing `2/4 -> 3/4`).
5. **Confirm & execute:**
   - Check the explicit confirmation checkbox (`"I explicitly confirm executing..."`) bound to `snapshotDigest` and `planDigest` (`1` interaction).
   - Click **Confirm & Execute Mutations** (`1` interaction).
6. **Verify automated report:**
   - Wait for Stage 4 **Execution Outcome Verification** to render the database-verified completion banner, step-by-step execution trace, `DB VERIFIED` assertion cards, and copyable JSON/summary report (or click `Copy Report JSON`, `1` interaction). Stop timer.

---

## 5. Manual Inspection vs. Automated Verification

The two approaches differ fundamentally in **outcome verification**:

| Dimension | Manual Inspection (Approach A) | Automated Verification (Approach B) |
| --- | --- | --- |
| **Task discovery** | Human visual scan + manual filter toggling (`Urgent` vs `High`, due date check) | Deterministic filter evaluation over canonical `WorkspaceSnapshot` (`overdueOnly`, `priorities`, `excludeCompleted`) |
| **Capacity & eligibility enforcement** | Human reading workload meters (`2/4`) before choosing assignee; PostgreSQL `reassign_task` still enforces DB constraints at commit time | Bounded Dijkstra planner filters by `availability = 'available'`, `is_assignable = true`, `current_workload < max_capacity` **before** execution, plus DB `FOR UPDATE` locking at commit |
| **Anti-TOCTOU stale check** | None prior to submit (user could act on stale screen data) | SHA-256 `snapshotDigest` and `planDigest` bound by server-signed HMAC-SHA256 + single-use nonce (`workflow_approval_nonces`) + `expectedUpdatedAt` optimistic concurrency check |
| **Report generation & verification** | Human-written summary; no persisted workflow run linking steps to mutations | `execute_workflow_assignment` post-mutation DB read-back + `verify_workflow_outcomes` SQL verifier + `finalize_workflow_run` DB-derived `verification_report` + `audit_event_ids` linkage |
| **Auditability** | Individual `TASK_REASSIGNED` row in `audit_logs` | `WORKFLOW_RUN_STARTED`, step traces in `workflow_steps`, `TASK_REASSIGNED` in `audit_logs`, and `WORKFLOW_RUN_COMPLETED` in a single linked `workflow_runs` ledger |

---

## 6. Scoring Definitions

Record each metric per trial using these exact formulas:

1. **User Interactions (`count`):** Total discrete clicks/control changes/text entries from `t = 0` to `t_end` under Section 3.1.
2. **Page Navigations (`count`):** Total route changes from `/` to completion under Section 3.2.
3. **Time to Complete (`seconds`):** `t_end - t_start` (to 0.1s precision).
4. **Task Completion Accuracy (`%` or `pass/fail`):**
   - Numerator: Required objective outcomes satisfied (`overdue high/urgent tasks identified` + `all eligible unassigned overdue tasks assigned` + `0 unintended reassignments` + `report matches persisted DB state`).
   - Denominator: Total expected outcome checks (e.g., `4/4 = 100%`).
5. **Capacity Constraint Compliance (`pass/fail`):**
   - `PASS` iff no new capacity violation was introduced, no existing overload was worsened, no newly assigned developer exceeded `max_capacity`, no `unavailable` developer was assigned, and no `is_assignable = false` member was assigned (verified against `team_members_with_workload` post-run).
6. **Outcome Verification (`Manual` vs `Automated DB-Verified`):**
   - Record both whether a report was produced (`Yes/No`) and its verification tier:
     - `Manual Inspection` (no SQL postcondition verifier / no `workflow_runs` record)
     - `DB-Verified Workflow` (`workflow_runs.status = 'completed'`, `independent_db_verification_scope = 'mutations_and_post_state_verified'`, `audit_event_ids` non-empty).

---

## 7. Benchmark Recording Template

### 7.1 Environment & Session Metadata

| Field | Value |
| --- | --- |
| **Date / Time (UTC / Local)** | `[RECORD]` |
| **Git Checkpoint** | `[RECORD]` |
| **Operator / Evaluator** | `[RECORD]` |
| **Actor Account & Role** | `[RECORD — Manager session]` |
| **LLM Interpreter Mode** | `[RECORD — Gemini Live (<model>) or Deterministic Fallback]` |
| **Starting Fixture Check** | `[RECORD — Confirm WIE-105, SAT-204, DAV-304 unassigned; Elena 2/4; Marcus 2/4]` |

### 7.2 Per-Trial Measurement Log

| Trial | Method | Time to Complete (s) | User Interactions | Page Navigations | Task Completion Accuracy | Capacity Compliance | Outcome Verification Tier | Persisted Run # / Audit IDs | Notes / Deviations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `M-1` | Manual | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | Manual Inspection | `[RECORD — TASK_REASSIGNED id]` | `[RECORD]` |
| `M-2` | Manual | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | Manual Inspection | `[RECORD — TASK_REASSIGNED id]` | `[RECORD]` |
| `M-3` | Manual | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | Manual Inspection | `[RECORD — TASK_REASSIGNED id]` | `[RECORD]` |
| `I-1` | IntentFlow OS | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | DB-Verified Workflow | `[RECORD — Run # / audit ids]` | `[RECORD]` |
| `I-2` | IntentFlow OS | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | DB-Verified Workflow | `[RECORD — Run # / audit ids]` | `[RECORD]` |
| `I-3` | IntentFlow OS | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | `[RECORD]` | DB-Verified Workflow | `[RECORD — Run # / audit ids]` | `[RECORD]` |

### 7.3 Summary Comparison Table (Populate Only After All Trials Complete)

| Metric | Manual Mean / Median (M-1..M-3) | IntentFlow OS Mean / Median (I-1..I-3) | Observed Delta | Verification Notes |
| --- | --- | --- | --- | --- |
| **Time to Complete (s)** | `[CALCULATE FROM MEASURED]` | `[CALCULATE FROM MEASURED]` | `[RECORD]` | Includes report compilation |
| **User Interactions** | `[CALCULATE FROM MEASURED]` | `[CALCULATE FROM MEASURED]` | `[RECORD]` | Exclude scrolling/reading |
| **Page Navigations** | `[CALCULATE FROM MEASURED]` | `[CALCULATE FROM MEASURED]` | `[RECORD]` | Route transitions from `/` |
| **Task Completion Accuracy** | `[CALCULATE FROM MEASURED]` | `[CALCULATE FROM MEASURED]` | `[RECORD]` | Verified against `tasks` table |
| **Capacity Constraint Compliance** | `[CALCULATE FROM MEASURED]` | `[CALCULATE FROM MEASURED]` | `[RECORD]` | Verified against `team_members_with_workload` |
| **Outcome Verification** | Manual Inspection | Automated DB-Verified | Qualitative upgrade | `verify_workflow_outcomes` + `audit_logs` |

---

## 8. Post-Benchmark Cleanup (Preserve Demo Fixtures)

After completing benchmark trials:
1. Revert any tasks assigned during benchmark runs (`WIE-105`, and `SAT-204` / `DAV-304` if touched) back to `Unassigned` via Manager `reassign_task`.
2. Verify `WIE-105`, `SAT-204`, and `DAV-304` remain unassigned, Elena is `2/4` (`available`), and Marcus is `2/4` (`available`).
3. Do **not** delete `workflow_runs` or `audit_logs` rows; keep the full audit trail intact.
