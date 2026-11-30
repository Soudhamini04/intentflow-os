import type {
  ActivityEvent,
  Project,
  Task,
  TeamMember,
} from "@/lib/types";

export const DEMO_REFERENCE_DATE = "2026-11-30";

export const demoProjects: Project[] = [
  {
    id: "proj-1",
    key: "WIE",
    name: "WebIntent Engine Core",
    description:
      "Autonomous intent-to-action compiler with semantic DOM tree normalization and selector recovery.",
    leadId: "tm-1",
    status: "in_progress",
    priority: "urgent",
    startDate: "2026-10-01",
    targetDate: "2026-12-15",
  },
  {
    id: "proj-2",
    key: "SAT",
    name: "SpectoV Agent Adapter & Tooling",
    description:
      "Bi-directional protocol adapter bridging browser action schemas with Gemini tool declarations.",
    leadId: "tm-2",
    status: "in_progress",
    priority: "high",
    startDate: "2026-10-15",
    targetDate: "2026-12-28",
  },
  {
    id: "proj-3",
    key: "DAV",
    name: "Deterministic Action Verifier",
    description:
      "Runtime assertion pipeline verifying UI state transitions and outcome guarantees post-execution.",
    leadId: "tm-3",
    status: "planning",
    priority: "medium",
    startDate: "2026-11-10",
    targetDate: "2027-01-20",
  },
];

export const demoTeamMembers: TeamMember[] = [
  {
    id: "tm-1",
    name: "Alex Rivera",
    role: "manager",
    title: "Staff Systems Architect",
    email: "alex.rivera@spectov.internal",
    initials: "AR",
    timezone: "UTC-5",
    department: "Core Architecture",
    availability: "busy",
    maxCapacity: 4,
    currentWorkload: 5, // Overloaded (> maxCapacity)
  },
  {
    id: "tm-2",
    name: "Elena Rostova",
    role: "member",
    title: "Senior Protocol Engineer",
    email: "elena.rostova@spectov.internal",
    initials: "ER",
    timezone: "UTC+1",
    department: "Agent Protocols",
    availability: "available",
    maxCapacity: 4,
    currentWorkload: 2, // Available (2 / 4)
  },
  {
    id: "tm-3",
    name: "Marcus Chen",
    role: "member",
    title: "Security & Verification Lead",
    email: "marcus.chen@spectov.internal",
    initials: "MC",
    timezone: "UTC-8",
    department: "Security Runtime",
    availability: "available",
    maxCapacity: 4,
    currentWorkload: 2, // Available (2 / 4)
  },
  {
    id: "tm-4",
    name: "Sarah Jenkins",
    role: "member",
    title: "Full-Stack Integrations Engineer",
    email: "sarah.jenkins@spectov.internal",
    initials: "SJ",
    timezone: "UTC-5",
    department: "Integrations",
    availability: "unavailable", // Unavailable (medical / leave)
    maxCapacity: 4,
    currentWorkload: 3, // Incomplete tasks assigned that require reassigning
  },
  {
    id: "tm-5",
    name: "Tariq Al-Mansoor",
    role: "viewer",
    title: "Product & Runtime Designer",
    email: "tariq.mansoor@spectov.internal",
    initials: "TM",
    timezone: "UTC+4",
    department: "Product Design",
    availability: "available",
    maxCapacity: 3,
    currentWorkload: 1, // Available (1 / 3)
  },
];

export const demoTasks: Task[] = [
  // WebIntent Engine Core Tasks (WIE)
  {
    id: "task-101",
    identifier: "WIE-101",
    title: "Implement semantic DOM serializer for intent mapping",
    description:
      "Serialize active browser view into compact semantic trees pruned of non-interactive nodes.",
    projectId: "proj-1",
    assigneeId: "tm-1",
    priority: "urgent",
    status: "in_progress",
    dueDate: "2026-11-22", // Overdue, Urgent (Alex - overloaded)
    estimatedHours: 16,
    createdAt: "2026-11-10T09:00:00Z",
    updatedAt: "2026-11-28T14:30:00Z",
  },
  {
    id: "task-102",
    identifier: "WIE-102",
    title: "Add resilient CSS/XPath fallback selector generator",
    description:
      "Generate prioritized selector candidate cascades to recover gracefully when DOM IDs shift.",
    projectId: "proj-1",
    assigneeId: "tm-1",
    priority: "high",
    status: "in_progress",
    dueDate: "2026-11-26", // Overdue, High (Alex - overloaded)
    estimatedHours: 12,
    createdAt: "2026-11-12T11:00:00Z",
    updatedAt: "2026-11-29T10:15:00Z",
  },
  {
    id: "task-103",
    identifier: "WIE-103",
    title: "Calibrate mutation observer debounce threshold for SPAs",
    description:
      "Prevent intent loop thrashing on micro-state updates in heavy React/Next.js client applications.",
    projectId: "proj-1",
    assigneeId: "tm-1",
    priority: "urgent",
    status: "in_review",
    dueDate: "2026-11-25", // Overdue, Urgent (Alex - overloaded)
    estimatedHours: 8,
    createdAt: "2026-11-15T08:30:00Z",
    updatedAt: "2026-11-29T18:00:00Z",
  },
  {
    id: "task-104",
    identifier: "WIE-104",
    title: "Normalize keyboard event dispatching for modal traps",
    description:
      "Emulate Tab, Shift+Tab, and Escape keypresses according to WAI-ARIA authoring practices.",
    projectId: "proj-1",
    assigneeId: "tm-4", // Assigned to Sarah (unavailable developer!)
    priority: "high",
    status: "todo",
    dueDate: "2026-11-27", // Overdue, High
    estimatedHours: 6,
    createdAt: "2026-11-18T13:00:00Z",
    updatedAt: "2026-11-20T16:00:00Z",
  },
  {
    id: "task-105",
    identifier: "WIE-105",
    title: "Triage unhandled shadow root traversal exceptions",
    description:
      "Pierce open shadow DOM boundaries during intent element discovery without crashing.",
    projectId: "proj-1",
    assigneeId: null, // UNASSIGNED URGENT TASK!
    priority: "urgent",
    status: "todo",
    dueDate: "2026-11-28", // Overdue, Urgent, Unassigned
    estimatedHours: 10,
    createdAt: "2026-11-20T10:00:00Z",
    updatedAt: "2026-11-20T10:00:00Z",
  },
  {
    id: "task-106",
    identifier: "WIE-106",
    title: "Benchmark action latency across multi-frame layouts",
    description:
      "Measure and optimize round-trip intent conversion times under synthetic network throttling.",
    projectId: "proj-1",
    assigneeId: "tm-1",
    priority: "medium",
    status: "in_progress",
    dueDate: "2026-12-05",
    estimatedHours: 14,
    createdAt: "2026-11-22T09:00:00Z",
    updatedAt: "2026-11-28T12:00:00Z",
  },
  {
    id: "task-107",
    identifier: "WIE-107",
    title: "Define core intent tokenization and parameter grammar",
    description:
      "Establish strict schemas for navigation verbs, targeting parameters, and assertion criteria.",
    projectId: "proj-1",
    assigneeId: "tm-1",
    priority: "high",
    status: "completed",
    dueDate: "2026-11-18",
    estimatedHours: 20,
    createdAt: "2026-10-25T10:00:00Z",
    updatedAt: "2026-11-18T17:00:00Z",
  },
  {
    id: "task-108",
    identifier: "WIE-108",
    title: "Architecture review for sandboxed iframe execution",
    description:
      "Isolate untrusted browser context scripting inside restricted worker contexts.",
    projectId: "proj-1",
    assigneeId: "tm-2",
    priority: "medium",
    status: "completed",
    dueDate: "2026-11-20",
    estimatedHours: 8,
    createdAt: "2026-10-30T14:00:00Z",
    updatedAt: "2026-11-20T11:00:00Z",
  },

  // SpectoV Agent Adapter & Tooling Tasks (SAT)
  {
    id: "task-201",
    identifier: "SAT-201",
    title: "Draft OpenAPI schema for agent tool declaration bridge",
    description:
      "Convert SpectoV action signatures into Gemini-compatible function call specifications.",
    projectId: "proj-2",
    assigneeId: "tm-2",
    priority: "high",
    status: "in_progress",
    dueDate: "2026-12-04",
    estimatedHours: 16,
    createdAt: "2026-11-14T09:30:00Z",
    updatedAt: "2026-11-29T15:20:00Z",
  },
  {
    id: "task-202",
    identifier: "SAT-202",
    title: "Implement bi-directional streaming for execution telemetry",
    description:
      "Stream step-level progress events back to dashboard via server-sent event protocols.",
    projectId: "proj-2",
    assigneeId: "tm-2",
    priority: "medium",
    status: "in_review",
    dueDate: "2026-12-08",
    estimatedHours: 12,
    createdAt: "2026-11-16T11:00:00Z",
    updatedAt: "2026-11-28T16:45:00Z",
  },
  {
    id: "task-203",
    identifier: "SAT-203",
    title: "Build parameter validator for navigation route payloads",
    description:
      "Sanitize target URLs, query strings, and auth cookies before triggering browser navigation.",
    projectId: "proj-2",
    assigneeId: "tm-4", // Assigned to Sarah (unavailable developer!)
    priority: "high",
    status: "in_progress",
    dueDate: "2026-11-29", // Overdue (due yesterday relative to 11-30)
    estimatedHours: 10,
    createdAt: "2026-11-19T10:00:00Z",
    updatedAt: "2026-11-24T14:00:00Z",
  },
  {
    id: "task-204",
    identifier: "SAT-204",
    title: "Configure fallback proxy for geo-restricted test endpoints",
    description:
      "Ensure automated verification suites can resolve localized multi-tenant web application routes.",
    projectId: "proj-2",
    assigneeId: null, // UNASSIGNED TASK!
    priority: "medium",
    status: "backlog",
    dueDate: "2026-12-18",
    estimatedHours: 8,
    createdAt: "2026-11-21T09:00:00Z",
    updatedAt: "2026-11-21T09:00:00Z",
  },
  {
    id: "task-205",
    identifier: "SAT-205",
    title: "Setup CLI test harness for simulated agent commands",
    description:
      "Provide command-line testing harness to dry-run intent instructions without launching headless Chrome.",
    projectId: "proj-2",
    assigneeId: "tm-3",
    priority: "low",
    status: "in_review",
    dueDate: "2026-12-10",
    estimatedHours: 6,
    createdAt: "2026-11-15T15:00:00Z",
    updatedAt: "2026-11-27T17:30:00Z",
  },
  {
    id: "task-206",
    identifier: "SAT-206",
    title: "Initial SpectoV protocol adapter boilerplate and types",
    description:
      "Setup repository workspace packages and typed RPC contracts between agent and host browser.",
    projectId: "proj-2",
    assigneeId: "tm-2",
    priority: "medium",
    status: "completed",
    dueDate: "2026-11-12",
    estimatedHours: 14,
    createdAt: "2026-10-20T08:00:00Z",
    updatedAt: "2026-11-12T19:00:00Z",
  },

  // Deterministic Action Verifier Tasks (DAV)
  {
    id: "task-301",
    identifier: "DAV-301",
    title: "Design multi-point assertion engine for post-action verification",
    description:
      "Verify URL pathname, network request status, and DOM snapshot assertions before marking intent verified.",
    projectId: "proj-3",
    assigneeId: "tm-3",
    priority: "urgent",
    status: "in_progress",
    dueDate: "2026-11-27", // Overdue, Urgent
    estimatedHours: 18,
    createdAt: "2026-11-10T10:00:00Z",
    updatedAt: "2026-11-28T16:00:00Z",
  },
  {
    id: "task-302",
    identifier: "DAV-302",
    title: "Define structured error categorization and retry matrix",
    description:
      "Map element detached, navigation timeout, and permission denied states to recovery strategies.",
    projectId: "proj-3",
    assigneeId: "tm-4", // Assigned to Sarah (unavailable developer!)
    priority: "high",
    status: "todo",
    dueDate: "2026-12-02",
    estimatedHours: 8,
    createdAt: "2026-11-22T14:00:00Z",
    updatedAt: "2026-11-25T11:00:00Z",
  },
  {
    id: "task-303",
    identifier: "DAV-303",
    title: "Specify schema for append-only execution audit entries",
    description:
      "Structure audit record payloads including timestamp, actor, input intent, and verified action diffs.",
    projectId: "proj-3",
    assigneeId: "tm-5",
    priority: "medium",
    status: "in_progress",
    dueDate: "2026-12-06",
    estimatedHours: 10,
    createdAt: "2026-11-23T09:30:00Z",
    updatedAt: "2026-11-29T11:45:00Z",
  },
  {
    id: "task-304",
    identifier: "DAV-304",
    title: "Formulate differential visual regression check for critical modals",
    description:
      "Evaluate lightweight canvas diffing to detect unexpected dialog overlays blocking navigation.",
    projectId: "proj-3",
    assigneeId: null, // UNASSIGNED TASK!
    priority: "low",
    status: "backlog",
    dueDate: "2026-12-22",
    estimatedHours: 12,
    createdAt: "2026-11-24T16:00:00Z",
    updatedAt: "2026-11-24T16:00:00Z",
  },
  {
    id: "task-305",
    identifier: "DAV-305",
    title: "Draft specification document for verified action guarantees",
    description:
      "Formalize mathematical preconditions and postconditions for browser workflow state changes.",
    projectId: "proj-3",
    assigneeId: "tm-3",
    priority: "medium",
    status: "completed",
    dueDate: "2026-11-19",
    estimatedHours: 16,
    createdAt: "2026-11-05T09:00:00Z",
    updatedAt: "2026-11-19T18:00:00Z",
  },
  {
    id: "task-306",
    identifier: "DAV-306",
    title: "Implement execution trace recorder for replayable telemetry",
    description:
      "Capture granular browser interaction timelines for debugging and verification playback.",
    projectId: "proj-3",
    assigneeId: "tm-1",
    priority: "high",
    status: "in_progress",
    dueDate: "2026-12-09",
    estimatedHours: 14,
    createdAt: "2026-11-25T11:30:00Z",
    updatedAt: "2026-11-29T14:10:00Z",
  },
];

export const demoActivityFeed: ActivityEvent[] = [
  {
    id: "act-1",
    actorId: "tm-1",
    taskId: "task-103",
    projectId: "proj-1",
    type: "status_changed",
    summary: "Alex Rivera moved WIE-103 to In Review",
    timestamp: "2026-11-29T18:00:00Z",
  },
  {
    id: "act-2",
    actorId: "tm-2",
    taskId: "task-202",
    projectId: "proj-2",
    type: "status_changed",
    summary: "Elena Rostova submitted telemetry PR for SAT-202",
    timestamp: "2026-11-28T16:45:00Z",
  },
  {
    id: "act-3",
    actorId: "tm-3",
    taskId: "task-301",
    projectId: "proj-3",
    type: "priority_changed",
    summary: "Marcus Chen escalated DAV-301 to Urgent",
    timestamp: "2026-11-28T16:00:00Z",
  },
  {
    id: "act-4",
    actorId: "tm-5",
    taskId: "task-303",
    projectId: "proj-3",
    type: "created",
    summary: "Tariq Al-Mansoor drafted audit record schema DAV-303",
    timestamp: "2026-11-27T11:30:00Z",
  },
  {
    id: "act-5",
    actorId: "tm-2",
    taskId: "task-205",
    projectId: "proj-2",
    type: "status_changed",
    summary: "Elena Rostova completed review on CLI test harness SAT-205",
    timestamp: "2026-11-27T10:15:00Z",
  },
  {
    id: "act-6",
    actorId: "tm-1",
    taskId: "task-107",
    projectId: "proj-1",
    type: "status_changed",
    summary: "Alex Rivera completed core grammar definition WIE-107",
    timestamp: "2026-11-18T17:00:00Z",
  },
];

export const demoExampleObjectives = [
  {
    id: "obj-1",
    label: "Overdue High-Priority Audit",
    text: "Find overdue high-priority tasks across all projects.",
    description: "Scan all 3 projects for overdue items with urgent or high priority.",
  },
  {
    id: "obj-2",
    label: "Assign Urgent Tasks",
    text: "Assign unassigned urgent tasks to available developers.",
    description: "Match unassigned backlog items to team members with free capacity.",
  },
  {
    id: "obj-3",
    label: "WebIntent Progress Report",
    text: "Generate a progress report for WebIntent Engine Core.",
    description: "Summarize completed milestones, blockers, and velocity for WIE.",
  },
  {
    id: "obj-4",
    label: "Identify Overloaded Members",
    text: "Identify overloaded team members.",
    description: "Highlight engineers whose active tasks exceed maximum capacity.",
  },
  {
    id: "obj-5",
    label: "Reassign Unavailable Tasks",
    text: "Reassign incomplete tasks from unavailable developers.",
    description: "Detect developers on leave and route pending tasks to active peers.",
  },
] as const;
