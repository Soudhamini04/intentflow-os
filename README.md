
# IntentFlow OS

### From Intent to Verified Action

An intent-native web application that transforms natural-language objectives into permission-aware, capacity-constrained, executable and verifiable workflows.

**Hackathon:** SpectoV SNH'26  
**Track:** Web Development  
**Problem Statement:** SNH-WD-05 — WebIntentOS: Intent-Based Web Navigation

---

## 1. The Problem

Users think in objectives, but conventional web applications require them to navigate menus, search records, apply filters, inspect information, perform actions and manually verify outcomes.

This creates unnecessary interaction overhead and increases the risk of operational errors.

IntentFlow OS replaces fragmented navigation with goal-driven workflows that operate on actual application state.

## 2. Our Solution

IntentFlow OS is an intent-native project and task management workspace.

Instead of manually navigating multiple pages, users can express an objective such as:

> Find overdue high-priority tasks, assign unassigned ones to available developers without exceeding their capacity, and generate a verified report.

The application:

1. Interprets the objective into structured intent.
2. Detects ambiguity and requests clarification.
3. Loads current workspace state.
4. Constructs a bounded, shortest-valid workflow.
5. Validates permissions and operational constraints.
6. Requests explicit confirmation for mutations.
7. Executes authorized database operations.
8. Independently verifies persisted outcomes.
9. Records workflow history and audit evidence.

This is not a chatbot overlay. The intent engine interacts with real application data and controlled database operations.

## 3. Key Features

- Natural-language intent interpretation using Google Gemini.
- Deterministic fallback when the AI service is unavailable.
- Zod-validated structured intent.
- Bounded Dijkstra workflow planning over a registered action space.
- Role-based authorization for managers, members and viewers.
- Developer availability and capacity enforcement.
- Explicit confirmation before state-changing workflows.
- Snapshot and plan digests for stale-state detection.
- Server-signed mutation approvals.
- Transactional database operations.
- Independent post-execution verification.
- Auditable workflow history.
- Failure classification and safe replanning.
- Responsive enterprise-style workspace interface.

## 4. System Architecture

```mermaid
flowchart TD
    A[User Objective] --> B[Gemini Intent Interpreter]
    B --> C[Structured Intent Validation]
    B -->|AI unavailable| D[Deterministic Fallback]
    D --> C
    C --> E{Ambiguity Detected?}
    E -->|Yes| F[Request Clarification]
    F --> A
    E -->|No| G[Live Workspace Snapshot]
    G --> H[Bounded Workflow Planner]
    H --> I[Authorization and Safety Checks]
    I --> J[Workflow Preview]
    J --> K[User Confirmation]
    K --> L[Controlled Workflow Executor]
    L --> M[Supabase Transactional RPCs]
    M --> N[Persisted State Verification]
    N --> O[Verified Report and Audit Trail]
    L -->|Failure or stale state| P[Recovery and Replanning]
    P --> G
```

### Separation of Responsibilities

The language model interprets objectives but does not directly execute SQL or independently authorize database mutations.

Deterministic application logic constructs workflows, while server-side validation and database controls enforce execution constraints.

## 5. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Styling | Tailwind CSS |
| Icons | Lucide React |
| AI interpretation | Google Gemini 3.5 Flash-Lite |
| Schema validation | Zod |
| Workflow planning | Bounded Dijkstra search |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| Authorization | PostgreSQL Row-Level Security |
| Execution | Next.js Server Actions and PostgreSQL RPCs |
| Integrity | SHA-256 digests and HMAC approvals |
| Deployment target | Vercel |

## 6. Application Modules

| Route | Purpose |
|---|---|
| `/` | Workspace overview |
| `/projects` | Project portfolio |
| `/tasks` | Task management |
| `/team` | Developer workload and capacity |
| `/intent` | Intent Command Center |
| `/workflows` | Persisted workflow history |
| `/audit` | Auditable action records |
| `/login` | Authentication |

## 7. Registered Workflow Actions

The planner operates within a defined action registry:

- `query_tasks`
- `inspect_team_capacity`
- `check_overloaded_members`
- `assign_task`
- `reassign_task`
- `update_task_status`
- `verify_workflow_outcomes`
- `generate_verified_report`

Each action has defined costs, execution requirements and expected outcomes.

The planner searches for a valid low-cost sequence within configured search bounds. It does not claim unrestricted optimality across arbitrary websites.

## 8. Security and Execution Safety

IntentFlow OS implements defense in depth through application-level and database-level controls.

### Authorization

- Managers can perform authorized task assignments.
- Members have restricted access to permitted updates on their own tasks.
- Viewers cannot perform task mutations.
- Database Row-Level Security enforces access restrictions.

### Mutation Safety

- Explicit confirmation is required.
- Task timestamps and snapshot digests detect stale state.
- Signed approvals protect controlled mutation workflows.
- Approval nonces protect against replay.
- Database transactions enforce assignment constraints.
- Developers must be available and assignable.
- New assignments must respect maximum capacity.

### Verification

Successful execution is not inferred solely from an AI response.

Mutation workflows verify persisted database state and associated audit evidence before reporting verified outcomes.

## 9. Demonstration Scenarios

### Scenario A — Verified Task Assignment

Objective:

> Find overdue high-priority tasks, assign unassigned ones to available developers without exceeding their capacity, and generate a verified report.

Expected behavior:

- Identify overdue high and urgent priority tasks.
- Preserve existing assignments.
- Assign eligible unassigned tasks.
- Respect developer capacity.
- Verify persisted outcomes.
- Generate an auditable report.

### Scenario B — Unauthorized Mutation

A viewer requests task assignment.

The system detects the authorization restriction and prevents execution of unauthorized mutations.

### Scenario C — Stale-State Recovery

Developer availability changes after a workflow preview is generated.

The system detects stale state, prevents execution of the outdated plan and offers replanning against fresh workspace data.

The revised plan requires fresh confirmation.

### Scenario D — Ambiguous Objective

Objective:

> Assign the unassigned tasks in that project to available developers.

The system identifies the unresolved project reference and prevents mutation planning.

The user can resolve the ambiguity by rewriting the objective with an explicit project name.

## 10. Preliminary Benchmark

A single guided comparison was conducted using equivalent task assignment objectives and restored demonstration data.

| Metric | Manual workflow | IntentFlow OS |
|---|---:|---:|
| Logical application interactions | 9 | 4 |
| Page navigations | 5 | 1 |
| Eligible assignments completed | 1 | 1 |
| New capacity violations | 0 | 0 |

Observed reductions:

- **55.6% fewer logical application interactions**
- **80% fewer page navigations**

The intent-driven trial produced a persisted workflow run with verified assignment and audit evidence.

This was a preliminary, untimed comparison using one operator and a prepopulated objective. It is not a statistically representative usability or performance study.

External verification, dataset restoration and report preparation were excluded from the interaction counts.

Detailed methodology and results:

- [Benchmark methodology](docs/benchmark.md)
- [Benchmark results](docs/benchmark-results.md)

## 11. Testing and Validation

| Test suite | Passed | Failed | Not executed |
|---|---:|---:|---:|
| Intent engine and regression tests | 27 | 0 | 0 |
| Static SQL security checks | 21 | 0 | 0 |
| Live database security checks | 21 | 0 | 2 |
| Total | 69 | 0 | 2 |

The intent suite includes unit tests, mocked tests and simulated RPC tests. The static SQL checks are not live database tests.

Additional validation:

- TypeScript compilation passed.
- ESLint passed.
- Production Webpack build passed.
- Live Gemini interpretation verified.
- Persisted assignment and audit evidence verified.
- Stale-state recovery demonstrated.
- Explicit project scope preservation verified.
- Ambiguous mutation planning blocked.

Two live security scenarios remain unexecuted: privileged audit failure fault injection and authentication without a linked workspace profile.

## 12. Local Installation

### Prerequisites

- Node.js compatible with the project's Next.js version.
- npm.
- Supabase project.
- Google Gemini API key.

Install dependencies:

```bash
npm install
```

### Database Setup

Apply the SQL migrations in chronological order:

```text
supabase/migrations/20261130_phase2_init.sql
supabase/migrations/20261201_phase2_grants_and_audit.sql
supabase/migrations/20261201_phase3_workflow_rpcs.sql
```

Use `supabase/seed.sql` to initialize the synthetic demonstration dataset.

Create the required Supabase Auth users and link them to the corresponding workspace profiles and team members.

Configure the database workflow runtime settings and approval secret securely before enabling live mutations.

### Environment Variables

Create a local `.env.local` file:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_publishable_key
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
WORKFLOW_APPROVAL_SECRET=your_secure_server_secret
ENABLE_LIVE_AI_MUTATIONS=false
```

The server approval secret must match the securely configured database approval secret.

Live mutations should only be enabled after database security and workflow readiness have been verified.

Never commit real credentials, API keys or approval secrets.

### Run Locally

```bash
npm run dev
```

Open http://localhost:3000.

### Production Build

```bash
npm run build
npm run start
```

### Automated Intent Tests

```bash
node tests/intent/run.mjs
```

### Code Validation

```bash
npx tsc --noEmit
npm run lint
```

## 13. Innovation and Impact

IntentFlow OS combines natural-language interaction with deterministic workflow planning and verified database execution.

Its central innovation is the separation of probabilistic intent interpretation from controlled operational execution.

Potential benefits include:

- Reduced navigation overhead.
- Fewer repetitive administrative interactions.
- Improved operational consistency.
- Safer task delegation.
- Transparent execution evidence.
- Increased trust in AI-assisted workflows.

The architecture could be extended to other structured operational domains through additional action registries, permission models and verification adapters.

## 14. Current Limitations

- The prototype operates within a project and task management workspace, not arbitrary external websites.
- Workflow planning is bounded by the registered actions and configured search limits.
- Natural-language interpretation can be imperfect.
- Gemini availability depends on external service conditions and quotas.
- Some Gemini-generated clarification warnings may persist after dropdown selection. Rewriting the objective with an explicit project name resolves the demonstrated case.
- The benchmark is preliminary and untimed.
- Two live database security tests remain unexecuted.
- Production-scale concurrency and load testing have not been completed.
- The demonstration uses a shared synthetic workspace.

## 15. AI and Third-Party Technology Disclosure

This project was developed as a solo hackathon submission with substantial AI-assisted development.

Development assistance included:

- ChatGPT for architecture, implementation guidance, debugging, testing guidance and documentation.
- Google Antigravity for AI-assisted code generation, implementation and debugging.

Google Gemini is also integrated into the application as its runtime intent interpretation model.

The project uses third-party open-source frameworks and libraries, Supabase infrastructure and synthetic demonstration data.

No proprietary training dataset or custom-trained language model is claimed.

AI-assisted implementation was iteratively reviewed and evaluated through compilation, automated tests, application demonstrations and database verification.

## 16. Future Scope

- Expanded action registries for additional operational domains.
- More comprehensive clarification resolution.
- Multi-tenant workspace isolation.
- Larger-scale workflow planning.
- Expanded concurrency and security testing.
- Formal usability studies.
- Additional external application integrations.


---

## 17. Live Deployment

- Live Application: https://intentflow-os-1s8h.vercel.app
- Source Code: https://github.com/Soudhamini04/intentflow-os
- Hosting: Vercel
- Database: Supabase PostgreSQL
- Demo Access: Credentials provided privately to evaluators.

## 18. Production Execution Evidence

On December 3, 2026, IntentFlow OS successfully executed
Workflow Run #8 from the deployed production application.

| Metric | Verified Result |
|---|---|
| Workflow status | Completed |
| Completed steps | 5/5 |
| Matched overdue tasks | 8 |
| Assignments attempted | 1 |
| Assignments verified | 1 |
| Skipped tasks | 7 |
| New capacity violations | 0 |
| Atomic assignment audit events | 1 |
| Post-execution assertions passed | 3/3 |

The workflow assigned WIE-105 to Elena Rostova,
increasing her workload from 2/4 to 3/4.

### Persisted Evidence

- Workflow Run: #8
- Run ID: 7ae05c4c-2d84-4369-915c-5876424ad1ab
- Audit Event ID: c2a6cf9d-31a8-4fda-98ba-07116f6d0251
- Verification Scope: db_verified_mutations

The assignment audit event was independently confirmed
through a read-only PostgreSQL query.

The demonstration dataset was subsequently restored
without deleting workflow history or audit evidence.

An initial production approval-signature mismatch was
resolved through environment configuration correction
and redeployment, without disabling signature validation.

This production execution is separate from the
December 2 preliminary interaction benchmark.


---

**IntentFlow OS — From Intent to Verified Action**

Built for SpectoV SNH'26.
