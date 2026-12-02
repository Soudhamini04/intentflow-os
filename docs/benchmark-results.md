\# IntentFlow OS — Preliminary Benchmark Results



\## 1. Evaluation Overview



\- Competition: SpectoV SNH'26

\- Problem Statement: SNH-WD-05 — WebIntentOS: Intent-Based Web Navigation

\- Evaluation Date: December 2, 2026

\- Application Checkpoint: 451d25b

\- Environment: Local production build

\- Actor Role: Manager

\- AI Model: Gemini 3.5 Flash-Lite

\- Methodology: One guided manual trial and one intent-driven trial



\## 2. Evaluation Objective



Find overdue high-priority tasks, assign unassigned ones to available developers without exceeding their capacity, and generate a verified report.



Both urgent and high-priority tasks were included.



\## 3. Starting Conditions



\- Total tasks: 20

\- Projects: 3

\- Team members: 5

\- Overdue tasks: 7

\- Unassigned tasks: 3

\- Eligible matching unassigned tasks: 1

\- Elena Rostova: 2/4 active tasks

\- Marcus Chen: 2/4 active tasks

\- Alex Rivera: 5/4 active tasks, existing overload

\- Sarah Jenkins: unavailable

\- Tariq Al-Mansoor: non-assignable



The target assignment was restored between trials to provide equivalent relevant starting conditions.



\## 4. Manual Workflow



The operator navigated through the Tasks, Team and Audit Logs pages to identify matching tasks, inspect developer capacity, assign the eligible task and inspect the resulting audit event.



Recorded application interactions:



1\. Navigate from Overview to Tasks.

2\. Navigate from Tasks to Team.

3\. Return from Team to Tasks.

4\. Open WIE-105 task details.

5\. Select Elena Rostova.

6\. Save task details.

7\. Close the task drawer.

8\. Navigate to Team.

9\. Navigate to Audit Logs.



Total logical application interactions: 9.



Total page navigations: 5.



Manual reporting was prepared with AI assistance using the observed application evidence.



Independent SQL queries confirmed the persisted assignment and developer workloads.



\## 5. Intent-Driven Workflow



Recorded application interactions:



1\. Open Intent Command Center.

2\. Interpret the prepopulated objective and generate a plan.

3\. Confirm execution approval.

4\. Execute the workflow.



Total logical application interactions: 4.



Total page navigations: 1.



The system generated and completed the following workflow:



1\. query\_tasks

2\. inspect\_team\_capacity

3\. assign\_task

4\. verify\_workflow\_outcomes

5\. generate\_verified\_report



\## 6. Observed Results



| Metric | Manual | IntentFlow OS |

|---|---:|---:|

| Application interactions | 9 | 4 |

| Page navigations | 5 | 1 |

| Matching tasks identified | 7 | 7 |

| Intended assignments completed | 1/1 | 1/1 |

| Already assigned matching tasks skipped | 6 | 6 |

| New capacity violations | 0 | 0 |

| Assignment audit events | 1 | 1 |

| Automatic verified report | No | Yes |

| Integrated outcome verification | No | Yes |

| Independent database verification | Passed | Passed |

| Completion time | Not measured | Not measured |



Observed interaction reduction:



(9 - 4) / 9 × 100 = 55.56%



Observed page navigation reduction:



(5 - 1) / 5 × 100 = 80%



\## 7. Verified Assignment Outcome



Task: WIE-105



Title: Triage unhandled shadow root traversal exceptions



Previous assignee: Unassigned



New assignee: Elena Rostova



Priority: Urgent, unchanged



Status: Todo, unchanged



Elena's workload increased from 2/4 to 3/4.



All other developer workloads remained unchanged.



The existing overload of Alex Rivera at 5/4 was not worsened.



\## 8. Persisted AI Execution Evidence



\- Workflow run number: 7

\- Persisted run ID: 0549f4c1-7a23-4369-9416-ba876cf7164b

\- Verification scope: db\_verified\_mutations

\- Matched tasks: 7

\- Assignments attempted: 1

\- Assignments verified: 1

\- Skipped tasks: 6

\- Capacity-blocked tasks: 0

\- Audit event ID: cd89d45c-3439-4ab4-b91e-c4f206c7eb01



Post-execution assertions:



\- POST-01: Persisted assignment state matches plan — PASS

\- POST-02: Developer availability and capacity invariant — PASS

\- POST-03: Atomic audit trail recorded — PASS



Independent SQL queries confirmed the actual task assignment, developer workloads and existence of the referenced audit event.



\## 9. Evaluation Limitations



This is a preliminary, single-pair evaluation rather than a statistically representative performance study.



The originally proposed three trials per method were not completed.



The manual trial was guided, and manual report preparation was AI-assisted.



The AI objective was prepopulated, so objective entry was not counted.



Interactions were counted as logical application actions rather than individual physical mouse clicks.



Report preparation, report copying, baseline restoration and external SQL verification were excluded from the interaction comparison.



Completion time was not measured.



The evaluation used a synthetic workspace dataset.



The results do not establish universal interaction reductions, measured time savings or superiority over competing implementations.



\## 10. Conclusion



In the evaluated scenario, IntentFlow OS reduced logical application interactions by 55.6% and page navigations by 80% while achieving the same intended assignment outcome.



The system additionally generated an automated, database-verified execution report.



These preliminary results demonstrate the feasibility of replacing traditional page-oriented navigation with intent-driven, permission-aware and auditable application execution.

